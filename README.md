# medical-dashboard
Billing and stock dashboard for medical shops, kirana and other businesses


## App updates and install
Installed apps update themselves: `pwa.js` checks the live page when the app opens, when you come back to it and every 15 minutes, and reloads with the new version (it waits while you are busy and offers an Update button). No uninstall or reinstall needed. A new home-screen icon still needs a reinstall.

iPhone users see an install banner with a step-by-step guide (Share, then Add to Home Screen). Android users get an Install button.

## Reading supplier bills from a photo
Switched by `SCAN_ON` in `index.html`. It needs `supabase/migrations/20261225_shopdesk_scans.sql`, the `read-bill` function, and a `GEMINI_API_KEY` secret in Supabase (never in this repo). Limits: 30 photos a month per account, 200 a day in total. Use a Gemini project with billing on, so Google does not use the bills to improve its products; then update the photo note in `index.html` and the Gemini line in `privacy.html`, which describe the free tier.

## Pro payments (Razorpay)
Off until set up (`PAY_ON` in `index.html`). It needs `supabase/migrations/20261226_shopdesk_pay.sql`, the `pay` function, and the secrets `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in Supabase (never in this repo). The Razorpay account is shared with CVBuddyPro and has one live key: if its secret is rotated, choose "In 24 hours" and update both apps.

## Notifications, popups and updates
- Write messages in the app: Account → Messages to users (only accounts in `shopdesk_admins`). No code change needed.
- Phone alerts: `supabase/functions/notify` (deploy with verify_jwt off; it checks the login itself). It makes its own push keys on first use.
- 9 AM job: `shopdesk-morning-alerts` in pg_cron. It sends only when a shop's counts changed.
- `pwa.js` looks for a new version every 3 minutes and when the app is opened. It updates by itself, or shows a Refresh bar while someone is busy.
