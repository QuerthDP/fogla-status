import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { render } from "./render.mjs";

const LIMITS = [
    { total: "rowsRead", max: 5_000_000, cause: "Fogla's database has used up its daily read limit." },
    { total: "rowsWritten", max: 100_000, cause: "Fogla's database has used up its daily write limit." },
    { total: "requests", max: 100_000, cause: "Fogla has used up its daily request limit." },
];
const FAILING_SHARE = 0.25;
const FAILING_MIN = 20;
const TIMEOUT = 15_000;

function env(name) {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
}

const QUERY = `query ($account: String!, $day: Date!, $dayStart: Time!, $hourAgo: Time!, $worker: String!) {
    viewer {
        accounts(filter: { accountTag: $account }) {
            d1: d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date: $day }) {
                sum { rowsRead rowsWritten }
            }
            today: workersInvocationsAdaptive(limit: 10000, filter: { datetime_geq: $dayStart }) {
                sum { requests }
            }
            hour: workersInvocationsAdaptive(limit: 10000, filter: { datetime_geq: $hourAgo, scriptName: $worker }) {
                sum { requests errors }
            }
        }
    }
}`;

function total(groups, key) {
    return groups.reduce((sum, group) => sum + group.sum[key], 0);
}

async function usage(now) {
    const day = now.toISOString().slice(0, 10);
    const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
        method: "POST",
        headers: { Authorization: `Bearer ${env("CLOUDFLARE_API_TOKEN")}`, "Content-Type": "application/json" },
        body: JSON.stringify({
            query: QUERY,
            variables: {
                account: env("CLOUDFLARE_ACCOUNT_ID"),
                day,
                dayStart: `${day}T00:00:00Z`,
                hourAgo: new Date(now - 60 * 60 * 1000).toISOString(),
                worker: env("FOGLA_WORKER"),
            },
        }),
        signal: AbortSignal.timeout(TIMEOUT),
    });
    const body = await response.json();
    const account = body.data?.viewer?.accounts?.[0];
    if (!response.ok || body.errors || !account) throw new Error("the analytics query failed");
    return {
        rowsRead: total(account.d1, "rowsRead"),
        rowsWritten: total(account.d1, "rowsWritten"),
        requests: total(account.today, "requests"),
        hourRequests: total(account.hour, "requests"),
        hourErrors: total(account.hour, "errors"),
    };
}

async function answers() {
    try {
        const response = await fetch(env("FOGLA_URL"), { signal: AbortSignal.timeout(TIMEOUT) });
        return response.status < 500 && response.status !== 429;
    } catch {
        return false;
    }
}

function nextMidnightUtc(now) {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

async function check(now) {
    let totals;
    try {
        totals = await usage(now);
    } catch (error) {
        console.log(`analytics: ${error.message}`);
        return { state: "unknown", causes: [], back: null };
    }
    const reached = LIMITS.filter((limit) => totals[limit.total] >= limit.max);
    if (reached.length > 0) {
        return { state: "down", causes: reached.map((limit) => limit.cause), back: nextMidnightUtc(now) };
    }
    if (!(await answers())) return { state: "down", causes: ["Fogla isn't responding."], back: null };
    const failing =
        totals.hourRequests >= FAILING_MIN && totals.hourErrors / totals.hourRequests >= FAILING_SHARE;
    if (failing) return { state: "down", causes: ["Many of Fogla's requests are failing."], back: null };
    return { state: "working", causes: [], back: null };
}

const checked = new Date();
const status = await check(checked);
console.log(`state: ${status.state}${status.causes.length ? ` (${status.causes.join(" ")})` : ""}`);

await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", render({ ...status, checked }));
await copyFile("site/leaf.svg", "dist/leaf.svg");
