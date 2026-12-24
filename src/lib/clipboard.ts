import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/tauri";

/** Write text to the system clipboard (native in the desktop app). */
export async function copyText(text: string): Promise<void> {
  if (isTauriRuntime()) await invoke("copy_text", { text });
  else await navigator.clipboard.writeText(text);
}

/** Read text from the system clipboard; empty string when unavailable. */
export async function pasteText(): Promise<string> {
  try {
    return (isTauriRuntime() ? await invoke<string>("paste_text") : await navigator.clipboard.readText()) ?? "";
  } catch {
    return "";
  }
}
