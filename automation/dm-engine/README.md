# DM Engine: our own ManyChat

"Comment ROOTS and we'll DM you" without paying for ManyChat. Runs on Cloudflare Workers + D1 (free tier is plenty), using Meta's official Instagram API. No scraping and no unofficial APIs, so the account is never at risk.

```
Comment "ROOTS" ──► Meta webhook ──► Worker: verify signature → dedupe → match keyword
                                        ├─► Private Reply DM (the flow's copy + WhatsApp link tagged with the keyword)
                                        └─► Public reply "Check your DMs @user 💌" (rotated, 1 per user per post)
DM "START" / "YES" ─► same engine, answers inside the 24h window (follow-ups use the contact's last flow)
Cron every 5 min ──► drain queue · retry transient errors · refresh the 60-day token weekly
```

## Unit economics

| | ManyChat Pro | DM Engine |
|---|---|---|
| Monthly cost | ~$15 at 500 contacts, rising with contacts | $0 (Workers free: 100k req/day; D1 free: 5 GB) |
| Contacts cap | Price tier | None |
| Lead data | Inside ManyChat | Our D1 table, exportable |
| Attribution | ManyChat tags | Every WhatsApp link carries the keyword: `(ROOTS)` shows in the first WhatsApp message |
| Setup | 20 min | ~2 h one-time (Meta app), then 2 min per new keyword |

## Setup (one time, about 2 hours)

1. **Instagram**: @dubaibachata must be a Business or Creator account. Settings → Privacy → Messages → Connected tools → turn **Allow access to messages** on.
2. **Meta app**: developers.facebook.com → Create app → type *Business* → add the **Instagram** product → *API setup with Instagram login*. Add @dubaibachata, generate a token. Permissions: `instagram_business_basic`, `instagram_business_manage_messages`, `instagram_business_manage_comments`.
3. **Cloudflare**:
   ```bash
   cd automation/dm-engine && npm install
   npx wrangler login
   npx wrangler d1 create dm-engine        # paste database_id into wrangler.toml
   npm run db:init
   npx wrangler secret put META_APP_SECRET  # App settings → Basic → App secret
   npx wrangler secret put VERIFY_TOKEN     # any random string
   npx wrangler secret put IG_ACCESS_TOKEN  # long-lived token from step 2
   npx wrangler secret put ADMIN_TOKEN      # any random string
   # set IG_USER_ID in wrangler.toml (shown next to the account in step 2)
   npm run deploy
   ```
4. **Webhook**: in the Meta app, callback URL `https://dm-engine.<you>.workers.dev/webhook`, verify token = VERIFY_TOKEN. Subscribe to **comments** and **messages**.
5. **Go Live**: App settings → Privacy policy URL `…/privacy`, Data deletion callback `…/data-deletion`. Switch the app to **Live**. Our own account has a role on the app, so Standard Access is enough and **no App Review is needed**.
6. **Test with DRY_RUN=true**, then flip to `"false"` and redeploy (checklist below).
7. **Turn off** the old Instagram keyword auto-replies for the same keywords, or people get two DMs.

## Go-live checklist

- [ ] `npm test` passes (copy rules: no unapproved prices, no `[placeholders]`, no paused lines)
- [ ] Comment `ROOTS` from a second account → DRY_RUN log shows the right copy
- [ ] DRY_RUN=false → DM arrives (check **Message requests** on the test account), public reply appears
- [ ] Comment again → no second public reply; DM `START` → START copy; DM `bachata` then `new` → follow-up
- [ ] `/admin/health` shows `dry_run: false`; after one cron run, `token_refreshed_at` is set

## Adding a keyword (2 minutes)

Add an entry to `src/flows.js`, run `npm test`, then `npm run deploy`. The `dm-autopilot` skill does this end to end.

## Ops

- Stats: `curl -H "Authorization: Bearer $ADMIN_TOKEN" https://…/admin/stats?days=7` (DMs sent per keyword, failures)
- Logs: `npx wrangler tail`
- Kill switch: set `DRY_RUN = "true"` and deploy (about 10 seconds).

See [FRAGILITY.md](FRAGILITY.md) for what can break and how each risk is handled.
