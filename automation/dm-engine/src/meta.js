// Thin client for the Instagram API with Instagram Login (graph.instagram.com).
// Every call goes through `this.fetch` so tests can stub it.

const enc = new TextEncoder();

/** Verify Meta's X-Hub-Signature-256 header against the raw body. Constant-time compare. */
export async function verifySignature(rawBody, header, appSecret) {
  if (!header || !header.startsWith('sha256=') || !appSecret) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
  const expected = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  const got = header.slice(7).toLowerCase();
  if (got.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export class GraphError extends Error {
  constructor(status, body) {
    super(`Graph ${status}: ${body?.error?.message ?? JSON.stringify(body)}`);
    this.status = status;
    this.code = body?.error?.code;
    this.subcode = body?.error?.error_subcode;
  }
  /** Retry only throttling and transient server errors. Permanent errors (expired window, blocked user) fail fast. */
  get retryable() {
    return this.status >= 500 || this.status === 429 || [1, 2, 4, 17, 32, 613].includes(this.code);
  }
}

export class Meta {
  // fetch is wrapped: a bare `fetch` reference stored on an object throws "Illegal invocation" in Workers.
  constructor({ host, version, igUserId, token, fetchImpl = (...a) => fetch(...a) }) {
    Object.assign(this, { host, version, igUserId, token, fetch: fetchImpl });
  }

  async call(path, { method = 'GET', json, query } = {}) {
    const url = new URL(`${this.host}/${this.version}/${path}`);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
    const res = await this.fetch(url.toString(), {
      method,
      headers: { Authorization: `Bearer ${this.token}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : undefined,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) throw new GraphError(res.status, body);
    return body;
  }

  /** Private Reply: one DM per comment, allowed up to 7 days after the comment. Text only. */
  privateReply(commentId, text) {
    return this.call(`${this.igUserId}/messages`, { method: 'POST', json: { recipient: { comment_id: commentId }, message: { text } } });
  }

  /** Normal DM. Only works inside the 24h window after the user messaged us. */
  sendDm(userId, text) {
    return this.call(`${this.igUserId}/messages`, { method: 'POST', json: { recipient: { id: userId }, message: { text } } });
  }

  /** Public reply under the comment. */
  replyToComment(commentId, text) {
    return this.call(`${commentId}/replies`, { method: 'POST', query: { message: text } });
  }

  /** Long-lived tokens last 60 days; refreshable once they are >24h old. Returns { access_token, expires_in }. */
  async refreshToken() {
    const url = new URL(`${this.host}/refresh_access_token`);
    url.searchParams.set('grant_type', 'ig_refresh_token');
    url.searchParams.set('access_token', this.token);
    const res = await this.fetch(url.toString());
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) throw new GraphError(res.status, body);
    return body;
  }
}
