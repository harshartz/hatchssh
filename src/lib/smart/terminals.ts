/** Open terminals by session id, so other parts of the app can type into them. */
interface OpenTerminal {
  /** Type text at the prompt, as a paste. */
  insert: (text: string) => void;
}

const terminals = new Map<string, OpenTerminal>();

export function registerTerminal(sessionId: string, terminal: OpenTerminal): () => void {
  terminals.set(sessionId, terminal);
  return () => {
    if (terminals.get(sessionId) === terminal) terminals.delete(sessionId);
  };
}

/** Put text at a session's prompt without running it. False when that terminal isn't open. */
export function insertIntoTerminal(sessionId: string | null, text: string): boolean {
  const terminal = sessionId ? terminals.get(sessionId) : undefined;
  terminal?.insert(text.replace(/[\r\n]+$/, ""));
  return terminal !== undefined;
}
