import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import { cdCommand, isShellPrompt, parseLocation, samePrompt, ShellTracker, type FinishedCommand } from "./shellTracker";

const PROMPT = "me@web:~/app$ ";

describe("ShellTracker", () => {
  let term: Terminal;
  let tracker: ShellTracker;
  let commands: string[];
  let finished: FinishedCommand[];
  const out = (data: string) => new Promise<void>((done) => term.write(data, done));
  /** Type like a user on an echoing server. */
  const type = async (text: string) => {
    for (const c of text) {
      tracker.noteInput(c);
      await out(c);
    }
  };
  const quiet = () => new Promise((r) => setTimeout(r, 300));

  beforeEach(() => {
    term = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
    commands = [];
    finished = [];
    tracker = new ShellTracker(term, { onCommand: (c) => commands.push(c), onFinished: (f) => finished.push(f) });
  });
  afterEach(() => {
    tracker.dispose();
    term.dispose();
  });

  it("reads the command from the screen, including recalled history", async () => {
    await out(PROMPT);
    tracker.noteInput("\x1b[A");
    await out("docker ps");
    expect(tracker.line()).toBe("docker ps");
    await type(" -a");
    tracker.noteInput("\r");
    expect(commands).toEqual(["docker ps -a"]);
  });

  it("joins a command that wraps over several rows", async () => {
    await out(PROMPT);
    const long = "echo " + "abcdefghij".repeat(6);
    await type(long);
    expect(tracker.lineAtCursorEnd()).toBe(long);
    tracker.noteInput("\r");
    expect(commands).toEqual([long]);
  });

  it("never treats unechoed text as a command", async () => {
    await out("[sudo] password for me: ");
    for (const c of "hunter2") tracker.noteInput(c);
    tracker.noteInput("\r");
    expect(commands).toEqual([]);
    // Nor when a prompt-like question hides it.
    await out("\r\nPassword> ");
    for (const c of "hunter2") tracker.noteInput(c);
    tracker.noteInput("\r");
    expect(commands).toEqual([]);
  });

  it("sees typed text before the server has echoed it", async () => {
    await out(PROMPT);
    for (const c of "rebooX") tracker.noteInput(c);
    tracker.noteInput("\x7f");
    tracker.noteInput("t");
    expect(tracker.aboutToRun("\r")).toContain("reboot");
  });

  it("finds the command in a history search and after another program's prompt", async () => {
    await out(PROMPT);
    tracker.noteInput("\x12");
    await out("\r\x1b[K(reverse-i-search)`rm': rm -rf old");
    expect(tracker.aboutToRun("\r").split("\n")).toContain("rm -rf old");
    tracker.newSession();
    await out("\r\n\x1b[Kmysql> drop table users;");
    expect(tracker.aboutToRun("\r")).toContain("drop table users;");
  });

  it("notices when a command ends", async () => {
    await out(PROMPT);
    await type("make");
    tracker.noteInput("\r");
    await out("\r\nbuilding\r\n");
    await quiet();
    expect(finished).toEqual([]);
    await out(PROMPT);
    await quiet();
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ command: "make", exitCode: null });
  });

  it("uses exit codes when the shell reports them", async () => {
    await out(PROMPT);
    await type("false");
    tracker.noteInput("\r");
    await out("\r\n\x1b]133;D;1\x07" + PROMPT);
    expect(finished[0]).toMatchObject({ command: "false", exitCode: 1 });
  });

  it("stays quiet about full-screen programs", async () => {
    await out(PROMPT);
    await type("vim x");
    tracker.noteInput("\r");
    await out("\x1b[?1049h~ ~ ~");
    await out("\x1b[?1049l\r\n" + PROMPT);
    await quiet();
    expect(finished).toEqual([]);
  });

  it("keeps following commands inside a root shell", async () => {
    await out(PROMPT);
    await type("sudo -i");
    tracker.noteInput("\r");
    await out("\r\nroot@web:~# ");
    await quiet();
    await type("apt update");
    tracker.noteInput("\r");
    expect(commands).toEqual(["sudo -i", "apt update"]);
  });

  it("returns to the old folder after reconnecting, but only at a prompt", async () => {
    await out("\x1b]0;me@web: ~/my app\x07me@web:~/my app$ ");
    expect(tracker.cwd).toBe("~/my app");
    const send = vi.fn();
    tracker.newSession();
    tracker.returnToFolder(send);
    await out("\r\nWelcome!\r\n");
    await quiet();
    expect(send).not.toHaveBeenCalled();
    await out("\x1b]0;me@web: ~\x07me@web:~$ ");
    await quiet();
    expect(send).toHaveBeenCalledWith(" cd ~/'my app'\r");
  });

  it("remembers the folder when the new prompt comes before the connected status", async () => {
    await out("\x1b]0;me@web: /srv/app\x07me@web:/srv/app$ ");
    tracker.newSession();
    await out("\r\n\x1b]0;me@web: ~\x07me@web:~$ ");
    await quiet();
    const send = vi.fn();
    tracker.returnToFolder(send);
    await quiet();
    expect(send).toHaveBeenCalledWith(" cd '/srv/app'\r");
    expect(tracker.cwd).toBe("/srv/app");
  });

  it("follows a command typed before the prompt arrived", async () => {
    await out(PROMPT + "old text");
    tracker.noteInput("\x03");
    for (const c of "make") tracker.noteInput(c);
    await out("^C\r\n" + PROMPT + "make");
    expect(tracker.lineAtCursorEnd()).toBe("make");
    tracker.noteInput("\r");
    expect(commands).toEqual(["make"]);
  });

  it("doesn't change folder once the user has started typing", async () => {
    await out(PROMPT);
    await quiet();
    const send = vi.fn();
    tracker.newSession();
    tracker.returnToFolder(send);
    tracker.noteInput("l");
    await out("\r\nme@web:~$ l");
    await quiet();
    expect(send).not.toHaveBeenCalled();
  });

  it("ignores the folder of another server reached from here", async () => {
    await out("\x1b]0;me@web: /srv\x07");
    await out("\x1b]0;root@db: /etc\x07");
    expect(tracker.cwd).toBe("/srv");
  });
});

describe("prompt helpers", () => {
  it("tells shells from consoles", () => {
    for (const p of ["$ ", "root@web:/etc# ", "❯ ", "[me@web app]$ "]) expect(isShellPrompt(p)).toBe(true);
    for (const p of ["mysql> ", ">>> ", "shop=# ", "Password: ", "", "> "]) expect(isShellPrompt(p)).toBe(false);
  });
  it("recognises the prompt after changing folder", () => {
    expect(samePrompt("me@web:~$ ", "me@web:/srv$ ")).toBe(true);
    expect(samePrompt("me@web:~$ ", "Continue? $ ")).toBe(false);
    expect(samePrompt("me@web:~$ ", "me@web: done")).toBe(false);
  });
  it("quotes the folder safely", () => {
    expect(parseLocation("me@web:/srv/app$ ")).toEqual({ who: "me@web", path: "/srv/app" });
    expect(cdCommand("/a'; reboot; '")).toBe(` cd '/a'\\''; reboot; '\\'''\r`);
    expect(cdCommand("~")).toBeNull();
    expect(cdCommand("/a\rreboot")).toBeNull();
    expect(cdCommand("relative")).toBeNull();
  });
});
