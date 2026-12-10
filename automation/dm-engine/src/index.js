import { D1Store } from './store.js';
import { Meta, verifySignature } from './meta.js';
import { processWebhook, drain, maybeRefreshToken } from './handler.js';

async function context(env) {
  const store = new D1Store(env.DB);
  const saved = await store.get('ig_token'); // refreshed token wins over the original secret
  const meta = new Meta({ host: env.GRAPH_HOST, version: env.GRAPH_VERSION, igUserId: env.IG_USER_ID, token: saved?.v ?? env.IG_ACCESS_TOKEN });
  return { store, meta, env, now: () => Date.now(), log: (...a) => console.log(...a) };
}

const json = (body, status = 200) => new Response(JSON.stringify(body, null, 2), { status, headers: { 'Content-Type': 'application/json' } });
const html = (body) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font:16px/1.5 system-ui;max-width:640px;margin:40px auto;padding:0 16px">${body}`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

export default {
  async fetch(req, env, execCtx) {
    const url = new URL(req.url);

    // Meta webhook verification handshake.
    if (url.pathname === '/webhook' && req.method === 'GET') {
      const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env.VERIFY_TOKEN;
      return ok ? new Response(url.searchParams.get('hub.challenge')) : new Response('forbidden', { status: 403 });
    }

    if (url.pathname === '/webhook' && req.method === 'POST') {
      const raw = await req.text();
      if (!(await verifySignature(raw, req.headers.get('x-hub-signature-256'), env.META_APP_SECRET))) {
        return new Response('bad signature', { status: 401 });
      }
      let payload;
      try { payload = JSON.parse(raw); } catch { return new Response('bad json', { status: 400 }); }
      // Answer 200 fast (Meta retries and eventually disables slow webhooks); work continues in the background.
      execCtx.waitUntil(context(env).then((ctx) => processWebhook(payload, ctx)).catch((e) => console.error('webhook', e)));
      return new Response('ok');
    }

    // Required for a Live Meta app.
    if (url.pathname === '/privacy') {
      return html(`<h1>Privacy policy: Dubai Bachata Instagram assistant</h1>
<p>When you comment a keyword on an @dubaibachata post or send us a keyword in a DM, we store your Instagram user id, username, the comment or message text and which reply we sent, so that we answer you once and can follow up on your request.</p>
<p>We do not sell or share this data. It is kept for up to 12 months. To delete it, use Instagram's "Remove app" option, or message us on WhatsApp +971 58 642 5833 and we delete it within 7 days.</p>`);
    }
    if (url.pathname === '/data-deletion' && req.method === 'POST') {
      // Meta sends signed_request; we only need the user id. Signature check guards against forged deletes.
      const form = await req.formData();
      const userId = await parseSignedRequest(form.get('signed_request'), env.META_APP_SECRET);
      if (!userId) return new Response('bad request', { status: 400 });
      await new D1Store(env.DB).deleteUser(userId);
      const code = crypto.randomUUID();
      return json({ url: `${url.origin}/privacy?deleted=${code}`, confirmation_code: code });
    }

    if (url.pathname.startsWith('/admin/')) {
      if (!env.ADMIN_TOKEN || req.headers.get('authorization') !== `Bearer ${env.ADMIN_TOKEN}`) return new Response('forbidden', { status: 403 });
      const store = new D1Store(env.DB);
      if (url.pathname === '/admin/stats') {
        const days = Number(url.searchParams.get('days') ?? 7);
        return json({ days, rows: await store.stats(Date.now() - days * 86_400_000) });
      }
      if (url.pathname === '/admin/health') {
        const t = await store.get('token_refreshed_at');
        return json({ dry_run: env.DRY_RUN !== 'false', token_refreshed_at: t ? new Date(Number(t.v)).toISOString() : null });
      }
    }

    if (url.pathname === '/') return new Response('dm-engine ok');
    return new Response('not found', { status: 404 });
  },

  async scheduled(_event, env, execCtx) {
    execCtx.waitUntil((async () => {
      const ctx = await context(env);
      try { await maybeRefreshToken(ctx); } catch (e) { console.error('TOKEN REFRESH FAILED', e.message); }
      await drain(ctx);
    })());
  },
};

async function parseSignedRequest(signed, secret) {
  if (typeof signed !== 'string' || !signed.includes('.')) return null;
  const [sig, body] = signed.split('.');
  const b64 = (s) => s.replace(/-/g, '+').replace(/_/g, '/');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const sigBytes = Uint8Array.from(atob(b64(sig)), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(body)))) return null;
  try { return JSON.parse(atob(b64(body))).user_id ?? null; } catch { return null; }
}
