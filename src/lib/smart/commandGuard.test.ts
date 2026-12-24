import { describe, expect, it } from "vitest";
import { assessCommand, isProduction } from "./commandGuard";
import type { ConnectionProfile } from "@/types/nexssh";

describe("assessCommand", () => {
  it.each([
    "rm -rf build",
    "rm -fr /var/lib/thing",
    "sudo rm -r --force x",
    "cd /tmp && rm -rf *",
    "rm -r /etc",
    "sudo -u root FOO=1 /bin/rm -rf x",
    "ls | xargs -n 1 rm -rf",
    'bash -c "rm -rf /srv/app"',
    "find . -name '*.log' -delete",
    "find . -exec rm {} \\;",
    "sudo reboot",
    "shutdown -h now",
    "systemctl poweroff",
    "systemctl stop sshd",
    "dd if=image.iso of=/dev/sda bs=4M",
    "mkfs.ext4 /dev/sdb1",
    "echo x > /dev/sda",
    "chmod -R 777 /",
    "chown -R me:me /usr",
    "crontab -r",
    "iptables -F",
    "docker compose down -v",
    "docker system prune -af",
    "kubectl -n web delete deployment api",
    'mysql -e "DROP TABLE users"',
    "mysql> drop database shop;",
    "delete from users;",
    ":(){ :|:& };:",
    "ls\nrm -rf old",
  ])("flags %s", (command) => expect(assessCommand(command)).not.toBeNull());

  it.each([
    "",
    "rm file.txt",
    "ls -la",
    "echo reboot",
    "grep -r 'drop table' .",
    "man shutdown",
    "shutdown -c",
    "dd if=/dev/zero of=/dev/null",
    "chmod -R 755 ./public",
    "delete from users where id = 3;",
    "cat rm-rf.txt",
    "git commit -m 'remove reboot'",
    "systemctl status sshd",
    "last reboot",
    "# rm -rf /",
    "docker ps",
  ])("allows %s", (command) => expect(assessCommand(command)).toBeNull());

  it("is stricter in production", () => {
    for (const command of ["systemctl restart nginx", "kill -9 12", "apt remove nginx", "docker stop web", "rm -r old"]) {
      expect(assessCommand(command)).toBeNull();
      expect(assessCommand(command, true)).not.toBeNull();
    }
    expect(assessCommand("systemctl status nginx", true)).toBeNull();
  });

  it("names only the dangerous part", () => {
    expect(assessCommand("cd /srv && rm -rf cache && ls")?.command).toBe("rm -rf cache");
  });
});

describe("isProduction", () => {
  const profile = (tags: string[], groupId: string | null = null) => ({ tags, groupId }) as ConnectionProfile;
  const group = { id: "g", name: "Production", parentId: null, color: "", icon: "", createdAt: "" };
  it("goes by tags and group name", () => {
    expect(isProduction(profile(["Prod"]), [])).toBe(true);
    expect(isProduction(profile([], "g"), [group])).toBe(true);
    expect(isProduction(profile(["non-production", "web"]), [group])).toBe(false);
    expect(isProduction(undefined, [group])).toBe(false);
  });
});
