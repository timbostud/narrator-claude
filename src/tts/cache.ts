// Downloads a file once (with progress) and keeps it in Cache Storage so the
// voices work offline afterwards.
export async function fetchCached(
  url: string,
  bucket: string,
  onProgress: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(`narrator-${bucket}-v1`);
    const hit = await cache.match(url);
    if (hit) {
      const buf = await hit.arrayBuffer();
      onProgress(buf.byteLength, buf.byteLength);
      return buf;
    }
  } catch {
    cache = null; // Cache Storage unavailable (private mode) – just download
  }

  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${url}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.byteLength;
    onProgress(loaded, total);
  }
  const buf = new Uint8Array(loaded);
  let off = 0;
  for (const p of parts) { buf.set(p, off); off += p.byteLength; }
  try {
    await cache?.put(url, new Response(buf, { headers: { "content-type": "application/octet-stream" } }));
  } catch { /* quota exceeded – fine, works online */ }
  return buf.buffer;
}

export async function clearVoiceCaches(): Promise<void> {
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith("narrator-") || k.startsWith("transformers")).map((k) => caches.delete(k)));
}
