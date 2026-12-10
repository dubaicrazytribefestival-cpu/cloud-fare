---
name: dm-autopilot
description: Run our in-house comment-to-DM engine (ManyChat replacement) for @dubaibachata. Use when adding or changing a DM keyword ("add keyword MUSIC", "comment X and we'll DM you"), writing the DM copy for a new reel, checking DM stats or failures, deploying or rolling back the engine, or auditing it for fragility. Code lives in automation/dm-engine.
---

# DM Autopilot

The engine is in `automation/dm-engine` (Cloudflare Worker + D1, official Instagram API). The README covers setup; FRAGILITY.md covers risks. DM copy follows `.claude/skills/dubai-bachata-social/references/communication-playbook.md` and the brand rules in `dubai-bachata-social`.

## 1. Add a keyword for a new post (the most common job)

1. Pick ONE keyword: a single word, not used in `src/flows.js`, and not a word people write in normal comments. Good: ROOTS, SOLO, BASIC. Risky: FIRST, AGAIN, START (these only fire when the comment is short or in CAPS, so tell people to "Comment ROOTS" in CAPS).
2. Write the DM using this formula, in Saj & Emi's voice:
   - **Deliver the promised thing first** (the drill, the tips, the checklist). The DM must be worth the comment.
   - **One next step**: class times + `${waLink('<KEYWORD>')}`, or a question with "Reply YES / NEW…".
   - If it asks a question, add `followups: { yes: '…' }` so the answer gets a reply.
   - Max 1000 characters. No package prices (AED 50 trial and AED 30 practice only). No `[placeholders]`. No "Bachata is Dominican" line (paused).
3. Add the flow to `src/flows.js`. If the word is low-ambiguity, add its id to `LOOSE_OK`.
4. Run `cd automation/dm-engine && npm test`. Copy rules are tests, so a broken rule fails the build.
5. Put the matching CTA in the caption's first line ("Comment ROOTS and we'll send you…") and in the pinned comment.
6. Commit. The owner (or Claude, with the owner's yes) runs `npm run deploy`. Deploying sends real DMs, so it needs an explicit yes.

## 2. Weekly check (add to the Monday run)

`GET /admin/stats?days=7` with the admin token. Report:
- DMs sent per keyword, which becomes **keyword → WhatsApp bookings** (ask the owner how many WhatsApp chats started with "(KEYWORD)")
- Any `failed` or `dead` rows. More than 5% dead means checking the token or permissions
- `/admin/health`: `dry_run` must be false; `token_refreshed_at` must be under 8 days old

Benchmarks: a reel with a strong keyword CTA should get keyword comments from **≥1% of reach**, and **≥15%** of DMs should become WhatsApp chats. Below that, fix the promise (the hook), not the bot.

## 3. Fragility audit (monthly, or after any change)

Run `npm test`, then go through FRAGILITY.md and confirm:
- [ ] Token refreshed in the last 8 days, Graph version less than 18 months old
- [ ] No overlap with Instagram's native auto-replies (double DMs)
- [ ] Every keyword used in a caption in the last 30 days exists in `flows.js` (grep the `content/` captions for "Comment X")
- [ ] Public reply variants still ≥4 and not repeated in the last week's comments
- [ ] Dead-letter rate under 5%

## 4. Incidents

| Symptom | Action |
|---|---|
| Wrong or embarrassing DM going out | Set `DRY_RUN="true"` in wrangler.toml and deploy (10 s kill switch), then fix the copy |
| No DMs at all | `/admin/health`, then `wrangler tail`. Usually an expired token (re-generate it, `wrangler secret put IG_ACCESS_TOKEN`) or the webhook was unsubscribed in the Meta app |
| People say "didn't get it" | Tell them to check Message requests. Confirm the row says `sent` in stats |
| Double DMs | Remove the keyword from Instagram's native automated responses |

## Guardrails

- Never DM anyone who did not comment or message first (Meta policy and brand trust).
- Never add scraping, unofficial APIs or a follow-gate without the owner's explicit decision.
- Deploys, DRY_RUN=false, and new keywords going live are owner-approved, like posts.
