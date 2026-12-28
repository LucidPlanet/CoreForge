# Discord Match Result Relay Setup

This setup keeps your real Discord webhook URL hidden on both **AI Studio** (for testing) and **GitHub Pages** (for your live site).

## 1. Test Locally in AI Studio
1. Open AI Studio **Settings → Secrets**.
2. Add a secret named `DISCORD_WEBHOOK_URL` with your Discord channel webhook URL.
3. Host an online room, finish a match, and click **Send to Discord** (or turn on **Preferences → Gameplay → Auto-Send Match Results to Discord**).
   - The app posts to `/api/discord/match-result`, which reads `DISCORD_WEBHOOK_URL` on the server side so it is never exposed to the browser.

## 2. Deploy the Cloudflare Worker for GitHub Pages
1. Sign in to [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Create Worker**.
2. Paste the contents of `discord-match-result-worker.js` into the Worker editor and click **Deploy**.
3. Open the Worker's **Settings → Variables and Secrets**:
   - Add a **Secret** named `DISCORD_WEBHOOK_URL` with your Discord webhook URL.
   - Add a **Variable** (plain text) named `ALLOWED_ORIGINS` with your live site origin(s), comma-separated (for example: `https://playcore.here,https://yourname.github.io`).
4. Copy your deployed Worker URL (for example: `https://core-forge-discord.yourname.workers.dev`).

## 3. Connect GitHub Pages to the Worker
1. In your GitHub repository, open **Settings → Secrets and variables → Actions → Variables** (not Secrets—this Worker URL is safe to be public).
2. Create a variable named `VITE_DISCORD_PROXY_URL` and paste your Worker URL.
3. Re-run or push to trigger the GitHub Pages deploy workflow (`.github/workflows/static.yml`).

> Tip: For extra spam protection if your channel ever gets fake submissions, you can add a Cloudflare Rate Limiting rule or Turnstile challenge in front of the Worker.
