type NextFetchInit = RequestInit & {
  next?: { revalidate?: number };
};

type FetchOptions = {
  url: string;
  label: string;
  timeoutMs: number;
  maxBytes: number;
  init?: NextFetchInit;
};

export async function fetchTextWithinLimits(input: FetchOptions): Promise<string> {
  const response = await fetch(input.url, {
    ...input.init,
    signal: AbortSignal.timeout(input.timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`${input.label} error: ${response.status} ${response.statusText}`.trim());
  }

  const declaredLength = Number(response.headers?.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > input.maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`${input.label} response exceeded ${input.maxBytes} bytes`);
  }

  // Native responses stream through the byte counter. Some test and
  // framework adapters only supply json() or text() without a web stream.
  if (!response.body) {
    const raw =
      typeof response.text === 'function' ? await response.text() : JSON.stringify(await response.json());
    if (new TextEncoder().encode(raw).length > input.maxBytes)
      throw new Error(`${input.label} response exceeded ${input.maxBytes} bytes`);
    return raw;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let raw = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) {
        raw += decoder.decode();
        break;
      }
      bytes += chunk.value.byteLength;
      if (bytes > input.maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`${input.label} response exceeded ${input.maxBytes} bytes`);
      }
      raw += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }

  return raw;
}

export async function fetchJsonWithinLimits<T>(input: FetchOptions): Promise<T> {
  const raw = await fetchTextWithinLimits(input);
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`${input.label} response was not valid JSON`);
  }
}
