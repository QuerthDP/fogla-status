# Fogla status page

## Why

When Fogla stops working, people using it can't tell whether the problem is on their phone or on Fogla's side,
why it happened, or when it will work again. Fogla runs on Cloudflare's Workers Free plan, and its most common
outage is a daily limit being used up: everything that needs that limit fails until the limits reset at 00:00
UTC, and nothing tells anyone so.

The status page answers three questions: is Fogla working, if not why not, and when it is expected back. It must
stay up when Fogla is down, including when Fogla is down because the Cloudflare account hit a limit.

## Goals

- A page at `https://status.fogla.app` that says whether Fogla is working.
- When it isn't: the cause in plain words, and when it's expected back.
- When the page was last checked, so an old "working" is never taken for a current one.
- Updated automatically, once an hour, with no one watching.
- Served as plain static files, so it keeps working when the Cloudflare account's Workers Free plan limits
  are used up.
- `https://fogla.app/status` leads to it.

## Non-goals

- A history of past incidents, uptime percentages or graphs.
- Warnings before a limit is reached ("80% of today's reads used").
- Notifications by email, push or chat.
- Checking a future Fogla server outside Cloudflare. When one runs, the check gains it.
- Manual incident notes written by a person.

## Anti-goals

- Saying "working" when the check couldn't tell. A failed check shows as unknown, never as working.
- Anything in this public repository that isn't public already: no tokens, account IDs or addresses of Fogla's
  Workers, and no usage figures. Everything private comes from repository secrets at run time.

## Constraints

- **Workers Free plan, per Cloudflare account, resetting at 00:00 UTC:** 100,000 Worker requests a day,
  5,000,000 D1 rows read a day, 100,000 D1 rows written a day. Past any of them, the requests that need it fail
  until the reset. Fogla and this page share one account, so these totals are account-wide.
- **Static files survive the limits; Worker code doesn't.** Cloudflare's docs say requests to static assets
  are "free and unlimited", and that with `run_worker_first` a Worker past the free limit returns 429 instead
  of the files. So this page has no Worker code at all.
- **Fogla's own page keeps loading during a D1 outage.** The page and the API calls that need no sign-in don't
  touch the database, so they still answer while every database read fails. A check that only loads Fogla's page
  says "working" during the most common outage. The analytics API is what tells the cause.
- **GitHub Actions:** public repositories get standard runners free. Scheduled workflows run only from the default
  branch. In a public repository, GitHub disables scheduled workflows after 60 days with no activity
  in the repository.

## Approaches considered

1. **Updated by hand** (a command that deploys a new status). Simplest, but only as current as whoever notices.
   Rejected: the page should be automatic.
2. **Hourly check in Fogla's own repository.** Its Actions minutes are limited and needed for Fogla's builds,
   and an hourly check would use about 720 a month. Rejected.
3. **Hourly check on a machine that isn't always on.** Free, but it misses incidents while the machine is off.
   Rejected.
4. **Hourly check in this public repository**, deploying its own static Worker. Free minutes, its own default
   branch, and its deploys can't overwrite the main site's files or the other way round. **Chosen.**

For the address, `fogla.app/status` (a route to this Worker on the main domain) was weighed against
`status.fogla.app`. The subdomain is what most services use (`status.cloudflare.com`, `status.openai.com`,
`status.slack.com`), it's a plain custom domain with no reliance on how Cloudflare orders routes and custom
domains, and it keeps the page apart from the site it reports on. **Chosen: `status.fogla.app`**,
with `fogla.app/status` redirecting to it.

## Design

### Repository

`QuerthDP/fogla-status`, public, default branch `main`. It holds the check, the page template and the workflow,
and nothing from Fogla's own code.

### The check, once an hour

A script run by the workflow decides one of these states:

| State | When | Expected back |
|---|---|---|
| Working | Fogla answers and every limit is below its daily maximum | none |
| Down: daily database read limit reached | D1 rows read today ≥ 5,000,000 | next 00:00 UTC |
| Down: daily database write limit reached | D1 rows written today ≥ 100,000 | next 00:00 UTC |
| Down: daily request limit reached | Worker requests today ≥ 100,000 | next 00:00 UTC |
| Down: failing requests | over the last hour at least 25% of Fogla's requests ended in errors, out of at least 20 | unknown |
| Down: not responding | Fogla doesn't answer, or answers with a 5xx or a Cloudflare error page | unknown |
| Unknown | the check itself failed (the analytics API errored or timed out) | unknown |

- "Today" is the UTC day so far, the same window Cloudflare's limits use. The totals are summed over every
  database and Worker in the account, because the limits are account-wide.
- The numbers come from Cloudflare's GraphQL Analytics API: `d1AnalyticsAdaptiveGroups` (`rowsRead`,
  `rowsWritten`) filtered by today's date, and `workersInvocationsAdaptive` (`requests`) since 00:00 UTC.
- The probe is one GET to Fogla's root page, which needs no sign-in and touches no database. Fogla has
  no sign-in-free endpoint that reads the database, and this work adds none.
- Database failures other than the limits (a Cloudflare D1 incident, a bad migration) show up in the Worker's
  error count, not in the probe. The "failing requests" row catches those from `workersInvocationsAdaptive`
  (`errors`, `requests`) over the last hour, for the Worker named in a repository secret. (Builder's call:
  the 25% and 20 thresholds can be tuned.)
- The limit rows trigger at or above the limit, with no margin: the error row covers anything that fails earlier.
  (Builder's call.)
- The totals reset with the UTC date, so a limit-caused "down" always points at the coming 00:00 UTC, never
  a time in the past. The first check after the reset sees the new day's small totals and reports working.
- Static asset requests aren't counted as Worker requests, so this page adds nothing to the request total.
- When more than one limit is reached, the page lists each. Order of precedence when several rows match:
  the limits, then not responding, then failing requests.
- The check's logs print the state and the cause, never the numbers it read or the addresses it checked.

### The page

One static `index.html`, regenerated by every run, in the same look as `fogla.app`: the fog gradient, the leaf
and the name, then:

- the state, large: "Fogla is working" or "Fogla is down";
- when down, the cause in a sentence, and "Expected back at 01:00 (Warsaw time)", the reset written
  in Europe/Warsaw time with its UTC time beside it;
- "Last checked 23:07, 5 December (Warsaw time)".

A few lines of inline script add two things for visitors with JavaScript, and the page is complete without
them: the times rewritten in the visitor's own time zone, and a line saying the page may be out of date when
the last check is more than two hours old. English only, like `fogla.app`. The page shows no usage figures.

### Deploy

- A Cloudflare Worker named `fogla-status` with static assets only, no script, on the custom domain
  `status.fogla.app`.
- The workflow deploys on every run, so "last checked" moves forward every hour, even when nothing else changed.
  When the check or the deploy fails, the run fails, so it shows as failed in Actions and GitHub emails
  the owner about the failed scheduled run. The page keeps its last version, and its out-of-date line covers the gap.
- `.github/workflows/status.yml` runs on a cron at a few minutes past each hour, on `workflow_dispatch`,
  and on pushes to `main`. It runs on `ubuntu-latest`. Runs share one concurrency group that doesn't cancel the running
  one; a queued run may replace an older queued one, which is fine for an hourly check.
- Repository secrets: `CLOUDFLARE_API_TOKEN` (Workers Scripts Edit and Account Analytics Read for the account,
  and fogla.app's zone for the custom domain), `CLOUDFLARE_ACCOUNT_ID`, `FOGLA_URL` (the address to probe)
  and `FOGLA_WORKER` (the Worker whose errors count). GitHub masks secrets in logs. The workflow never runs
  on pull requests from forks, so the secrets aren't exposed to them.

### Setup

- The owner creates the Cloudflare API token and adds the four secrets, in the repository's Settings
  or with `gh secret set`.
- `wrangler deploy` creates the `status.fogla.app` custom domain and its DNS record on the first deploy.
- The README says what the repository is and how the page decides its state, without account details.

### Changes outside this repository

Made after the page is live:

- Cloudflare Redirect Rules, made by the owner in the dashboard: `fogla.app/status`
  to `https://status.fogla.app`, and any `www.` host to the same host without it.
- The main site at `fogla.app` drops its Worker script, now that the `www` redirect is a rule, so it is plain
  static files too and keeps loading past the request limit.

## Left to the builder

- The language of the check script.
- Keeping the scheduled workflow alive past GitHub's 60-day rule in a quiet repository. One way: commit
  the latest state (working, down and its cause, no figures) as `status.json` when it changes, plus a small commit
  on the first of each month.
- Timeouts and retries for the probe and the API, within the rule that a failed check shows as unknown.
- The exact sentences on the page.
