import { useSmart, type SmartFeature } from "@/lib/smart/prefs";
import { clearCommandHistory } from "@/lib/smart/commandHistory";
import { toast } from "@/lib/toast";

export const SMART_FEATURES: { id: SmartFeature; title: string; description: string }[] = [
  {
    id: "autoReconnect",
    title: "Reconnect automatically",
    description: "When a connection drops, keep trying for about ten minutes, then return to the folder you were in.",
  },
  {
    id: "commandGuard",
    title: "Ask before dangerous commands",
    description: "Such as rm -rf, reboot or DROP TABLE. Stricter on servers tagged production, prod or live.",
  },
  {
    id: "serverAlerts",
    title: "Server alerts",
    description: "Check connected Linux servers every minute. Warns at 90% CPU, memory or disk, and when a disk is about to fill up.",
  },
  {
    id: "commandDone",
    title: "Tell me when long commands finish",
    description: "For commands over 15 seconds, when you're not looking at that session.",
  },
  {
    id: "suggestions",
    title: "Suggest commands",
    description: "Shows the rest of a command you've run on that server. Press the right arrow key to accept.",
  },
  {
    id: "clickableOutput",
    title: "Clickable output",
    description: "Click an IP address, file path or error in the terminal for actions.",
  },
  {
    id: "serverDetection",
    title: "Recognise servers",
    description: "Checks for the system, Docker, Nginx and databases after connecting, and offers matching commands.",
  },
];

/** One switch, rendered by the caller so it matches the rest of the settings page. */
export function useSmartRow(id: SmartFeature) {
  const [checked, onChange] = useSmart(id);
  return { checked, onChange };
}

export async function clearLearnedCommands() {
  try {
    await clearCommandHistory();
    toast("Learned commands cleared", { kind: "info" });
  } catch (err) {
    toast("Learned commands could not be cleared", { kind: "error", detail: String(err) });
  }
}
