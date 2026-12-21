export async function readLimitedBodyText(request: Request, maxBytes: number) {
  const declaredLength = Number(request.headers.get('content-length') ?? '0');

  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false as const };
  }

  if (!request.body) {
    return { ok: true as const, text: '' };
  }

  const reader = request.body.getReader();

  const chunks: Uint8Array[] = [];

  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel();

        return { ok: false as const };
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);

  let offset = 0;

  for (const chunk of chunks) {
    merged.set(chunk, offset);

    offset += chunk.byteLength;
  }

  return {
    ok: true as const,
    text: new TextDecoder().decode(merged),
  };
}
