# Fogla status

The page at [`status.fogla.app`](https://status.fogla.app): whether Fogla is working, and if not, why and when it's
expected back.

- **Check:** `check.mjs` reads today's totals from Cloudflare's analytics and compares them with the Workers Free
  plan's daily limits (5,000,000 D1 rows read, 100,000 rows written, 100,000 requests, all reset at 00:00 UTC).
  It also loads Fogla's page and looks at the share of Fogla's requests that failed in the last hour. If the check
  can't reach Cloudflare, the page says the status is unknown.
- **Page:** `render.mjs` writes it as one static HTML file into `dist/`, with `site/leaf.svg`. A Worker with static
  files only serves it, so it stays up when the account's daily limits are used up.
- **Schedule:** `.github/workflows/status.yml` runs the check and deploys the page every half hour (at 17 and 47
  minutes past the hour), on every push to `main`, and by hand.
