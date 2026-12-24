import type { ServerInfo } from "@/types/nexssh";

export interface ServerCommand {
  label: string;
  command: string;
  topic: string;
}

const TOOL_NAMES: Record<string, string> = {
  docker: "Docker",
  nginx: "Nginx",
  apache2: "Apache",
  httpd: "Apache",
  psql: "PostgreSQL",
  mysql: "MySQL",
  "redis-cli": "Redis",
  mongosh: "MongoDB",
  kubectl: "Kubernetes",
  pm2: "PM2",
};

const BY_TOOL: Record<string, [label: string, command: string][]> = {
  docker: [
    ["Running containers", "docker ps"],
    ["Container CPU and memory", "docker stats --no-stream"],
    ["Follow a container's logs", "docker logs -f --tail 100 "],
    ["Disk space used by Docker", "docker system df"],
  ],
  nginx: [
    ["Check the Nginx config", "sudo nginx -t"],
    ["Reload Nginx", "sudo systemctl reload nginx"],
    ["Follow Nginx errors", "sudo tail -f /var/log/nginx/error.log"],
  ],
  apache2: [
    ["Check the Apache config", "sudo apache2ctl configtest"],
    ["Follow Apache errors", "sudo tail -f /var/log/apache2/error.log"],
  ],
  httpd: [
    ["Check the Apache config", "sudo httpd -t"],
    ["Follow Apache errors", "sudo tail -f /var/log/httpd/error_log"],
  ],
  psql: [
    ["List PostgreSQL databases", "sudo -u postgres psql -l"],
    ["Active PostgreSQL queries", `sudo -u postgres psql -c "select pid, state, left(query, 80) from pg_stat_activity where state <> 'idle'"`],
  ],
  mysql: [["Active MySQL queries", `mysql -e "show processlist"`]],
  "redis-cli": [["Redis memory use", "redis-cli info memory"]],
  kubectl: [
    ["All pods", "kubectl get pods -A"],
    ["Recent cluster events", "kubectl get events -A --sort-by=.lastTimestamp"],
  ],
  pm2: [["PM2 apps", "pm2 list"]],
  systemctl: [
    ["Failed services", "systemctl --failed"],
    ["Errors since the last boot", "sudo journalctl -p err -b --no-pager | tail -n 50"],
  ],
  apt: [["Available updates", "apt list --upgradable"]],
  dnf: [["Available updates", "dnf check-update"]],
  apk: [["Available updates", "apk version -l '<'"]],
  pacman: [["Available updates", "pacman -Qu"]],
};

/** Short description for the pane title, e.g. "Ubuntu 24.04 · Docker · Nginx". */
export function describeServer(info: ServerInfo): string {
  const os = info.osName.replace(/\s*(?:LTS|GNU\/Linux|\([^)]*\))/g, "").replace(/(\d+\.\d+)\.\d+/, "$1").trim();
  const tools = info.tools.map((t) => TOOL_NAMES[t]).filter(Boolean);
  return [os, ...new Set(tools)].filter(Boolean).join(" · ");
}

/** Useful commands for what the server runs. They are typed at the prompt, never run. */
export function serverCommands(info: ServerInfo): ServerCommand[] {
  const tools = info.tools.includes("dnf") ? info.tools.filter((t) => t !== "yum") : info.tools;
  return tools.flatMap((t) => (BY_TOOL[t] ?? []).map(([label, command]) => ({ label, command, topic: TOOL_NAMES[t] ?? "System" })));
}
