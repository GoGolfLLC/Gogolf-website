import { creditMarkup, creditSection, isPreviewHostname, matchCredits, matchTotal, playerCredit, rangeAllowed, sampleCredit } from "../functions/_lib/credit.js";
import { onRequestGet } from "../functions/account/index.js";

const CREDIT_SHEET_ID = "1jqmDh7ST7e9GjnEV86AWWs60SyNlLAkvICaH7jw0BuA";
const POLICY = "Shop credit is valid on pro-shop merchandise only, has no cash value, and expires 24 months after it's earned.";
let failed = 0;

function check(name, ok) {
  if (!ok) {
    failed += 1;
    console.error("FAIL", name);
  }
}

const creditRows = [
  ["Player Email", "Player Name", "Event Detail", "Date Earned", "Amount Earned", "Remaining Balance", "Expiration Date", "Status"],
  [" Other@Example.com ", "Other Player", "Secret other event", "12/1/2026", "$99.00", "$99.00", "12/1/2028", "Active"],
  [" Alex@Example.com ", "Alex Sample", "League prize", "1/5/2026", "$50.00", "$40.00", "1/5/2028", "Active"],
  ["alex@example.com", "Alex Sample", "Older prize", "11/2/2025", "$30.00", "$10.00", "11/2/2027", "Active"],
  ["  ALEX@EXAMPLE.COM", "Alex Sample", "Expired prize", "10/1/2024", "$25.00", "$15.00", "10/1/2026", "Expired"]
];

const totalRows = [
  ["Player Email", "Total Active Balance"],
  ["other@example.com", "$99.00"],
  ["  Alex@Example.com ", "$50.00"]
];

const matched = matchCredits(creditRows, "alex@example.com");
check("matches email regardless of case and whitespace", matched.length === 3 && matched.every((row) => row.event !== "Secret other event"));
check("sorts newest earned first", matched.map((row) => row.event).join(",") === "League prize,Older prize,Expired prize");
check("keeps expired remaining as the unused amount", matched[2].remaining === "$15.00" && matched[2].status === "Expired");
check("nobody else matches", matchCredits(creditRows, "nope@example.com").length === 0);
check("reads total active balance from K-L", matchTotal(totalRows, "alex@example.com") === "$50.00");
check("missing total row is $0.00", matchTotal(totalRows, "nope@example.com") === "$0.00");
check("player payload uses matched credits and K-L total", playerCredit(creditRows, totalRows, " Alex@Example.com ").total === "$50.00" && playerCredit(creditRows, totalRows, "alex@example.com").credits.length === 3);
check("no rows hides the player payload", playerCredit([creditRows[0]], [totalRows[0]], "alex@example.com").credits.length === 0);

const html = creditMarkup(playerCredit(creditRows, totalRows, "alex@example.com"));
check("shows the required policy wording", html.includes(POLICY));
check("shows total active balance from K-L, not expired remaining", html.includes("Total Active Balance: $50.00") && !html.includes("$99.00") && !html.includes("Secret other event") && !html.includes("Other Player"));
check("lists the requested columns", html.includes(">Event</th>") && html.includes(">Date Earned</th>") && html.includes(">Amount Earned</th>") && html.includes(">Remaining</th>") && html.includes(">Expires</th>") && html.includes(">Status</th>"));
check("marks expired credit as not spendable", html.includes("Expired — not spendable") && html.includes("Unused amount that expired") && html.includes("$15.00"));
check("newest credit appears first in the table", html.indexOf("League prize") < html.indexOf("Older prize") && html.indexOf("Older prize") < html.indexOf("Expired prize"));
check("escapes credit html", creditMarkup({ total: "$1.00", credits: [{ event: "A <b> & C", earned: "1/1/2026", amount: "$1.00", remaining: "$1.00", expires: "1/1/2028", status: "Active" }] }).includes("A &lt;b&gt; &amp; C"));
check("no credits hides the section", creditMarkup({ credits: [], total: "$0.00" }) === "" && creditMarkup({}) === "");
check("credit sheet can only read Portal Feed A:H and K:L", rangeAllowed("'Portal Feed'!A:H") && rangeAllowed("'Portal Feed'!K:L") && !rangeAllowed("'Portal Feed'!A:L") && !rangeAllowed("'Other Tab'!A:H") && !rangeAllowed("A:H"));
check("preview hosts are pages.dev only", isPreviewHostname("abc.gogolf-website.pages.dev") && isPreviewHostname("CURSOR.gogolf-website.pages.dev") && !isPreviewHostname("www.gogolfsj.com") && !isPreviewHostname("gogolfsj.com") && !isPreviewHostname("pages.dev"));

const sample = sampleCredit();
const sampleHtml = creditMarkup(sample);
check("sample data has active, soon-to-expire, and expired rows", sample.credits.length === 3 && sample.credits.filter((row) => row.status === "Active").length === 2 && sample.credits.some((row) => row.status === "Expired") && sample.total === "$75.00");
check("sample markup is labeled preview only", sampleHtml.includes("Sample credit (preview only)") && sampleHtml.includes("Total Active Balance: $75.00") && sampleHtml.includes(POLICY) && sampleHtml.includes("Expired — not spendable"));

function memoryKv() {
  const store = new Map();
  return {
    store,
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async put(key, value) { store.set(key, String(value)); },
    async delete(key) { store.delete(key); }
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

function requestedRanges(urls) {
  return urls.map((href) => {
    const match = href.match(/\/values\/([^?]+)/);
    return match ? decodeURIComponent(match[1]) : href;
  }).filter((range) => range.includes("Portal Feed") || range.includes("!"));
}

const pair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"]
);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
let body = "";
for (let i = 0; i < pkcs8.length; i++) body += String.fromCharCode(pkcs8[i]);
const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(body).match(/.{1,64}/g).join("\n")}\n-----END PRIVATE KEY-----\n`;
const originalFetch = globalThis.fetch;
const envKey = JSON.stringify({ client_email: "sample@example.iam.gserviceaccount.com", private_key: pem });

async function loadCredit(handlers, email = "alex@example.com", hostname = "www.gogolfsj.com") {
  const urls = [];
  const kv = memoryKv();
  globalThis.fetch = async (url) => {
    const href = String(url);
    urls.push(href);
    if (href === "https://oauth2.googleapis.com/token") return jsonResponse({ access_token: "token" });
    const range = requestedRanges([href])[0];
    if (range && Object.prototype.hasOwnProperty.call(handlers, range)) return handlers[range]();
    return jsonResponse({ error: "unexpected range" }, 500);
  };
  try {
    const htmlOut = await creditSection({ GOOGLE_SA_KEY: envKey, AUTH_KV: kv }, email, hostname);
    return { html: htmlOut, ranges: requestedRanges(urls), kv };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const okLoad = await loadCredit({
  "'Portal Feed'!A:H": () => jsonResponse({ values: creditRows }),
  "'Portal Feed'!K:L": () => jsonResponse({ values: totalRows })
});
check("sheet read shows only the signed-in player's credits", okLoad.html.includes("League prize") && okLoad.html.includes("Total Active Balance: $50.00") && !okLoad.html.includes("Secret other event") && !okLoad.html.includes("$99.00"));
check("sheet read requests only the two Portal Feed ranges", okLoad.ranges.includes("'Portal Feed'!A:H") && okLoad.ranges.includes("'Portal Feed'!K:L") && okLoad.ranges.every((range) => range === "'Portal Feed'!A:H" || range === "'Portal Feed'!K:L"));
check("sheet read caches the player payload", Boolean(await okLoad.kv.get("credit:alex@example.com")));

const emptyLoad = await loadCredit({
  "'Portal Feed'!A:H": () => jsonResponse({ values: [creditRows[0], creditRows[1]] }),
  "'Portal Feed'!K:L": () => jsonResponse({ values: [totalRows[0], totalRows[1]] })
});
check("no matching rows hide the section on production", emptyLoad.html === "");

const previewEmpty = await loadCredit({
  "'Portal Feed'!A:H": () => jsonResponse({ values: [creditRows[0]] }),
  "'Portal Feed'!K:L": () => jsonResponse({ values: [totalRows[0]] })
}, "alex@example.com", "preview.gogolf-website.pages.dev");
check("empty sheet shows sample credits on preview hosts", previewEmpty.html.includes("Sample credit (preview only)") && previewEmpty.html.includes("Total Active Balance: $75.00"));

const fail403 = await loadCredit({
  "'Portal Feed'!A:H": () => jsonResponse({ error: "forbidden" }, 403),
  "'Portal Feed'!K:L": () => jsonResponse({ error: "forbidden" }, 403)
});
check("403 hides the section on production", fail403.html === "");

const fail404 = await loadCredit({
  "'Portal Feed'!A:H": () => jsonResponse({ error: "missing" }, 404),
  "'Portal Feed'!K:L": () => jsonResponse({ error: "missing" }, 404)
});
check("404 hides the section on production", fail404.html === "");

const previewFail = await loadCredit({
  "'Portal Feed'!A:H": () => jsonResponse({ error: "forbidden" }, 403),
  "'Portal Feed'!K:L": () => jsonResponse({ error: "forbidden" }, 403)
}, "alex@example.com", "preview.gogolf-website.pages.dev");
check("preview can still show samples if the sheet read fails", previewFail.html.includes("Sample credit (preview only)"));

async function getAccount(href) {
  const request = new Request(href);
  const response = await onRequestGet({ request, env: {} });
  return { status: response.status, html: await response.text() };
}

const previewDemo = await getAccount("https://preview.gogolf-website.pages.dev/account/?demo=shop-credit");
check("preview demo view shows sample shop credit without login", previewDemo.status === 200 && previewDemo.html.includes("Shop Credit") && previewDemo.html.includes("Sample credit (preview only)") && previewDemo.html.includes(POLICY) && !previewDemo.html.includes("Email me a code"));

const productionDemo = await getAccount("https://www.gogolfsj.com/account/?demo=shop-credit");
check("production demo parameter does nothing", productionDemo.status === 200 && !productionDemo.html.includes("Shop Credit") && !productionDemo.html.includes("Sample credit (preview only)"));

const apexDemo = await getAccount("https://gogolfsj.com/account/?demo=shop-credit");
check("apex production demo parameter does nothing", !apexDemo.html.includes("Sample credit (preview only)"));

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("ok");
