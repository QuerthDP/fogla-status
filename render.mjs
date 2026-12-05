const WARSAW = "Europe/Warsaw";

const HEADLINES = {
    working: "Fogla is working",
    down: "Fogla is down",
    unknown: "Fogla's status is unknown",
};

function escape(text) {
    return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function when(date, zone, withDay) {
    const read = (timeZone) => {
        const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone,
            hour: "2-digit",
            minute: "2-digit",
            day: "numeric",
            month: "long",
            timeZoneName: "shortOffset",
        }).formatToParts(date);
        const part = (type) => parts.find((p) => p.type === type).value;
        return {
            time: `${part("hour")}:${part("minute")}`,
            day: `${part("day")} ${part("month")}`,
            offset: part("timeZoneName").replace("GMT", "UTC").replace(/^UTC\+0$/, "UTC"),
        };
    };
    const local = read(zone);
    const utc = read("UTC");
    const show = (at, day) => (day ? `${at.time}, ${at.day}` : at.time);
    if (local.offset === "UTC") return `${show(utc, withDay)} UTC`;
    const day = withDay || utc.day !== local.day;
    return `${show(local, day)} ${local.offset} (${show(utc, day)} UTC)`;
}

function time(date, withDay) {
    return `<time datetime="${date.toISOString()}"${withDay ? " data-day" : ""}>${when(date, WARSAW, withDay)}</time>`;
}

export function render({ state, causes, back, checked }) {
    const details = [];
    for (const cause of causes) details.push(`<p>${escape(cause)}</p>`);
    if (state === "down") {
        details.push(
            back
                ? `<p>Expected back at ${time(back, false)}.</p>`
                : "<p>There's no expected time yet.</p>",
        );
    }
    if (state === "unknown") details.push("<p>The last check couldn't reach Cloudflare to find out.</p>");

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Fogla status</title>
    <meta name="description" content="Whether Fogla is working, and if not, why and until when.">
    <meta name="theme-color" content="#a9aeb4">
    <link rel="icon" href="/leaf.svg" type="image/svg+xml">
    <style>
        * {
            box-sizing: border-box;
            margin: 0;
        }

        body {
            min-height: 100svh;
            display: grid;
            place-items: center;
            padding: 6svh 1rem;
            background: linear-gradient(#a9aeb4, #8e939a);
            color: #f2f0eb;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
        }

        .fog {
            position: fixed;
            inset: 0;
            pointer-events: none;
        }

        .wisp {
            position: absolute;
            height: 3svh;
            border-radius: 50%;
            background: #f2f0eb;
            opacity: 0.4;
            filter: blur(1.2svh);
        }

        .wisp:nth-child(1) { top: 14%; left: -10%; width: 55%; }
        .wisp:nth-child(2) { top: 30%; right: -10%; width: 50%; }
        .wisp:nth-child(3) { top: 47%; left: -8%; width: 45%; }
        .wisp:nth-child(4) { top: 66%; right: -12%; width: 60%; }
        .wisp:nth-child(5) { top: 85%; left: -10%; width: 50%; }

        main {
            position: relative;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 2svh;
            width: min(100%, 32rem);
        }

        main > img {
            height: min(18svh, 160px);
        }

        h1 {
            font-size: clamp(2rem, 6svh, 3rem);
            font-weight: 600;
            letter-spacing: 0.04em;
            text-shadow: 0 2px 12px rgb(74 80 88 / 0.35);
        }

        .status {
            width: 100%;
            padding: 1.4rem 1.6rem;
            border-radius: 1rem;
            border-top: 0.5rem solid var(--state);
            background: rgb(242 240 235 / 0.94);
            color: #1d1d1b;
            box-shadow: 0 6px 24px rgb(74 80 88 / 0.3);
            line-height: 1.5;
        }

        .working { --state: #3c7633; }
        .down { --state: #b3261e; }
        .unknown { --state: #6b7078; }

        h2 {
            margin-bottom: 0.4rem;
            color: var(--state);
            font-size: 1.5rem;
        }

        .checked {
            margin-top: 0.8rem;
            color: #5a5f66;
            font-size: 0.9rem;
        }

        .stale {
            margin-top: 0.4rem;
            color: #b3261e;
            font-size: 0.9rem;
        }
    </style>
</head>
<body>
    <div class="fog" aria-hidden="true">
        <div class="wisp"></div>
        <div class="wisp"></div>
        <div class="wisp"></div>
        <div class="wisp"></div>
        <div class="wisp"></div>
    </div>
    <main>
        <img src="/leaf.svg" alt="">
        <h1>Fogla</h1>
        <section class="status ${state}">
            <h2>${HEADLINES[state]}</h2>
            ${details.join("\n            ")}
            <p class="checked">Last checked ${time(checked, true)}.</p>
            <p class="stale" hidden>This was more than an hour and a half ago, so it may be out of date.</p>
        </section>
    </main>
    <script>
        ${when.toString()}
        for (const t of document.querySelectorAll("time")) {
            t.textContent = when(new Date(t.dateTime), undefined, t.hasAttribute("data-day"));
        }
        const checked = new Date(document.querySelector(".checked time").dateTime);
        if (Date.now() - checked > 90 * 60 * 1000) document.querySelector(".stale").hidden = false;
    </script>
</body>
</html>
`;
}
