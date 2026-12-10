import { FLOWS, LOOSE_OK } from './flows.js';

const fold = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '');

/** Split into word tokens, keeping original casing. Emoji, punctuation and @mentions are dropped. */
export function tokenize(text) {
  return fold(String(text ?? ''))
    .replace(/@[\w.]+/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Optimal string alignment distance (Levenshtein + adjacent transposition), early-exit at > 1. */
export function osa(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

function tokenHits(token, keyword) {
  const t = token.toLowerCase();
  if (t === keyword || t === keyword + 's' || t === keyword + 'es') return true;
  return keyword.length >= 5 && t.length >= 5 && osa(t, keyword) <= 1; // "strat", "practise", "festval"
}

const isCaps = (tok) => tok.length >= 2 && tok === tok.toUpperCase() && /\p{Lu}/u.test(tok);

/**
 * Find the flow a comment or DM asks for.
 * Fires when: the message is short (<= 3 words), OR the keyword is in CAPS,
 * OR the flow is in LOOSE_OK (keyword unlikely in normal sentences).
 * Returns { flow, keyword } or null.
 */
export function matchFlow(text, flows = FLOWS) {
  const tokens = tokenize(text);
  if (!tokens.length || tokens.length > 40) return null; // long comments are conversations, route to a human
  const short = tokens.length <= 3;
  for (const tok of tokens) {
    for (const flow of flows) {
      const kw = flow.keywords.find((k) => tokenHits(tok, k));
      if (!kw) continue;
      if (short || isCaps(tok) || LOOSE_OK.has(flow.id)) return { flow, keyword: kw };
    }
  }
  return null;
}

export function render(template, { username } = {}) {
  const name = username ? `@${username}` : '';
  return template.replace(/\s?\{name\}/g, name ? ` ${name}` : '').replace(/\s+([!?.,])/g, '$1').trim();
}
