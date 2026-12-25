# medical-dashboard
Billing and stock dashboard for medical shops, kirana and other businesses


## App updates and install
Installed apps update themselves: `pwa.js` checks the live page when the app opens, when you come back to it and every 15 minutes, and reloads with the new version (it waits while you are busy and offers an Update button). No uninstall or reinstall needed. A new home-screen icon still needs a reinstall.

iPhone users see an install banner with a step-by-step guide (Share, then Add to Home Screen). Android users get an Install button.

## Reading supplier bills from a photo
Switched by `SCAN_ON` in `index.html`. It needs `supabase/migrations/20261225_shopdesk_scans.sql`, the `read-bill` function, and a `GEMINI_API_KEY` secret in Supabase (never in this repo). Limits: 30 photos a month per account, 200 a day in total. Use a Gemini project with billing on, so Google does not use the bills to improve its products; then update the photo note in `index.html` and the Gemini line in `privacy.html`, which describe the free tier.
