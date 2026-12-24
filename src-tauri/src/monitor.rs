//! Live server monitoring.
//!
//! Samples a Linux server's CPU, memory, load, disk, network and top processes by
//! running a small POSIX shell script on an exec channel of the terminal session's
//! existing SSH connection, so no re-authentication and no remote agent is needed.
//! Counters (CPU jiffies, network bytes) are returned raw; the frontend turns two
//! consecutive samples into rates.

use std::collections::HashSet;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use russh::client;
use russh::ChannelMsg;
use serde::Serialize;
use tokio::time::timeout;

use crate::error::{AppError, AppResult};
use crate::ssh_engine::NexsshClientHandler;

const SAMPLE_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_OUTPUT_BYTES: usize = 512 * 1024;
const MAX_PROCESSES: usize = 8;

/// Run through `sh -c '…'`, so it must not contain single quotes.
const SCRIPT: &str = r#"export LC_ALL=C
echo @@stat; head -n 1 /proc/stat; grep -c "^cpu[0-9]" /proc/stat
echo @@mem; cat /proc/meminfo
echo @@load; cat /proc/loadavg
echo @@uptime; cat /proc/uptime
echo @@net; cat /proc/net/dev
echo @@df; df -P -k -x tmpfs -x devtmpfs -x squashfs -x overlay 2>/dev/null || df -P -k 2>/dev/null
echo @@ps; ps -eo pid=,user=,pcpu=,pmem=,comm= --sort=-pcpu 2>/dev/null | head -n 8
echo @@host; hostname 2>/dev/null || cat /proc/sys/kernel/hostname; uname -sr; sed -n "s/^PRETTY_NAME=//p" /etc/os-release 2>/dev/null | tr -d "\""
echo @@end"#;

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiskUsage {
    pub filesystem: String,
    pub mount: String,
    pub total_kb: u64,
    pub used_kb: u64,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    pub user: String,
    /// `ps` %CPU: CPU time over the process lifetime, not an instantaneous rate.
    pub cpu: f64,
    pub mem: f64,
    pub command: String,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServerStats {
    pub hostname: String,
    pub kernel: String,
    pub os: String,
    pub uptime_secs: u64,
    pub cpu_count: u32,
    /// Cumulative jiffies across all CPUs (diff two samples for utilization).
    pub cpu_total: u64,
    pub cpu_idle: u64,
    pub load: [f64; 3],
    pub mem_total_kb: u64,
    pub mem_available_kb: u64,
    pub swap_total_kb: u64,
    pub swap_free_kb: u64,
    /// Cumulative bytes over all non-loopback interfaces.
    pub net_rx_bytes: u64,
    pub net_tx_bytes: u64,
    pub disks: Vec<DiskUsage>,
    pub processes: Vec<ProcessInfo>,
    pub sampled_at_ms: u64,
}

/// Take one sample over a new exec channel on `handle`.
pub(crate) async fn sample(handle: &client::Handle<NexsshClientHandler>) -> AppResult<ServerStats> {
    let output = run_script(handle, SCRIPT).await?;
    let mut stats = parse(&output)?;
    stats.sampled_at_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default();
    Ok(stats)
}

/// Run a POSIX shell script (without single quotes) on its own channel and return its output.
pub(crate) async fn run_script(
    handle: &client::Handle<NexsshClientHandler>,
    script: &str,
) -> AppResult<String> {
    timeout(SAMPLE_TIMEOUT, run(handle, script))
        .await
        .map_err(|_| AppError::Ssh("Server did not answer the monitoring probe in time.".into()))?
}

async fn run(handle: &client::Handle<NexsshClientHandler>, script: &str) -> AppResult<String> {
    let mut channel = handle
        .channel_open_session()
        .await
        .map_err(|e| AppError::Ssh(format!("Could not open monitoring channel: {e}")))?;
    channel
        .exec(true, format!("sh -c '{script}'"))
        .await
        .map_err(|e| AppError::Ssh(format!("Server refused the monitoring command: {e}")))?;

    let mut out = Vec::new();
    while let Some(msg) = channel.wait().await {
        match msg {
            ChannelMsg::Data { data } => {
                if out.len() + data.len() > MAX_OUTPUT_BYTES {
                    break;
                }
                out.extend_from_slice(&data);
            }
            ChannelMsg::Eof | ChannelMsg::Close => break,
            _ => {}
        }
    }
    let _ = channel.close().await;
    Ok(String::from_utf8_lossy(&out).into_owned())
}

/// Lines of the section that follows `@@name`.
pub(crate) fn section<'a>(output: &'a str, name: &str) -> Vec<&'a str> {
    let marker = format!("@@{name}");
    output
        .lines()
        .skip_while(|l| l.trim() != marker)
        .skip(1)
        .take_while(|l| !l.starts_with("@@"))
        .collect()
}

fn parse(output: &str) -> AppResult<ServerStats> {
    let mut stats = ServerStats::default();

    let stat = section(output, "stat");
    let cpu_line = stat
        .first()
        .filter(|l| l.starts_with("cpu "))
        .ok_or_else(|| {
            AppError::Ssh("Monitoring needs a Linux server (no /proc/stat found).".into())
        })?;
    // user nice system idle iowait irq softirq steal (guest time is already in user).
    let fields: Vec<u64> = cpu_line
        .split_whitespace()
        .skip(1)
        .take(8)
        .map(|v| v.parse().unwrap_or(0))
        .collect();
    stats.cpu_total = fields.iter().sum();
    stats.cpu_idle = fields.get(3).copied().unwrap_or(0) + fields.get(4).copied().unwrap_or(0);
    stats.cpu_count = stat.get(1).and_then(|l| l.trim().parse().ok()).unwrap_or(1);

    let mut mem_free = 0;
    let mut buffers = 0;
    let mut cached = 0;
    let mut have_available = false;
    for line in section(output, "mem") {
        let mut parts = line.split_whitespace();
        let (Some(key), Some(value)) = (parts.next(), parts.next()) else {
            continue;
        };
        let value: u64 = value.parse().unwrap_or(0);
        match key {
            "MemTotal:" => stats.mem_total_kb = value,
            "MemAvailable:" => {
                stats.mem_available_kb = value;
                have_available = true;
            }
            "MemFree:" => mem_free = value,
            "Buffers:" => buffers = value,
            "Cached:" => cached = value,
            "SwapTotal:" => stats.swap_total_kb = value,
            "SwapFree:" => stats.swap_free_kb = value,
            _ => {}
        }
    }
    if !have_available {
        // Kernels before 3.14 have no MemAvailable.
        stats.mem_available_kb = mem_free + buffers + cached;
    }

    if let Some(line) = section(output, "load").first() {
        for (slot, value) in stats.load.iter_mut().zip(line.split_whitespace()) {
            *slot = value.parse().unwrap_or(0.0);
        }
    }

    stats.uptime_secs = section(output, "uptime")
        .first()
        .and_then(|l| l.split_whitespace().next())
        .and_then(|v| v.parse::<f64>().ok())
        .map(|v| v as u64)
        .unwrap_or(0);

    for line in section(output, "net") {
        let Some((iface, rest)) = line.split_once(':') else {
            continue;
        };
        if iface.trim() == "lo" {
            continue;
        }
        let cols: Vec<u64> = rest
            .split_whitespace()
            .map(|v| v.parse().unwrap_or(0))
            .collect();
        if cols.len() >= 9 {
            stats.net_rx_bytes += cols[0];
            stats.net_tx_bytes += cols[8];
        }
    }

    stats.disks = parse_disks(&section(output, "df"));
    stats.processes = parse_processes(&section(output, "ps"));

    let host = section(output, "host");
    stats.hostname = host
        .first()
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    stats.kernel = host
        .get(1)
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    stats.os = host
        .get(2)
        .map(|s| s.trim().to_string())
        .unwrap_or_default();

    Ok(stats)
}

fn parse_disks(lines: &[&str]) -> Vec<DiskUsage> {
    const PSEUDO_FS: &[&str] = &[
        "tmpfs", "devtmpfs", "udev", "none", "overlay", "squashfs", "shm",
    ];
    const SYSTEM_MOUNTS: &[&str] = &["/dev", "/proc", "/sys", "/run", "/snap", "/boot/efi"];
    let mut seen = HashSet::new();
    let mut disks = Vec::new();
    for line in lines.iter().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 6 {
            continue;
        }
        let filesystem = cols[0];
        // Mount points may contain spaces: everything after the capacity column.
        let mount = cols[5..].join(" ");
        let (Ok(total_kb), Ok(used_kb)) = (cols[1].parse::<u64>(), cols[2].parse::<u64>()) else {
            continue;
        };
        let system_mount = SYSTEM_MOUNTS
            .iter()
            .any(|m| mount == *m || mount.starts_with(&format!("{m}/")));
        if total_kb == 0 || PSEUDO_FS.contains(&filesystem) || system_mount {
            continue;
        }
        if !seen.insert(filesystem.to_string()) {
            continue;
        }
        disks.push(DiskUsage {
            filesystem: filesystem.to_string(),
            mount,
            total_kb,
            used_kb,
        });
    }
    disks
}

fn parse_processes(lines: &[&str]) -> Vec<ProcessInfo> {
    lines
        .iter()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let pid = parts.next()?.parse().ok()?;
            let user = parts.next()?.to_string();
            let cpu = parts.next()?.parse().ok()?;
            let mem = parts.next()?.parse().ok()?;
            let command = parts.collect::<Vec<_>>().join(" ");
            Some(ProcessInfo {
                pid,
                user,
                cpu,
                mem,
                command,
            })
        })
        .take(MAX_PROCESSES)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "\
@@stat
cpu  4705 150 1120 16250 520 0 30 0 0 0
4
@@mem
MemTotal:        8000000 kB
MemFree:         1000000 kB
MemAvailable:    5000000 kB
Buffers:          200000 kB
Cached:          2000000 kB
SwapTotal:       2000000 kB
SwapFree:        1500000 kB
@@load
0.52 0.40 0.31 1/234 5678
@@uptime
93784.12 300000.00
@@net
Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 999999    100    0    0    0     0          0         0   999999    100    0    0    0     0       0          0
  eth0: 1000      10    0    0    0     0          0         0     2000      20    0    0    0     0       0          0
 wlan0: 500       5    0    0    0     0          0         0      700       7    0    0    0     0       0          0
@@df
Filesystem     1024-blocks      Used Available Capacity Mounted on
/dev/sda1         102400000  51200000  51200000      50% /
tmpfs                 81920         0     81920       0% /run
/dev/sdb1          20480000   1024000  19456000       5% /mnt/my data
/dev/sda1         102400000  51200000  51200000      50% /var/lib/docker
/dev/loop3            56320     56320         0     100% /snap/core/123
@@ps
 1234 www-data  12.5  3.1 nginx
   88 root       2.0  0.4 systemd-journal
@@host
web-01
Linux 6.8.0-45-generic
Ubuntu 24.04.1 LTS
@@end
";

    #[test]
    fn parses_a_full_sample() {
        let s = parse(SAMPLE).unwrap();
        assert_eq!(s.cpu_total, 4705 + 150 + 1120 + 16250 + 520 + 30);
        assert_eq!(s.cpu_idle, 16250 + 520);
        assert_eq!(s.cpu_count, 4);
        assert_eq!(s.mem_total_kb, 8_000_000);
        assert_eq!(s.mem_available_kb, 5_000_000);
        assert_eq!((s.swap_total_kb, s.swap_free_kb), (2_000_000, 1_500_000));
        assert_eq!(s.load, [0.52, 0.40, 0.31]);
        assert_eq!(s.uptime_secs, 93784);
        assert_eq!((s.net_rx_bytes, s.net_tx_bytes), (1500, 2700));
        assert_eq!(
            s.disks,
            vec![
                DiskUsage {
                    filesystem: "/dev/sda1".into(),
                    mount: "/".into(),
                    total_kb: 102_400_000,
                    used_kb: 51_200_000
                },
                DiskUsage {
                    filesystem: "/dev/sdb1".into(),
                    mount: "/mnt/my data".into(),
                    total_kb: 20_480_000,
                    used_kb: 1_024_000
                },
            ]
        );
        assert_eq!(s.processes.len(), 2);
        assert_eq!(s.processes[0].command, "nginx");
        assert_eq!(s.processes[0].pid, 1234);
        assert_eq!(s.hostname, "web-01");
        assert_eq!(s.kernel, "Linux 6.8.0-45-generic");
        assert_eq!(s.os, "Ubuntu 24.04.1 LTS");
    }

    #[test]
    fn falls_back_when_mem_available_is_missing() {
        let out = "@@stat\ncpu 1 1 1 1 1 1 1 1\n2\n@@mem\nMemTotal: 100 kB\nMemFree: 10 kB\nBuffers: 5 kB\nCached: 20 kB\n@@end\n";
        assert_eq!(parse(out).unwrap().mem_available_kb, 35);
    }

    #[test]
    fn rejects_non_linux_servers() {
        let out = "@@stat\n@@mem\n@@end\n";
        assert!(parse(out).is_err());
    }

    #[test]
    fn script_has_no_single_quotes() {
        assert!(!SCRIPT.contains('\''));
    }
}
