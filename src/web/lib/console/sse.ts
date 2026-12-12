// Reads a text/event-stream body (the console chat stream) and yields each `data:` payload parsed as JSON.
// Uses getReader() (works on older iOS Safari), one TextDecoder in streaming mode, and ignores `: ping` comments.
// Unparseable events are skipped. The caller treats every string inside as untrusted text.
export async function* readSse<T = unknown>(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<T> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const onAbort = () => { reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', onAbort, { once: true });
  const parse = (block: string): T | undefined => {
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (!data) return undefined;
    try { return JSON.parse(data) as T; } catch { return undefined; }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
      let i: number;
      while ((i = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        const evt = parse(block);
        if (evt !== undefined) yield evt;
      }
    }
    buffer += decoder.decode();
    const last = parse(buffer);
    if (last !== undefined) yield last;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try { reader.releaseLock(); } catch { /* already released */ }
  }
}
