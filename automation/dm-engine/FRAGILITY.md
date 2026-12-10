# Fragility check: DM Engine

Verdict: **feasible, low running risk once live.** The main exposure is Meta platform policy and setup, not the code. Every code-level failure mode below is either handled or covered by a test (18 unit tests, plus a local end-to-end run on wrangler + D1 with signed webhooks).

## Found and fixed during the check

| # | Issue | Impact if shipped | Fix |
|---|---|---|---|
| F1 | `fetch` stored on an object loses its binding in Workers ("Illegal invocation") | **Every DM and token refresh would fail in production.** Unit tests in Node did not catch it; the local wrangler run did | Wrapped `fetch`; verified in wrangler that the call now goes out |
| F2 | Keyword inside a normal sentence ("my first time…", "start dancing again") | Unwanted bot DMs and spam-looking replies | Fires only on short comments (≤3 words), CAPS keywords, or low-ambiguity words (ROOTS, SOLO, BASIC…). Tested |
| F3 | MUSIC DM still had `[3 songs: owner to choose]` | A placeholder DM'd to real leads | MUSIC disabled; a test now blocks any `[placeholder]`, unapproved AED price or paused line |

## Platform risks (Meta)

| Risk | Likelihood | Mitigation |
|---|---|---|
| **Private Reply limits**: 1 DM per comment, only within 7 days | Certain (rule) | Dedupe on comment id; queue expires at 6.5 days |
| **24h messaging window** for follow-ups | Certain (rule) | Follow-ups only answer the user's own message, so they are always inside the window |
| **DM lands in "Message requests"** for non-followers | High | Public reply says "check your message requests"; this is the same for ManyChat |
| **Webhook disabled** if the endpoint is slow or erroring | Low | Returns 200 straight away and does the work in `waitUntil` |
| **Token expiry** (60 days) | Medium without automation | Weekly auto-refresh, stored in D1. Failure logs `TOKEN REFRESH FAILED`. **Watch `/admin/health` monthly.** If the token dies (password change, permission removed), re-generate it and run `wrangler secret put` |
| **Rate limits / spam flags** from identical public replies | Medium | 5 rotating replies, 1 per user per post, 60/h public cap, 150/h DM cap with queue overflow |
| **Webhooks need a Live app** | Certain | Privacy page and data-deletion callback are built in; no App Review needed for our own account |
| **API version sunset** (Graph versions live about 2 years) | Certain, slow | `GRAPH_VERSION` var; bump it yearly |
| Meta changes the Private Replies policy | Low | The same exposure as ManyChat (it uses the same API) |

## Operational risks

| Risk | Mitigation |
|---|---|
| Double DMs from the old Instagram auto-replies | Setup step 7: turn them off for the same keywords |
| Bot answers a human conversation | DMs only trigger on ≤3-word messages; echoes and our own messages are ignored |
| Reply loop (our public reply triggers a webhook) | Our own account's comments are skipped (tested) |
| Forged webhook requests | HMAC-SHA256 signature check with a constant-time compare (tested) |
| Partial failure (DM sent, then crash before the status is saved) | The retry gets a permanent error and is marked dead. No double DM |
| Lead data and privacy (UAE PDPL) | Minimal data, privacy page, deletion endpoint, 12-month retention statement |

## Not built (on purpose)

- **Follow-gate** ("follow us to unlock"): fragile, and it reads as engagement bait. Add it only if follower growth becomes the goal.
- **Any-comment-on-post trigger**: possible later (a media_id → flow map). Today keywords keep it precise.
- **Image attachments** (ROOTS family tree): Private Replies are text-only. Send the link in the DM, or attach in a follow-up inside the 24h window.

## What is still unverified here

Live Meta calls could not run from this sandbox, which has no network route to Instagram. Confirm the go-live checklist in README.md on the real account before you set `DRY_RUN=false`.
