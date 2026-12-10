import { FLOWS, PUBLIC_REPLIES } from './flows.js';
import { matchFlow, render, tokenize } from './match.js';
import { GraphError } from './meta.js';

const HOUR = 3_600_000;
// Private replies are allowed for 7 days after the comment; stop at 6.5 so a slow retry never hits the wall.
export const PRIVATE_REPLY_WINDOW = 6.5 * 24 * HOUR;

const flowById = (id) => FLOWS.find((f) => f.id === id.split(':')[0]);
const hourKey = (prefix, now) => `${prefix}:${Math.floor(now / HOUR)}`;
const pick = (arr, seed) => arr[[...String(seed)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % arr.length];

/**
 * ctx = { store, meta, env, now: () => ms, log }
 * Returns a list of per-event outcomes (useful for logs and tests).
 */
export async function processWebhook(payload, ctx) {
  if (payload?.object !== 'instagram') return [];
  const out = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field === 'comments') out.push(await onComment(change.value ?? {}, ctx));
    }
    for (const m of entry.messaging ?? []) out.push(await onMessage(m, ctx));
  }
  return out;
}

async function onComment(v, ctx) {
  const { store, env } = ctx;
  if (!v.id || !v.from?.id) return { skip: 'malformed' };
  if (v.from.id === env.IG_USER_ID) return { id: v.id, skip: 'own_comment' }; // our own public replies fire webhooks too
  const hit = matchFlow(v.text);
  const ev = {
    id: v.id, kind: 'comment', media_id: v.media?.id, user_id: v.from.id, username: v.from.username,
    text: (v.text ?? '').slice(0, 500), flow_id: hit?.flow.id ?? null, status: hit ? 'queued' : 'ignored', created_at: ctx.now(),
  };
  if (!(await store.claim(ev))) return { id: v.id, skip: 'duplicate' };
  if (!hit) return { id: v.id, skip: 'no_keyword' };
  return deliver(ev, ctx);
}

async function onMessage(m, ctx) {
  const { store, env } = ctx;
  const msg = m.message;
  if (!msg?.mid || msg.is_echo || msg.is_deleted || m.sender?.id === env.IG_USER_ID) return { skip: 'not_inbound_text' };
  const text = msg.quick_reply?.payload ?? msg.text ?? '';
  // In DMs only short messages trigger the bot. Longer ones are real conversations for the owner.
  if (tokenize(text).length > 3) {
    await store.claim({ id: msg.mid, kind: 'dm', user_id: m.sender.id, text: text.slice(0, 500), status: 'ignored', created_at: ctx.now() });
    return { id: msg.mid, skip: 'conversation' };
  }
  let flowId = matchFlow(text)?.flow.id ?? null;
  if (!flowId) {
    // Answers to a question a flow asked ("Reply YES", "NEW or DANCED").
    const c = await store.getContact(m.sender.id);
    const last = c?.last_flow && flowById(c.last_flow);
    const word = tokenize(text)[0]?.toLowerCase();
    if (last?.followups?.[word]) flowId = `${last.id}:${word}`;
  }
  const ev = { id: msg.mid, kind: 'dm', user_id: m.sender.id, text: text.slice(0, 500), flow_id: flowId, status: flowId ? 'queued' : 'ignored', created_at: ctx.now() };
  if (!(await store.claim(ev))) return { id: msg.mid, skip: 'duplicate' };
  if (!flowId) return { id: msg.mid, skip: 'no_keyword' };
  return deliver(ev, ctx);
}

function dmText(ev) {
  const [id, follow] = ev.flow_id.split(':');
  const flow = flowById(id);
  return render(follow ? flow.followups[follow] : flow.dm); // no {name} in DMs: "Hey @user!" reads like a bot
}

/** Send (or re-send from the queue). Safe to call repeatedly for the same event. */
export async function deliver(ev, ctx) {
  const { store, meta, env, log = () => {} } = ctx;
  const now = ctx.now();
  if (ev.kind === 'comment' && now - ev.created_at > PRIVATE_REPLY_WINDOW) {
    await store.setStatus(ev.id, 'expired');
    return { id: ev.id, status: 'expired' };
  }
  if ((await store.incr(hourKey('dm', now))) > Number(env.MAX_DM_PER_HOUR ?? 150)) {
    return { id: ev.id, status: 'queued' }; // cron drains it next hour
  }
  const text = dmText(ev);
  if (env.DRY_RUN !== 'false') {
    log('DRY_RUN dm', ev.id, ev.flow_id, text);
    await store.setStatus(ev.id, 'dry_run');
    return { id: ev.id, status: 'dry_run', text };
  }
  try {
    if (ev.kind === 'comment') await meta.privateReply(ev.id, text);
    else await meta.sendDm(ev.user_id, text);
  } catch (err) {
    const retry = err instanceof GraphError && err.retryable;
    await store.setStatus(ev.id, retry ? 'failed' : 'dead', String(err.message).slice(0, 300), true);
    log('send error', ev.id, err.message);
    return { id: ev.id, status: retry ? 'failed' : 'dead', error: err.message };
  }
  await store.setStatus(ev.id, 'sent', null, true);
  await store.touchContact(ev.user_id, ev.username, ev.flow_id.split(':')[0]);

  // Public reply is social proof ("sent you a DM"). Best effort: never fails the event.
  if (ev.kind === 'comment' && (await store.claimPublicReply(ev.media_id, ev.user_id))
      && (await store.incr(hourKey('pub', now))) <= Number(env.MAX_PUBLIC_REPLY_PER_HOUR ?? 60)) {
    try {
      await meta.replyToComment(ev.id, render(pick(PUBLIC_REPLIES, ev.id), { username: ev.username }));
    } catch (err) {
      log('public reply error', ev.id, err.message);
    }
  }
  return { id: ev.id, status: 'sent' };
}

/** Cron: drain the queue and retry transient failures. */
export async function drain(ctx, limit = 50) {
  const rows = await ctx.store.pending(limit, ctx.now() - PRIVATE_REPLY_WINDOW);
  const out = [];
  for (const ev of rows) out.push(await deliver(ev, ctx));
  return out;
}

/** Cron: refresh the 60-day token when it is older than 7 days. */
export async function maybeRefreshToken(ctx) {
  const { store, meta } = ctx;
  const last = await store.get('token_refreshed_at');
  if (last && ctx.now() - Number(last.v) < 7 * 24 * HOUR) return 'fresh';
  const { access_token } = await meta.refreshToken();
  await store.set('ig_token', access_token);
  await store.set('token_refreshed_at', ctx.now());
  meta.token = access_token;
  return 'refreshed';
}
