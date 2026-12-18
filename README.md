# Alcovia zero-touch onboarding engine

One Bun + Hono service, one Postgres database, one React app. Every stage, reminder, message and delivery attempt is a row in Postgres, so a restart loses nothing and the admin shows exactly what the worker sees.

## Run it (macOS)

```bash
brew install postgresql@17 && brew services start postgresql@17
createdb alcovia
bun run setup     # installs, migrates, seeds
bun run dev       # API on :3001, web on :5173
```

Open http://localhost:5173. The landing page has the 3-minute demo checklist. Tests: `bun run test`.

## Assumptions

- Quiet hours are half-open `[08:00, 20:00)` Asia/Kolkata and apply to every message, including the first link and CRO notices. They are re-checked at send time.
- Reminders count from the actual send time, not the planned time.
- Escalation: 3 reminders → a CRO call task → 1 parent nudge a day ×3 → stop. All of it is configurable in Settings.
- "Installed" can't be observed for a sideloaded APK, so the app's first authenticated call (first login) is the signal.
- WhatsApp, SMS and email providers are mocked. The Outbox shows exactly what would have been sent.
- Admin auth is mocked for the local demo. With `NODE_ENV=production` the server refuses to start without `RAZORPAY_WEBHOOK_SECRET` and `ADMIN_TOKEN`, the admin API needs that bearer token, and the demo controls (time travel, simulated payments, reset) are switched off.
- The business clock can be fast-forwarded from the admin demo bar. All business time goes through `app_now()`.
