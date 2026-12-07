import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { isTauriRuntime } from "@/lib/tauri";

/** Write text to the system clipboard (native in the desktop app). */
export async function copyText(text: string): Promise<void> {
  if (isTauriRuntime()) await writeText(text);
  else await navigator.clipboard.writeText(text);
}

/** Read text from the system clipboard; empty string when unavailable. */
export async function pasteText(): Promise<string> {
  try {
    return (isTauriRuntime() ? await readText() : await navigator.clipboard.readText()) ?? "";
  } catch {
    return "";
  }
}
