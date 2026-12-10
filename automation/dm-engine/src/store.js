// Storage behind one interface: D1 in production, memory in tests.

export class D1Store {
  constructor(db) { this.db = db; }

  /** Returns true if this id is new. INSERT OR IGNORE makes Meta's webhook retries harmless. */
  async claim(ev) {
    const now = Date.now();
    const r = await this.db.prepare(
      `INSERT OR IGNORE INTO events (id, kind, media_id, user_id, username, text, flow_id, status, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).bind(ev.id, ev.kind, ev.media_id ?? null, ev.user_id ?? null, ev.username ?? null, ev.text ?? null, ev.flow_id ?? null, ev.status, now, now).run();
    return (r.meta?.changes ?? 0) > 0;
  }
  async setStatus(id, status, error = null, bumpAttempt = false) {
    await this.db.prepare(`UPDATE events SET status = ?, error = ?, attempts = attempts + ?, updated_at = ? WHERE id = ?`)
      .bind(status, error, bumpAttempt ? 1 : 0, Date.now(), id).run();
  }
  async pending(limit, olderThan) {
    const r = await this.db.prepare(
      `SELECT * FROM events WHERE status IN ('queued','failed') AND attempts < 3 AND created_at > ? ORDER BY created_at LIMIT ?`
    ).bind(olderThan, limit).all();
    return r.results ?? [];
  }
  async touchContact(userId, username, flowId) {
    const now = Date.now();
    await this.db.prepare(
      `INSERT INTO contacts (user_id, username, first_seen, last_seen, last_flow, flows_count) VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT(user_id) DO UPDATE SET username = excluded.username, last_seen = excluded.last_seen,
       last_flow = excluded.last_flow, flows_count = flows_count + 1`
    ).bind(userId, username ?? null, now, now, flowId).run();
  }
  async getContact(userId) {
    return (await this.db.prepare(`SELECT * FROM contacts WHERE user_id = ?`).bind(userId).first()) ?? null;
  }
  async claimPublicReply(mediaId, userId) {
    const r = await this.db.prepare(`INSERT OR IGNORE INTO public_replies (media_id, user_id, at) VALUES (?, ?, ?)`)
      .bind(mediaId ?? '', userId ?? '', Date.now()).run();
    return (r.meta?.changes ?? 0) > 0;
  }
  /** Atomic per-hour counter. Returns the count after increment. */
  async incr(key) {
    const now = Date.now();
    const r = await this.db.prepare(
      `INSERT INTO kv (k, v, updated_at) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, updated_at = ? RETURNING v`
    ).bind(key, now, now).first();
    return Number(r?.v ?? 1);
  }
  async get(key) {
    const r = await this.db.prepare(`SELECT v, updated_at FROM kv WHERE k = ?`).bind(key).first();
    return r ? { v: r.v, updated_at: r.updated_at } : null;
  }
  async set(key, v) {
    const now = Date.now();
    await this.db.prepare(`INSERT INTO kv (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`)
      .bind(key, String(v), now).run();
  }
  async deleteUser(userId) {
    await this.db.batch([
      this.db.prepare(`DELETE FROM contacts WHERE user_id = ?`).bind(userId),
      this.db.prepare(`DELETE FROM events WHERE user_id = ?`).bind(userId),
      this.db.prepare(`DELETE FROM public_replies WHERE user_id = ?`).bind(userId),
    ]);
  }
  async stats(sinceMs) {
    const r = await this.db.prepare(
      `SELECT flow_id, status, COUNT(*) AS n FROM events WHERE created_at > ? GROUP BY flow_id, status ORDER BY n DESC`
    ).bind(sinceMs).all();
    return r.results ?? [];
  }
}

export class MemoryStore {
  constructor() { this.events = new Map(); this.contacts = new Map(); this.pub = new Set(); this.kv = new Map(); }
  async claim(ev) {
    if (this.events.has(ev.id)) return false;
    this.events.set(ev.id, { ...ev, attempts: 0, error: null, created_at: ev.created_at ?? Date.now() });
    return true;
  }
  async setStatus(id, status, error = null, bump = false) {
    const e = this.events.get(id); Object.assign(e, { status, error }); if (bump) e.attempts++;
  }
  async pending(limit, olderThan) {
    return [...this.events.values()].filter((e) => ['queued', 'failed'].includes(e.status) && e.attempts < 3 && e.created_at > olderThan).slice(0, limit);
  }
  async touchContact(user_id, username, last_flow) {
    const c = this.contacts.get(user_id) ?? { user_id, flows_count: 0 };
    this.contacts.set(user_id, { ...c, username, last_flow, flows_count: c.flows_count + 1 });
  }
  async getContact(u) { return this.contacts.get(u) ?? null; }
  async claimPublicReply(m, u) { const k = `${m}|${u}`; if (this.pub.has(k)) return false; this.pub.add(k); return true; }
  async incr(k) { const v = Number(this.kv.get(k)?.v ?? 0) + 1; this.kv.set(k, { v: String(v), updated_at: Date.now() }); return v; }
  async get(k) { return this.kv.get(k) ?? null; }
  async set(k, v) { this.kv.set(k, { v: String(v), updated_at: Date.now() }); }
  async deleteUser(u) {
    this.contacts.delete(u);
    for (const [id, e] of this.events) if (e.user_id === u) this.events.delete(id);
  }
  async stats() { return []; }
}
