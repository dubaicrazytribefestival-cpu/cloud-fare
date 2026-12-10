import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { matchFlow, render, osa } from '../src/match.js';
import { FLOWS, PUBLIC_REPLIES } from '../src/flows.js';
import { MemoryStore } from '../src/store.js';
import { Meta, verifySignature, GraphError } from '../src/meta.js';
import { processWebhook, drain, maybeRefreshToken, PRIVATE_REPLY_WINDOW } from '../src/handler.js';

const ME = '1789';
const comment = (id, text, from = 'u1', username = 'sara.dxb') => ({
  object: 'instagram',
  entry: [{ id: ME, time: 1, changes: [{ field: 'comments', value: { id, text, from: { id: from, username }, media: { id: 'm1' } } }] }],
});
const dm = (mid, text, from = 'u1', extra = {}) => ({
  object: 'instagram', entry: [{ id: ME, time: 1, messaging: [{ sender: { id: from }, recipient: { id: ME }, message: { mid, text, ...extra } }] }],
});

function harness({ env = {}, fail } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null, method: init.method ?? 'GET' });
    if (fail) { const f = fail(url, calls.length); if (f) return new Response(JSON.stringify(f.body), { status: f.status }); }
    if (url.includes('refresh_access_token')) return Response.json({ access_token: 'NEW', expires_in: 5184000 });
    return Response.json({ id: 'ok' });
  };
  let t = 1_000_000_000_000;
  const ctx = {
    store: new MemoryStore(),
    meta: new Meta({ host: 'https://graph.instagram.com', version: 'v24.0', igUserId: ME, token: 'T', fetchImpl }),
    env: { IG_USER_ID: ME, DRY_RUN: 'false', MAX_DM_PER_HOUR: '150', MAX_PUBLIC_REPLY_PER_HOUR: '60', ...env },
    now: () => t, advance: (ms) => (t += ms),
  };
  return { ctx, calls };
}

// ---------- matching ----------
test('matches plain, lowercase, emoji and typo keywords', () => {
  for (const [text, id] of [['START', 'START'], ['start 🔥', 'START'], ['Roots!!', 'ROOTS'], ['strat', 'START'], ['practise', 'PRACTICE'],
    ['@friend SOLO', 'SOLO'], ['I want the ROOTS tree please', 'ROOTS'], ['basics', 'BASIC'], ['Básic', 'BASIC'], ['class pls', 'START']]) {
    assert.equal(matchFlow(text)?.flow.id, id, text);
  }
});

test('does not fire on keywords buried in ordinary sentences', () => {
  for (const text of ['my first time at a social was scary', 'I will start dancing again next year', 'love this dance so much guys',
    'when is the next class happening near marina', '', '🔥🔥🔥', 'amazing']) {
    assert.equal(matchFlow(text), null, text);
  }
});

test('osa distance handles transposition', () => {
  assert.equal(osa('strat', 'start'), 1);
  assert.equal(osa('basic', 'magic'), 2);
});

test('render drops {name} cleanly when absent', () => {
  assert.equal(render('Hey {name}! hi'), 'Hey! hi');
  assert.equal(render('Sent you a DM {name} 💃', { username: 'sara' }), 'Sent you a DM @sara 💃');
});

// ---------- copy rules (fail the build if someone breaks them) ----------
test('flow copy obeys brand and platform rules', () => {
  const seen = new Set();
  for (const f of FLOWS) {
    for (const k of f.keywords) { assert.ok(!seen.has(k), `duplicate keyword ${k}`); seen.add(k); }
    for (const text of [f.dm, ...Object.values(f.followups ?? {})]) {
      assert.ok(text.length <= 1000, `${f.id} DM too long`);
      assert.ok(!/\[[^\]]+\]/.test(text), `${f.id} has an unfilled [placeholder]`);
      for (const m of text.matchAll(/AED\s?(\d+)/g)) assert.ok(['50', '30'].includes(m[1]), `${f.id}: price AED ${m[1]} not approved for public/auto use`);
      assert.ok(!/dominican/i.test(text), `${f.id}: 'Bachata is Dominican' line is paused by the owner`);
    }
  }
  for (const r of PUBLIC_REPLIES) assert.ok(r.length <= 300);
  assert.ok(PUBLIC_REPLIES.length >= 4, 'need rotation to avoid spam flags');
});

// ---------- comment → DM flow ----------
test('keyword comment sends one private reply and one public reply', async () => {
  const { ctx, calls } = harness();
  const [r] = await processWebhook(comment('c1', 'ROOTS'), ctx);
  assert.equal(r.status, 'sent');
  assert.deepEqual(calls[0].body.recipient, { comment_id: 'c1' });
  assert.match(calls[0].body.message.text, /family tree/);
  assert.ok(!calls[0].body.message.text.includes('{name}'));
  assert.match(calls[1].url, /c1\/replies\?message=/);
  assert.equal(calls.length, 2);
});

test('webhook retries (same comment id) never double-DM', async () => {
  const { ctx, calls } = harness();
  await processWebhook(comment('c1', 'SOLO'), ctx);
  const [r] = await processWebhook(comment('c1', 'SOLO'), ctx);
  assert.equal(r.skip, 'duplicate');
  assert.equal(calls.filter((c) => c.body?.recipient).length, 1);
});

test('our own comments are ignored (no reply loop)', async () => {
  const { ctx, calls } = harness();
  const [r] = await processWebhook(comment('c9', 'START', ME, 'dubaibachata'), ctx);
  assert.equal(r.skip, 'own_comment');
  assert.equal(calls.length, 0);
});

test('one public reply per user per post, DMs still go out', async () => {
  const { ctx, calls } = harness();
  await processWebhook(comment('c1', 'SOLO'), ctx);
  await processWebhook(comment('c2', 'BASIC'), ctx);
  assert.equal(calls.filter((c) => c.url.includes('/replies')).length, 1);
  assert.equal(calls.filter((c) => c.body?.recipient).length, 2);
});

test('DRY_RUN (default) sends nothing', async () => {
  const { ctx, calls } = harness({ env: { DRY_RUN: undefined } });
  const [r] = await processWebhook(comment('c1', 'START'), ctx);
  assert.equal(r.status, 'dry_run');
  assert.equal(calls.length, 0);
});

test('hourly cap queues overflow and cron drains it next hour', async () => {
  const { ctx, calls } = harness({ env: { MAX_DM_PER_HOUR: '2' } });
  for (let i = 0; i < 4; i++) await processWebhook(comment(`c${i}`, 'START', `u${i}`), ctx);
  assert.equal(calls.filter((c) => c.body?.recipient).length, 2);
  ctx.advance(3_600_000);
  await drain(ctx);
  assert.equal(calls.filter((c) => c.body?.recipient).length, 4);
});

test('transient Graph error retries; permanent error goes dead', async () => {
  const { ctx } = harness({ fail: (url, n) => (n === 1 ? { status: 500, body: { error: { message: 'boom', code: 2 } } } : null) });
  const [r1] = await processWebhook(comment('c1', 'START'), ctx);
  assert.equal(r1.status, 'failed');
  const [r2] = await drain(ctx);
  assert.equal(r2.status, 'sent');

  const h2 = harness({ fail: () => ({ status: 400, body: { error: { message: 'outside window', code: 10, error_subcode: 2534022 } } }) });
  const [r3] = await processWebhook(comment('c2', 'START'), h2.ctx);
  assert.equal(r3.status, 'dead');
  assert.equal((await drain(h2.ctx)).length, 0);
});

test('queued comments past the 7-day private-reply window are dropped, not sent', async () => {
  const { ctx, calls } = harness({ env: { MAX_DM_PER_HOUR: '0' } });
  await processWebhook(comment('c1', 'START'), ctx);
  ctx.advance(PRIVATE_REPLY_WINDOW + 1);
  ctx.env.MAX_DM_PER_HOUR = '150';
  await drain(ctx);
  assert.equal(calls.length, 0);
});

// ---------- DM flow ----------
test('DM keyword replies inside the conversation; echoes and long messages are ignored', async () => {
  const { ctx, calls } = harness();
  const [a] = await processWebhook(dm('m1', 'START'), ctx);
  assert.equal(a.status, 'sent');
  assert.deepEqual(calls[0].body.recipient, { id: 'u1' });
  assert.equal((await processWebhook(dm('m2', 'START', ME, { is_echo: true }), ctx))[0].skip, 'not_inbound_text');
  assert.equal((await processWebhook(dm('m3', 'can I start next week with my wife, is that ok?'), ctx))[0].skip, 'conversation');
  assert.equal(calls.length, 1);
});

test('follow-up answers use the last flow (BACHATA → NEW)', async () => {
  const { ctx, calls } = harness();
  await processWebhook(dm('m1', 'bachata'), ctx);
  const [r] = await processWebhook(dm('m2', 'new'), ctx);
  assert.equal(r.status, 'sent');
  assert.match(calls[1].body.message.text, /Foundation is made for you/);
  const [r2] = await processWebhook(dm('m3', 'maybe'), ctx);
  assert.equal(r2.skip, 'no_keyword');
});

// ---------- security & ops ----------
test('signature verification', async () => {
  const body = JSON.stringify(comment('c1', 'START'));
  const good = 'sha256=' + createHmac('sha256', 'secret').update(body).digest('hex');
  assert.equal(await verifySignature(body, good, 'secret'), true);
  assert.equal(await verifySignature(body + ' ', good, 'secret'), false);
  assert.equal(await verifySignature(body, 'sha256=00', 'secret'), false);
  assert.equal(await verifySignature(body, null, 'secret'), false);
});

test('token refresh runs at most weekly and swaps the token', async () => {
  const { ctx } = harness();
  assert.equal(await maybeRefreshToken(ctx), 'refreshed');
  assert.equal(ctx.meta.token, 'NEW');
  assert.equal(await maybeRefreshToken(ctx), 'fresh');
});

test('GraphError classifies retryable codes', () => {
  assert.equal(new GraphError(500, {}).retryable, true);
  assert.equal(new GraphError(400, { error: { code: 4 } }).retryable, true);
  assert.equal(new GraphError(400, { error: { code: 10 } }).retryable, false);
});
