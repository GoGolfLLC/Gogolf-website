// View-only shop credit for a signed-in player.
// Reads only "Portal Feed" columns A:H (one row per credit) and K:L
// (one row per player total). Never request any other tab or sheet.
// Sample rows are preview-only on *.pages.dev hosts.

import { escapeHtml } from "./auth.js";
import { googleToken } from "./lessons.js";

const CREDIT_SHEET_ID = "1jqmDh7ST7e9GjnEV86AWWs60SyNlLAkvICaH7jw0BuA";
const CACHE_SECONDS = 60 * 10;
const CREDITS_RANGE = "'Portal Feed'!A:H";
const TOTALS_RANGE = "'Portal Feed'!K:L";
const POLICY = "Shop credit is valid on pro-shop merchandise only, has no cash value, and expires 24 months after it's earned.";
const SAMPLE_LABEL = "Sample credit (preview only)";

export const READ_RANGES = [CREDITS_RANGE, TOTALS_RANGE];

export function isPreviewHostname(hostname) {
  return String(hostname || "").trim().toLowerCase().endsWith(".pages.dev");
}

export function sampleCredit() {
  return {
    sample: true,
    total: "$75.00",
    credits: [
      {
        event: SAMPLE_LABEL,
        earned: "6/15/2026",
        amount: "$50.00",
        remaining: "$50.00",
        expires: "6/15/2028",
        status: "Active"
      },
      {
        event: SAMPLE_LABEL,
        earned: "1/20/2025",
        amount: "$40.00",
        remaining: "$25.00",
        expires: "1/25/2027",
        status: "Active"
      },
      {
        event: SAMPLE_LABEL,
        earned: "11/15/2024",
        amount: "$30.00",
        remaining: "$15.00",
        expires: "11/15/2026",
        status: "Expired"
      }
    ]
  };
}

export async function creditSection(env, email, hostname) {
  const preview = isPreviewHostname(hostname);
  try {
    const data = await loadPlayerCredit(env, email);
    if (data && data.credits && data.credits.length) return creditMarkup(data);
    if (preview) return creditMarkup(sampleCredit());
    return "";
  } catch (err) {
    console.error("shop credit unavailable");
    if (preview) return creditMarkup(sampleCredit());
    return "";
  }
}

export function creditMarkup(data) {
  const credits = data && Array.isArray(data.credits) ? data.credits : [];
  if (!credits.length) return "";
  const total = money(data && data.total, "$0.00");
  const sampleNote = data && data.sample
    ? `<p class="account-credit-sample">${SAMPLE_LABEL}. These rows are not a real player balance.</p>`
    : "";
  return `<section class="account-card account-credit"><h2>Shop Credit</h2>${sampleNote}<p class="account-credit-balance">Total Active Balance: ${escapeHtml(total)}</p><p>${POLICY}</p>${creditTable(credits)}</section>`;
}

function creditTable(credits) {
  const body = credits.map((credit) => {
    const expired = isExpired(credit.status);
    const rowClass = expired ? ` class="is-expired"` : "";
    const status = expired ? "Expired — not spendable" : escapeHtml(credit.status || "Active");
    const remaining = expired
      ? `${escapeHtml(money(credit.remaining, credit.remaining))}<br><span class="account-credit-note">Unused amount that expired</span>`
      : escapeHtml(money(credit.remaining, credit.remaining));
    return `<tr${rowClass}><td>${escapeHtml(credit.event)}</td><td>${escapeHtml(credit.earned)}</td><td>${escapeHtml(money(credit.amount, credit.amount))}</td><td>${remaining}</td><td>${escapeHtml(credit.expires)}</td><td>${status}</td></tr>`;
  }).join("");
  return `<div class="account-credit-scroll"><table class="account-scores account-credit-table"><thead><tr><th scope="col">Event</th><th scope="col">Date Earned</th><th scope="col">Amount Earned</th><th scope="col">Remaining</th><th scope="col">Expires</th><th scope="col">Status</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

export function playerCredit(creditValues, totalValues, email) {
  const credits = matchCredits(creditValues, email);
  if (!credits.length) return { credits: [], total: "$0.00" };
  return { credits, total: matchTotal(totalValues, email) };
}

export function matchCredits(values, email) {
  const want = normalizeEmail(email);
  if (!want) return [];
  const rows = Array.isArray(values) ? values.slice(1) : [];
  const credits = [];
  for (const row of rows) {
    if (normalizeEmail(raw(row, 0)) !== want) continue;
    credits.push({
      event: raw(row, 2).trim(),
      earned: raw(row, 3).trim(),
      amount: raw(row, 4).trim(),
      remaining: raw(row, 5).trim(),
      expires: raw(row, 6).trim(),
      status: raw(row, 7).trim()
    });
  }
  credits.sort((a, b) => earnedStamp(b.earned) - earnedStamp(a.earned));
  return credits;
}

export function matchTotal(values, email) {
  const want = normalizeEmail(email);
  if (!want) return "$0.00";
  const rows = Array.isArray(values) ? values.slice(1) : [];
  for (const row of rows) {
    if (normalizeEmail(raw(row, 0)) !== want) continue;
    return money(raw(row, 1), "$0.00");
  }
  return "$0.00";
}

export function rangeAllowed(range) {
  return range === CREDITS_RANGE || range === TOTALS_RANGE;
}

async function loadPlayerCredit(env, email) {
  const normalized = normalizeEmail(email);
  if (!normalized || !env || !env.GOOGLE_SA_KEY || !env.AUTH_KV) return null;
  const cached = await readCache(env, normalized);
  if (cached) return cached;
  const token = await googleToken(env, false);
  if (!token) {
    console.error("shop credit unavailable");
    return null;
  }
  let data = await fetchPlayerCredit(token, normalized);
  if (data && data.unauthorized) {
    const fresh = await googleToken(env, true);
    if (!fresh) {
      console.error("shop credit unavailable");
      return null;
    }
    data = await fetchPlayerCredit(fresh, normalized);
  }
  if (!data || data.error || data.unauthorized) {
    console.error("shop credit unavailable", data && data.status ? data.status : "");
    return null;
  }
  await writeCache(env, normalized, { credits: data.credits, total: data.total });
  return { credits: data.credits, total: data.total };
}

async function fetchPlayerCredit(token, email) {
  const [credits, totals] = await Promise.all([
    readRange(token, CREDITS_RANGE),
    readRange(token, TOTALS_RANGE)
  ]);
  if (credits.unauthorized || totals.unauthorized) return { unauthorized: true };
  if (credits.error || totals.error) {
    return { error: true, status: credits.status || totals.status || "" };
  }
  return playerCredit(credits.values, totals.values, email);
}

async function readRange(token, range) {
  if (!rangeAllowed(range)) return { error: true, values: [] };
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(CREDIT_SHEET_ID)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`;
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8000)
    });
  } catch (err) {
    return { error: true, values: [] };
  }
  if (res.status === 401) return { unauthorized: true, values: [] };
  if (!res.ok) return { error: true, status: res.status, values: [] };
  try {
    const data = await res.json();
    return { values: data.values || [] };
  } catch (err) {
    return { error: true, values: [] };
  }
}

async function readCache(env, email) {
  try {
    const rawValue = await env.AUTH_KV.get(`credit:${email}`);
    if (!rawValue) return null;
    const data = JSON.parse(rawValue);
    if (!data || !Array.isArray(data.credits)) return null;
    return data;
  } catch (err) {
    return null;
  }
}

async function writeCache(env, email, data) {
  try {
    await env.AUTH_KV.put(`credit:${email}`, JSON.stringify(data), { expirationTtl: CACHE_SECONDS });
  } catch (err) { /* the page can still render */ }
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function isExpired(status) {
  return String(status || "").trim().toLowerCase() === "expired";
}

function money(value, fallback) {
  const text = String(value || "").trim();
  if (!text) return fallback;
  const num = Number(text.replace(/[$,\s]/g, ""));
  if (!Number.isFinite(num)) return text;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(num);
}

function earnedStamp(value) {
  const text = String(value || "").trim();
  const mdy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) return Date.UTC(Number(mdy[3]), Number(mdy[1]) - 1, Number(mdy[2]));
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function raw(row, index) {
  if (!Array.isArray(row) || row[index] === undefined || row[index] === null) return "";
  return String(row[index]);
}
