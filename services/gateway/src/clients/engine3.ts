import { DomainError, ErrorCode } from '@dark-storage/shared';
import { config } from '../config.js';

export interface Engine3RequestOptions {
  method?: string;
  path: string;
  body?: unknown;
  requestId?: string;
  actor?: { id: number; role: string; username?: string; display_name?: string } | null;
  user?: { id: number; role: string; username?: string; display_name?: string } | null;
  idempotencyKey?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export async function callEngine3<T>(opts: Engine3RequestOptions): Promise<{ status: number; data: T }> {
  const url = `${config.ENGINE3_URL}${opts.path}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), opts.timeoutMs ?? config.ENGINE3_COMMAND_TIMEOUT_MS);

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-internal-token': config.INTERNAL_TOKEN,
    'x-request-id': opts.requestId || crypto.randomUUID(),
    ...(opts.headers || {})
  };

  const effectiveActor = opts.actor || opts.user;
  if (effectiveActor) {
    headers['x-actor-id'] = effectiveActor.id.toString();
    headers['x-actor-role'] = effectiveActor.role;
    if (effectiveActor.username) {
      headers['x-actor-username'] = effectiveActor.username;
    } else if (effectiveActor.display_name) {
      headers['x-actor-username'] = effectiveActor.display_name;
    }
  }
  if (opts.idempotencyKey) {
    headers['x-idempotency-key'] = opts.idempotencyKey;
  }

  try {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    const json = (await res.json().catch(() => null)) as any;

    if (!res.ok) {
      const code = json?.error?.code || json?.code;
      const message = json?.error?.message || (typeof json?.error === 'string' ? json.error : json?.message) || `Engine 3 returned HTTP ${res.status}`;
      if (code) {
        throw new DomainError(code as ErrorCode, message, json?.details || json?.error?.details);
      }
      throw new DomainError('ENGINE3_UNAVAILABLE', message);
    }

    return { status: res.status, data: json as T };
  } catch (err) {
    clearTimeout(timeoutId);

    if (err instanceof DomainError) {
      throw err;
    }

    if (err instanceof Error && err.name === 'AbortError') {
      throw new DomainError('ENGINE3_UNAVAILABLE', 'Engine 3 request timed out');
    }

    throw new DomainError('ENGINE3_UNAVAILABLE', `Could not connect to Engine 3: ${String(err)}`);
  }
}
