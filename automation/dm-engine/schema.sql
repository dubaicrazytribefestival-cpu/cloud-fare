-- One row per inbound comment or DM we have seen. Primary key = Meta's id, so webhook retries are no-ops.
CREATE TABLE IF NOT EXISTS events (
  id          TEXT PRIMARY KEY,          -- comment_id or message mid
  kind        TEXT NOT NULL,             -- 'comment' | 'dm'
  media_id    TEXT,
  user_id     TEXT,
  username    TEXT,
  text        TEXT,
  flow_id     TEXT,                      -- matched flow, NULL if no keyword
  status      TEXT NOT NULL,             -- ignored | queued | sent | failed | dry_run
  attempts    INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_status ON events(status, created_at);
CREATE INDEX IF NOT EXISTS events_flow ON events(flow_id, created_at);

CREATE TABLE IF NOT EXISTS contacts (
  user_id      TEXT PRIMARY KEY,
  username     TEXT,
  first_seen   INTEGER NOT NULL,
  last_seen    INTEGER NOT NULL,
  last_flow    TEXT,
  flows_count  INTEGER NOT NULL DEFAULT 0
);

-- Public reply dedupe: one public reply per user per post.
CREATE TABLE IF NOT EXISTS public_replies (
  media_id  TEXT NOT NULL,
  user_id   TEXT NOT NULL,
  at        INTEGER NOT NULL,
  PRIMARY KEY (media_id, user_id)
);

-- Hourly send counters (rate guard) and the refreshed access token.
CREATE TABLE IF NOT EXISTS kv (
  k          TEXT PRIMARY KEY,
  v          TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
