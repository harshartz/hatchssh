//! Port forwarding: local (-L), remote (-R) and dynamic SOCKS5 (-D) tunnels.
//!
//! Each running tunnel has its own SSH connection, so it doesn't depend on a terminal being
//! open. The local port is taken once and kept while the connection is re-established after a
//! drop; stopping a tunnel ends its task, which closes the port and every connection through it.

use std::collections::HashMap;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use russh::client;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::io::{copy_bidirectional, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{watch, Mutex};
use tokio::task::{JoinHandle, JoinSet};
use tokio::time::timeout;

use crate::db::{ConnectionProfile, Database, TunnelProfile};
use crate::error::{AppError, AppResult};
use crate::ssh_engine::{connect_forwarding, ConnectAuth, NexsshClientHandler, SessionManager};

const RETRY_SECS: [u64; 5] = [1, 2, 5, 10, 30];
/// A tunnel must notice a dead link to reconnect, so it checks at least this often.
const MAX_KEEPALIVE_SECS: u32 = 15;
const SOCKS_HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
const OPEN_TIMEOUT: Duration = Duration::from_secs(30);

type SshHandle = Arc<client::Handle<NexsshClientHandler>>;
/// Looks up the server and its credentials afresh for every connection attempt.
pub type ResolveServer = Arc<dyn Fn() -> AppResult<(ConnectionProfile, ConnectAuth)> + Send + Sync>;

/// Payload of `tunnel://status`.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TunnelStatus {
    pub id: String,
    /// "stopped", "starting", "running", "reconnecting" or "error".
    pub status: String,
    pub message: Option<String>,
}

/// What a tunnel task needs from the app.
#[derive(Clone)]
pub struct TunnelContext {
    pub app: AppHandle,
    pub db: Arc<StdMutex<Database>>,
    pub ssh: Arc<SessionManager>,
}

#[derive(Default)]
pub struct TunnelManager {
    tasks: Mutex<HashMap<String, JoinHandle<()>>>,
    statuses: StdMutex<HashMap<String, TunnelStatus>>,
}

impl TunnelManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn status(&self, id: &str) -> TunnelStatus {
        self.statuses
            .lock()
            .ok()
            .and_then(|s| s.get(id).cloned())
            .unwrap_or_else(|| TunnelStatus {
                id: id.to_string(),
                status: "stopped".into(),
                message: None,
            })
    }

    pub fn is_active(&self, id: &str) -> bool {
        matches!(
            self.status(id).status.as_str(),
            "starting" | "running" | "reconnecting"
        )
    }

    fn set(&self, app: &AppHandle, id: &str, status: &str, message: Option<String>) {
        let next = TunnelStatus {
            id: id.to_string(),
            status: status.into(),
            message,
        };
        if let Ok(mut all) = self.statuses.lock() {
            all.insert(id.to_string(), next.clone());
        }
        let _ = app.emit("tunnel://status", next);
    }

    /// Start a tunnel, or do nothing if it is already running. Fails at once if its port is taken;
    /// connection problems are reported through its status.
    pub async fn start(
        self: &Arc<Self>,
        ctx: TunnelContext,
        tunnel: TunnelProfile,
        resolve: ResolveServer,
    ) -> AppResult<()> {
        let mut tasks = self.tasks.lock().await;
        if self.is_active(&tunnel.id) {
            return Ok(());
        }
        let listener = if tunnel.forwarding_type == "remote" {
            None
        } else {
            match bind(&tunnel).await {
                Ok(listener) => Some(listener),
                Err(e) => {
                    self.set(&ctx.app, &tunnel.id, "error", Some(e.to_string()));
                    return Err(e);
                }
            }
        };
        self.set(&ctx.app, &tunnel.id, "starting", None);
        let manager = Arc::clone(self);
        let id = tunnel.id.clone();
        tasks.insert(
            id,
            tokio::spawn(async move {
                let err = manager.run(&ctx, &tunnel, listener, resolve).await;
                manager.set(&ctx.app, &tunnel.id, "error", Some(err.to_string()));
            }),
        );
        Ok(())
    }

    /// Stop a tunnel and wait until its port is free again.
    pub async fn stop(&self, app: &AppHandle, id: &str) {
        let mut tasks = self.tasks.lock().await;
        if let Some(task) = tasks.remove(id) {
            task.abort();
            let _ = task.await;
        }
        if self.status(id).status != "stopped" {
            self.set(app, id, "stopped", None);
        }
    }

    /// Keep the tunnel up until something happens that trying again can't fix.
    async fn run(
        &self,
        ctx: &TunnelContext,
        tunnel: &TunnelProfile,
        listener: Option<TcpListener>,
        resolve: ResolveServer,
    ) -> AppError {
        let (current, connections) = watch::channel::<Option<SshHandle>>(None);
        let dynamic = tunnel.forwarding_type == "dynamic";
        let target = (tunnel.remote_host.clone(), tunnel.remote_port);
        let accepting = async {
            match listener {
                Some(listener) => accept_loop(listener, connections, dynamic, target).await,
                None => std::future::pending().await,
            }
        };
        // Both in this task, so that ending it frees the port at once.
        tokio::select! {
            err = self.keep_connected(ctx, tunnel, resolve, current) => err,
            () = accepting => AppError::Tunnel("The local port was closed.".into()),
        }
    }

    async fn keep_connected(
        &self,
        ctx: &TunnelContext,
        tunnel: &TunnelProfile,
        resolve: ResolveServer,
        current: watch::Sender<Option<SshHandle>>,
    ) -> AppError {
        let mut was_up = false;
        let mut attempt = 0;
        loop {
            let err = match self.connect(ctx, tunnel, &resolve).await {
                Ok(handle) => {
                    let handle = Arc::new(handle);
                    let _ = current.send(Some(Arc::clone(&handle)));
                    self.set(&ctx.app, &tunnel.id, "running", None);
                    was_up = true;
                    attempt = 0;
                    while !handle.is_closed() {
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                    let _ = current.send(None);
                    AppError::Ssh("Connection to the server was lost.".into())
                }
                Err(e) => e,
            };
            // A tunnel that never worked is more likely set up wrongly than unlucky.
            if !was_up || !worth_retrying(&err) {
                return err;
            }
            self.set(&ctx.app, &tunnel.id, "reconnecting", Some(err.to_string()));
            let wait = RETRY_SECS[attempt.min(RETRY_SECS.len() - 1)];
            attempt += 1;
            tokio::time::sleep(Duration::from_secs(wait)).await;
        }
    }

    async fn connect(
        &self,
        ctx: &TunnelContext,
        tunnel: &TunnelProfile,
        resolve: &ResolveServer,
    ) -> AppResult<client::Handle<NexsshClientHandler>> {
        let (mut profile, credentials) = resolve()?;
        profile.keep_alive_interval_secs = match profile.keep_alive_interval_secs {
            0 => MAX_KEEPALIVE_SECS,
            secs => secs.min(MAX_KEEPALIVE_SECS),
        };
        let remote = tunnel.forwarding_type == "remote";
        let forward_to = remote.then(|| (tunnel.local_host.clone(), tunnel.local_port));
        let handle = connect_forwarding(
            &ctx.app,
            &ctx.db,
            &ctx.ssh,
            &profile,
            credentials,
            forward_to,
        )
        .await?;
        if remote {
            handle
                .tcpip_forward(tunnel.remote_host.clone(), u32::from(tunnel.remote_port))
                .await
                .map_err(|_| {
                    AppError::Ssh(format!(
                        "The server refused to listen on {}:{}. The port may be in use, or forwarding turned off.",
                        tunnel.remote_host, tunnel.remote_port
                    ))
                })?;
        }
        Ok(handle)
    }
}

/// Trying again can't fix a refused login, and could lock the account.
fn worth_retrying(err: &AppError) -> bool {
    let AppError::Ssh(message) = err else {
        return false;
    };
    let message = message.to_lowercase();
    ![
        "authentication",
        "password",
        "passphrase",
        "private key",
        "identity file",
        "ssh key",
        "ssh agent",
        "host key",
    ]
    .iter()
    .any(|word| message.contains(word))
}

async fn bind(tunnel: &TunnelProfile) -> AppResult<TcpListener> {
    let (host, port) = (tunnel.local_host.as_str(), tunnel.local_port);
    TcpListener::bind((host, port)).await.map_err(|e| {
        AppError::Tunnel(match e.kind() {
            std::io::ErrorKind::AddrInUse => {
                format!("Port {port} on {host} is already in use. Choose another local port.")
            }
            std::io::ErrorKind::PermissionDenied => format!(
                "Not allowed to use port {port}. Ports below 1024 usually need administrator rights."
            ),
            _ => format!("Can't listen on {host}:{port}: {e}"),
        })
    })
}

async fn accept_loop(
    listener: TcpListener,
    connections: watch::Receiver<Option<SshHandle>>,
    dynamic: bool,
    target: (String, u16),
) {
    let mut clients = JoinSet::new();
    loop {
        tokio::select! {
            accepted = listener.accept() => {
                let Ok((stream, _)) = accepted else {
                    // For example, too many open files: give it a moment.
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    continue;
                };
                // While reconnecting there is nowhere to send it, so it is closed.
                let Some(handle) = connections.borrow().clone() else { continue };
                let target = target.clone();
                clients.spawn(async move {
                    let _ = stream.set_nodelay(true);
                    let _ = if dynamic {
                        serve_socks(stream, &handle).await
                    } else {
                        serve_local(stream, &handle, &target).await
                    };
                });
            }
            Some(_) = clients.join_next() => {}
        }
    }
}

async fn open_channel(
    handle: &SshHandle,
    host: &str,
    port: u16,
) -> std::io::Result<russh::ChannelStream<client::Msg>> {
    let open = handle.channel_open_direct_tcpip(host, u32::from(port), "127.0.0.1", 0);
    match timeout(OPEN_TIMEOUT, open).await {
        Ok(Ok(channel)) => Ok(channel.into_stream()),
        Ok(Err(e)) => Err(std::io::Error::other(e)),
        Err(_) => Err(std::io::ErrorKind::TimedOut.into()),
    }
}

async fn serve_local(
    mut stream: TcpStream,
    handle: &SshHandle,
    (host, port): &(String, u16),
) -> std::io::Result<()> {
    let mut remote = open_channel(handle, host, *port).await?;
    copy_bidirectional(&mut stream, &mut remote).await?;
    Ok(())
}

async fn serve_socks(mut stream: TcpStream, handle: &SshHandle) -> std::io::Result<()> {
    let (host, port) = timeout(SOCKS_HANDSHAKE_TIMEOUT, socks_request(&mut stream))
        .await
        .map_err(|_| std::io::Error::from(std::io::ErrorKind::TimedOut))??;
    match open_channel(handle, &host, port).await {
        Ok(mut remote) => {
            stream.write_all(&socks_reply(0x00)).await?;
            copy_bidirectional(&mut stream, &mut remote).await?;
            Ok(())
        }
        Err(e) => {
            // Host unreachable.
            stream.write_all(&socks_reply(0x04)).await?;
            Err(e)
        }
    }
}

fn socks_reply(code: u8) -> [u8; 10] {
    [0x05, code, 0x00, 0x01, 0, 0, 0, 0, 0, 0]
}

/// Read a SOCKS5 greeting and CONNECT request; returns where the client wants to go. Names are
/// passed on as they are, so they are looked up on the server's side.
async fn socks_request<S>(stream: &mut S) -> std::io::Result<(String, u16)>
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    let invalid = |what: &str| std::io::Error::new(std::io::ErrorKind::InvalidData, what);
    if stream.read_u8().await? != 0x05 {
        return Err(invalid("not SOCKS5"));
    }
    let mut methods = vec![0; usize::from(stream.read_u8().await?)];
    stream.read_exact(&mut methods).await?;
    if !methods.contains(&0x00) {
        stream.write_all(&[0x05, 0xff]).await?;
        return Err(invalid("no supported login method"));
    }
    stream.write_all(&[0x05, 0x00]).await?;

    let mut head = [0; 4];
    stream.read_exact(&mut head).await?;
    let host = match head[3] {
        0x01 => {
            let mut ip = [0; 4];
            stream.read_exact(&mut ip).await?;
            Ipv4Addr::from(ip).to_string()
        }
        0x03 => {
            let mut name = vec![0; usize::from(stream.read_u8().await?)];
            stream.read_exact(&mut name).await?;
            String::from_utf8(name).map_err(|_| invalid("bad host name"))?
        }
        0x04 => {
            let mut ip = [0; 16];
            stream.read_exact(&mut ip).await?;
            Ipv6Addr::from(ip).to_string()
        }
        _ => {
            stream.write_all(&socks_reply(0x08)).await?;
            return Err(invalid("unknown address type"));
        }
    };
    let port = stream.read_u16().await?;
    if head[1] != 0x01 {
        stream.write_all(&socks_reply(0x07)).await?;
        return Err(invalid("only CONNECT is supported"));
    }
    Ok((host, port))
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn request(bytes: &[u8]) -> (std::io::Result<(String, u16)>, Vec<u8>) {
        let (mut client, mut server) = tokio::io::duplex(1024);
        client.write_all(bytes).await.unwrap();
        let result = socks_request(&mut server).await;
        drop(server);
        let mut reply = Vec::new();
        client.read_to_end(&mut reply).await.unwrap();
        (result, reply)
    }

    #[tokio::test]
    async fn reads_socks_requests() {
        let mut bytes = vec![5, 1, 0, 5, 1, 0, 3, 7];
        bytes.extend(b"db.home");
        bytes.extend([0x15, 0x38]);
        let (target, reply) = request(&bytes).await;
        assert_eq!(target.unwrap(), ("db.home".to_string(), 5432));
        assert_eq!(reply, [5, 0]);

        let (target, _) = request(&[5, 1, 0, 5, 1, 0, 1, 10, 0, 0, 7, 0, 80]).await;
        assert_eq!(target.unwrap(), ("10.0.0.7".to_string(), 80));
    }

    #[tokio::test]
    async fn refuses_what_it_cannot_do() {
        // Only password login offered.
        let (target, reply) = request(&[5, 1, 2]).await;
        assert!(target.is_err());
        assert_eq!(reply, [5, 0xff]);
        // BIND instead of CONNECT.
        let (target, reply) = request(&[5, 1, 0, 5, 2, 0, 1, 10, 0, 0, 7, 0, 80]).await;
        assert!(target.is_err());
        assert_eq!(reply[2..4], [5, 7]);
        assert!(request(b"GET / HTTP/1.1\r\n").await.0.is_err());
    }

    #[test]
    fn retries_only_what_may_mend_itself() {
        let ssh = |m: &str| AppError::Ssh(m.into());
        assert!(worth_retrying(&ssh("TCP connection to h:22 failed")));
        assert!(!worth_retrying(&ssh("Authentication failed")));
        assert!(!worth_retrying(&AppError::NotFound("x".into())));
    }
}
