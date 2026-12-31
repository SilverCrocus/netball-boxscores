import { Client } from 'pg';

type Limiter = { limit(input: { key: string }): Promise<{ success: boolean }> };
export interface MatchCache {
  get<T>(key: string, type: 'json'): Promise<T | null>;
  get<T>(keys: string[], type: 'json'): Promise<Map<string, T | null>>;
  put(key: string, value: string): Promise<void>;
}
export interface Bindings {
  PUBLIC_MATCHES?: MatchCache;
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB: { connectionString: string };
  AUTH_LIMIT: Limiter;
  QUERY_LIMIT: Limiter;
  AI_LIMIT: Limiter;
  AI?: {
    run(model: string, data: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<unknown>;
  };
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  OPENAI_API_KEY?: string;
  RELEASE: string;
}
export type Background = { waitUntil(task: Promise<unknown>): void };

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export class Backend {
  readonly url: URL;
  private connection?: Promise<Client>;
  constructor(
    readonly request: Request,
    readonly env: Bindings,
    readonly ctx: Background,
  ) {
    this.url = new URL(request.url);
  }
  async query<T>(sql: string, params: unknown[] = []): Promise<T> {
    if (!this.connection) {
      const client = new Client({
        connectionString: this.env.DB.connectionString,
        connectionTimeoutMillis: 4500,
        query_timeout: 6500,
        application_name: 'centrepass_worker',
      });
      client.on('error', () => console.error('Database connection lost'));
      this.connection = client.connect().then(() => client);
    }
    const client = await this.connection;
    const { rows } = await client.query(sql, params);
    return rows[0].result as T;
  }
  close() {
    if (this.connection) this.ctx.waitUntil(this.connection.then((c) => c.end()).catch(() => undefined));
  }
  async asset(path: string) {
    return this.env.ASSETS.fetch(new Request(new URL(path, this.url.origin)));
  }
  async read<T>(path: string) {
    const response = await this.asset(path);
    if (!response.ok || !response.headers.get('Content-Type')?.includes('json')) {
      throw new HttpError(503, 'That report is unavailable. Please try again.');
    }
    return (await response.json()) as T;
  }
  async throttle(which: 'AUTH_LIMIT' | 'QUERY_LIMIT' | 'AI_LIMIT', scope: string) {
    const address = this.request.headers.get('CF-Connecting-IP') ?? 'local';
    const result = await this.env[which].limit({ key: scope + '-' + address });
    if (!result.success) throw new HttpError(429, 'Too many requests. Try again in a minute.');
  }
  assertOrigin() {
    const origin = this.request.headers.get('Origin');
    if (origin !== this.url.origin || this.request.headers.get('Sec-Fetch-Site') === 'cross-site') {
      throw new HttpError(403, 'Open CentrePass and try again.');
    }
  }
  async body(maxBytes = 4096) {
    if (!/^application\/json(?:;|$)/i.test(this.request.headers.get('Content-Type') ?? '')) {
      throw new HttpError(415, 'Expected JSON.');
    }
    const sizeError = new HttpError(413, 'Request too large.');
    if (Number(this.request.headers.get('Content-Length')) > maxBytes) throw sizeError;
    const reader = this.request.body?.getReader();
    if (!reader) throw new HttpError(400, 'Missing body.');
    const buffer = new Uint8Array(maxBytes);
    let used = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (used + value.length > maxBytes) {
          await reader.cancel();
          throw sizeError;
        }
        buffer.set(value, used);
        used += value.length;
      }
      const json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, used)));
      if (json && typeof json === 'object' && !Array.isArray(json)) return json as Record<string, unknown>;
    } catch (error) {
      if (error instanceof HttpError) throw error;
    } finally {
      reader.releaseLock();
    }
    throw new HttpError(400, 'Invalid request.');
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}
export function requireMethod(request: Request, ...methods: string[]) {
  if (!methods.includes(request.method)) throw new HttpError(405, 'That method is unavailable.');
}
