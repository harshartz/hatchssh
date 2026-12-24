import type { ConnectionProfile, ServerGroup } from "@/types/nexssh";

export interface Risk {
  /** The part of the input that is dangerous. */
  command: string;
  /** What it does, as a full sentence. */
  reason: string;
}

/** Tagged `production`/`prod`/`live`, or in a group with such a name. */
export function isProduction(profile: ConnectionProfile | undefined, groups: ServerGroup[]): boolean {
  if (!profile) return false;
  const group = groups.find((g) => g.id === profile.groupId)?.name;
  return [...profile.tags, ...(group ? [group] : [])].some((t) => /^(prod|production|live)$/i.test(t.trim()));
}

const WRAPPERS = /^(?:(?:nohup|time|exec|command|builtin|env|then|do|else)\s+|\(\s*|\{\s+|!\s+|[A-Za-z_]\w*=\S*\s+)/;
const SUDO = /^(?:sudo|doas)\s+(?:-[ugpCrt]\s+\S+\s+|-\S+\s+|[A-Za-z_]\w*=\S*\s+)*/;
const SUBSHELL = /^(?:\S*\/)?(?:ba|z|da|k)?sh\s+-\w*c\s+["']?/;
const XARGS = /^xargs\s+(?:-[InPLd]\s*\S+\s+|-\S+\s+)*/;

/** Strip `sudo`, `env X=1`, `bash -c "` and the like, leaving the command that really runs. */
function unwrap(segment: string): string {
  let s = segment.trim();
  for (;;) {
    const next = s.replace(SUDO, "").replace(WRAPPERS, "").replace(SUBSHELL, "").replace(XARGS, "").trimStart();
    if (next === s) return s.replace(/^\\/, "").replace(/^\/(?:usr\/)?(?:local\/)?s?bin\//, "");
    s = next;
  }
}

const SYSTEM_PATH = /(?:^|\s)["']?\/(?:\*|(?:bin|boot|dev|etc|home|lib|lib64|opt|root|sbin|srv|sys|usr|var)?\/?\*?)["']?(?=\s|$)/;
const hasFlag = (args: string, short: string, long: string) =>
  new RegExp(`(?:^|\\s)-[a-zA-Z]*[${short}]`).test(args) || new RegExp(`(?:^|\\s)--${long}\\b`).test(args);

type Rule = (name: string, args: string) => string | null;

const RULES: Rule[] = [
  (name, args) => {
    if (name !== "rm") return null;
    const recursive = hasFlag(args, "rR", "recursive");
    if (recursive && SYSTEM_PATH.test(args)) return "Deletes a system folder and everything in it. The server may stop working.";
    if (recursive && hasFlag(args, "f", "force")) return "Deletes folders and everything in them without asking. This can't be undone.";
    return null;
  },
  (name, args) =>
    ["reboot", "shutdown", "halt", "poweroff"].includes(name) && !/(?:^|\s)(?:-c|--help)\b/.test(args)
      ? "Restarts or turns off the server and ends every session on it."
      : null,
  (name, args) =>
    (name === "init" || name === "telinit") && /^[06]\b/.test(args)
      ? "Restarts or turns off the server and ends every session on it."
      : null,
  (name, args) => {
    if (name !== "systemctl") return null;
    if (/\b(?:reboot|poweroff|halt|kexec)\b/.test(args)) return "Restarts or turns off the server and ends every session on it.";
    if (/\b(?:stop|disable|mask)\b.*\b(?:sshd?|networking|NetworkManager|systemd-networkd)\b/.test(args))
      return "Stops remote access. You could lock yourself out of this server.";
    return null;
  },
  (name, args) => (name === "dd" && /\bof=\/dev\/(?!null\b|zero\b|stdout\b)/.test(args) ? "Overwrites a disk directly. Everything on it is lost." : null),
  (name) => (/^(?:mkfs(?:\..+)?|wipefs|mkswap)$/.test(name) ? "Formats a disk. Everything on it is lost." : null),
  (name, args) =>
    name === "find" && /\s-delete\b|\s-exec(?:dir)?\s+(?:sudo\s+)?rm\b/.test(` ${args}`)
      ? "Deletes every file it finds. This can't be undone."
      : null,
  (name) => (name === "shred" ? "Overwrites files so they can't be recovered." : null),
  (name, args) =>
    ["chmod", "chown", "chgrp"].includes(name) && hasFlag(args, "R", "recursive") && SYSTEM_PATH.test(args)
      ? "Changes permissions across a system folder. The server may stop working."
      : null,
  (name, args) => (name === "crontab" && /(?:^|\s)-r\b/.test(args) ? "Deletes all of this user's scheduled jobs." : null),
  (name) => (name === "userdel" || name === "deluser" ? "Deletes a user account." : null),
  (name, args) =>
    (/^ip6?tables$/.test(name) && /(?:^|\s)(?:-F|--flush)\b/.test(args)) || (name === "nft" && /\bflush\s+ruleset\b/.test(args))
      ? "Clears the firewall rules. You could lock yourself out of this server."
      : null,
  (name, args) =>
    name === "ufw" && /^(?:--force\s+)?(?:enable|reset)\b/.test(args)
      ? "Changes the whole firewall. You could lock yourself out of this server."
      : null,
  (name, args) =>
    (name === "docker" || name === "podman") && /^(?:system|volume)\s+prune\b/.test(args)
      ? "Deletes unused containers, images or volumes, including their data."
      : null,
  (name, args) =>
    (name === "docker-compose" || (name === "docker" && /^compose\b/.test(args))) && /\bdown\b.*\s(?:-v|--volumes)\b/.test(args)
      ? "Stops the services and deletes their volumes, including the data."
      : null,
  (name, args) => (name === "kubectl" && /^(?:-\S+\s+\S+\s+)*delete\b/.test(args) ? "Deletes resources from the cluster." : null),
];

/** Asked about only on servers marked as production. */
const PRODUCTION_RULES: Rule[] = [
  (name, args) => (name === "rm" && hasFlag(args, "rR", "recursive") ? "Deletes folders and everything in them." : null),
  (name, args) =>
    (name === "systemctl" && /\b(?:stop|restart|disable|mask)\b/.test(args)) || (name === "service" && /\b(?:stop|restart)\b/.test(args))
      ? "Interrupts a running service."
      : null,
  (name) => (name === "kill" || name === "killall" || name === "pkill" ? "Stops running programs." : null),
  (name, args) =>
    ["apt", "apt-get", "dnf", "yum", "apk", "pacman", "zypper"].includes(name) &&
    /(?:^|\s)(?:remove|purge|autoremove|erase|del|upgrade|full-upgrade|dist-upgrade|-R\w*|-Syu)\b/.test(args)
      ? "Removes or upgrades installed software."
      : null,
  (name, args) =>
    (name === "docker" || name === "podman") && /^(?:container\s+)?(?:stop|kill|restart|rm)\b/.test(args)
      ? "Stops or removes running containers."
      : null,
  (name) => (name === "truncate" ? "Cuts files short, losing their contents." : null),
];

const SQL_DROP = /\b(?:drop\s+(?:table|database|schema|user)|truncate\s+table)\b/i;
const SQL_DELETE_ALL = /\bdelete\s+from\s+[\w."`]+\s*(?:;|["']|$)/i;
/** Commands that only show or look for text, so a scary word in their arguments is harmless. */
const TEXT_ONLY = /^(?:echo|printf|grep|egrep|rg|ag|man|cat|less|more|head|tail|vim?|nano|history|which|type|git|apropos|#)/;

/** The first dangerous command in `input` (one or more lines), or null. */
export function assessCommand(input: string, production = false): Risk | null {
  const rules = production ? [...RULES, ...PRODUCTION_RULES] : RULES;
  if (/:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(input)) {
    return { command: input.trim(), reason: "Starts endless copies of itself until the server freezes." };
  }
  for (const line of input.split(/[\r\n]+/)) {
    for (const raw of line.split(/&&|\|\||[;|&`]|\$\(/)) {
      const command = unwrap(raw);
      if (!command || command.startsWith("#")) continue;
      const [, name, args] = /^(\S+)\s*([\s\S]*)$/.exec(command) ?? [];
      if (!name) continue;
      for (const rule of rules) {
        const reason = rule(name, args.trim());
        if (reason) return { command: raw.trim(), reason };
      }
      if (/>\s*\/dev\/(?:sd|nvme|vd|xvd|hd|mmcblk)/.test(raw)) {
        return { command: raw.trim(), reason: "Overwrites a disk directly. Everything on it is lost." };
      }
    }
    const statement = unwrap(line);
    if (TEXT_ONLY.test(statement)) continue;
    if (SQL_DROP.test(line)) return { command: line.trim(), reason: "Deletes data from the database. This can't be undone." };
    if (SQL_DELETE_ALL.test(line)) return { command: line.trim(), reason: "Deletes every row in the table: there is no WHERE." };
  }
  return null;
}
