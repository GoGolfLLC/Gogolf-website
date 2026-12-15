// Login uses a one-time email code and an httpOnly session cookie.
// Required for login: AUTH_SECRET, RESEND_API_KEY, and KV binding AUTH_KV.
// Optional: EMAIL_FROM (defaults to Resend's own sender).
// Bookings: ACUITY_USER_ID, ACUITY_API_KEY. Missing Acuity still allows login.

const SESSION_COOKIE = "gg_session";
const OTP_COOKIE = "gg_otp";
const SESSION_SECONDS = 60 * 60 * 24 * 90;
const CODE_SECONDS = 60 * 10;
const MAX_ATTEMPTS = 5;
const EMAIL_LIMIT = 5;
const IP_LIMIT = 20;
const LIMIT_SECONDS = 60 * 60;

export function loginConfigured(env) {
  return Boolean(env && env.AUTH_SECRET && env.RESEND_API_KEY && env.AUTH_KV);
}

export function acuityConfigured(env) {
  return Boolean(env && env.ACUITY_USER_ID && env.ACUITY_API_KEY);
}

export function cleanEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "";
  return email;
}

export function cleanName(value) {
  return String(value || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80);
}

export function splitName(name) {
  const parts = cleanName(name).split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

function bytesToB64url(bytes) {
  let raw = "";
  const list = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < list.length; i++) raw += String.fromCharCode(list[i]);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlToString(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return atob(padded);
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return bytesToB64url(sig);
}

function safeEqual(a, b) {
  const left = String(a);
  const right = String(b);
  const length = Math.max(left.length, right.length);
  let diff = left.length === right.length ? 0 : 1;
  for (let i = 0; i < length; i++) {
    diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function readSession(request, env) {
  if (!env || !env.AUTH_SECRET) return null;
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = await hmac(env.AUTH_SECRET, body);
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(b64urlToString(body), (c) => c.charCodeAt(0))));
    if (!payload || payload.exp < Date.now() || !cleanEmail(payload.email)) return null;
    return { email: cleanEmail(payload.email), name: cleanName(payload.name) };
  } catch (err) {
    return null;
  }
}

export async function sessionCookie(env, email, name) {
  const payload = { email, name: cleanName(name), exp: Date.now() + SESSION_SECONDS * 1000 };
  const body = bytesToB64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmac(env.AUTH_SECRET, body);
  return cookie(SESSION_COOKIE, `${body}.${sig}`, SESSION_SECONDS);
}

export function clearSessionCookie() {
  return cookie(SESSION_COOKIE, "", 0);
}

export async function otpCookie(env, email) {
  const payload = { email, exp: Date.now() + CODE_SECONDS * 1000 };
  const body = bytesToB64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmac(env.AUTH_SECRET, body);
  return cookie(OTP_COOKIE, `${body}.${sig}`, CODE_SECONDS);
}

export async function readOtpEmail(request, env) {
  if (!env || !env.AUTH_SECRET) return "";
  const token = readCookie(request, OTP_COOKIE);
  if (!token || !token.includes(".")) return "";
  const [body, sig] = token.split(".");
  const expected = await hmac(env.AUTH_SECRET, body);
  if (!safeEqual(sig, expected)) return "";
  try {
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(b64urlToString(body), (c) => c.charCodeAt(0))));
    if (!payload || payload.exp < Date.now()) return "";
    return cleanEmail(payload.email);
  } catch (err) {
    return "";
  }
}

export function clearOtpCookie() {
  return cookie(OTP_COOKIE, "", 0);
}

function cookie(name, value, maxAge) {
  const parts = [`${name}=${value}`, "HttpOnly", "Secure", "SameSite=Lax", "Path=/", `Max-Age=${maxAge}`];
  return parts.join("; ");
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  const parts = header.split(";");
  for (const part of parts) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch (err) {
    return false;
  }
}

export function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

export function json(data, status, extraCookies) {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  for (const item of extraCookies || []) headers.append("Set-Cookie", item);
  return new Response(JSON.stringify(data), { status, headers });
}

export function newCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const num = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  return String(num % 1000000).padStart(6, "0");
}

export async function hashCode(secret, email, code) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${email}:${code}:${secret}`));
  return bytesToB64url(digest);
}

export async function allowSend(kv, email, ip) {
  const emailOk = await bump(kv, `rl:email:${email}`, EMAIL_LIMIT);
  const ipOk = await bump(kv, `rl:ip:${ip}`, IP_LIMIT);
  return emailOk && ipOk;
}

async function bump(kv, key, limit) {
  const current = Number(await kv.get(key)) || 0;
  if (current >= limit) return false;
  await kv.put(key, String(current + 1), { expirationTtl: LIMIT_SECONDS });
  return true;
}

export async function saveCode(kv, email, hash) {
  await kv.put(`otp:${email}`, JSON.stringify({ hash, attempts: 0 }), { expirationTtl: CODE_SECONDS });
}

export async function checkCode(kv, email, hash) {
  const raw = await kv.get(`otp:${email}`);
  if (!raw) return "expired";
  const record = JSON.parse(raw);
  const attempts = Number(record.attempts) || 0;
  if (attempts >= MAX_ATTEMPTS) {
    await kv.delete(`otp:${email}`);
    return "expired";
  }
  if (!safeEqual(record.hash, hash)) {
    record.attempts = attempts + 1;
    await kv.put(`otp:${email}`, JSON.stringify(record), { expirationTtl: CODE_SECONDS });
    return "bad";
  }
  await kv.delete(`otp:${email}`);
  return "ok";
}

export async function sendCode(env, email, code) {
  const from = env.EMAIL_FROM || "Go Golf <onboarding@resend.dev>";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Your Go Golf login code",
      text: `Your Go Golf login code is ${code}. It expires in 10 minutes. If you did not ask for this, you can ignore this email.`
    })
  });
  return res.ok;
}

export function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function simulatorUrl(session) {
  const { firstName, lastName } = splitName(session && session.name);
  let url = "https://app.acuityscheduling.com/schedule.php?owner=14209514&appointmentType=category:Simulator%20Rental";
  if (session && session.email) url += `&email=${encodeURIComponent(session.email)}`;
  if (firstName) url += `&firstName=${encodeURIComponent(firstName)}`;
  if (lastName) url += `&lastName=${encodeURIComponent(lastName)}`;
  return url;
}

export async function upcomingAppointments(env, email) {
  if (!acuityConfigured(env)) return { connected: false, error: false, items: [] };
  const minDate = new Date().toISOString().slice(0, 10);
  const url = new URL("https://acuityscheduling.com/api/v1/appointments");
  url.searchParams.set("email", email);
  url.searchParams.set("minDate", minDate);
  url.searchParams.set("max", "50");
  url.searchParams.set("direction", "ASC");
  url.searchParams.set("excludeForms", "true");
  const token = btoa(`${env.ACUITY_USER_ID}:${env.ACUITY_API_KEY}`);
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: `Basic ${token}`, Accept: "application/json" } });
  } catch (err) {
    return { connected: true, error: true, items: [] };
  }
  if (!res.ok) return { connected: true, error: true, items: [] };
  const data = await res.json();
  const now = Date.now();
  const items = (Array.isArray(data) ? data : []).filter((appt) => {
    const apptEmail = String(appt.email || "").trim().toLowerCase();
    if (apptEmail !== email) return false;
    if (appt.canceled) return false;
    if (isHiddenBooking(appt)) return false;
    const when = Date.parse(appt.datetime);
    return Number.isFinite(when) && when >= now - 60 * 1000;
  }).sort((a, b) => Date.parse(a.datetime) - Date.parse(b.datetime)).slice(0, 10).map((appt) => ({
    when: formatWhen(appt.datetime),
    type: String(appt.type || "Appointment"),
    calendar: String(appt.calendar || "")
  }));
  return { connected: true, error: false, items };
}

const HIDDEN_BOOKING_IDS = new Set([100546536, 100546548]);

export function isHiddenBooking(appt) {
  const id = Number(appt && appt.appointmentTypeID);
  if (HIDDEN_BOOKING_IDS.has(id)) return true;
  const name = String(appt && appt.type || "").trim().toLowerCase();
  return name.startsWith("post-lesson practice");
}

export async function memberPackages(env, email) {
  if (!acuityConfigured(env)) return { error: true, groups: null };
  const url = new URL("https://acuityscheduling.com/api/v1/certificates");
  url.searchParams.set("email", email);
  const token = btoa(`${env.ACUITY_USER_ID}:${env.ACUITY_API_KEY}`);
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: `Basic ${token}`, Accept: "application/json" } });
  } catch (err) {
    return { error: true, groups: null };
  }
  if (!res.ok) return { error: true, groups: null };
  const data = await res.json();
  return { error: false, groups: activePackages(data, email) };
}

export function activePackages(list, email, now = new Date()) {
  const groups = { "Simulator time": [], Lessons: [], "Other packages": [] };
  for (const item of Array.isArray(list) ? list : []) {
    if (item.email && String(item.email).trim().toLowerCase() !== email) continue;
    if (!packageIsActive(item, now)) continue;
    const name = String(item.name || "Package");
    const group = packageGroup(name);
    groups[group].push({
      name,
      code: String(item.certificate || ""),
      balance: packageBalance(item),
      expires: packageExpires(item.expiration)
    });
  }
  return groups;
}

function packageGroup(name) {
  if (/simulator|simuator|hours per month|sim subscription/i.test(name)) return "Simulator time";
  if (/lessons/i.test(name)) return "Lessons";
  return "Other packages";
}

function packageIsUnlimited(item) {
  return /unlimited/i.test(String(item.name || ""));
}

function packageIsActive(item, now) {
  if (packageExpired(item.expiration, now)) return false;
  if (packageIsUnlimited(item)) return true;
  const hasMinutes = item.remainingMinutes !== null && item.remainingMinutes !== undefined && item.remainingMinutes !== "";
  const hasCounts = item.remainingCounts !== null && item.remainingCounts !== undefined && item.remainingCounts !== "";
  if (hasMinutes) return Number(item.remainingMinutes) > 0;
  if (hasCounts) return Number(item.remainingCounts) > 0;
  return false;
}

function packageExpired(expiration, now) {
  if (!expiration) return false;
  const day = String(expiration).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
  return day < today;
}

function packageBalance(item) {
  if (packageIsUnlimited(item)) return "Unlimited";
  const hasMinutes = item.remainingMinutes !== null && item.remainingMinutes !== undefined && item.remainingMinutes !== "";
  if (hasMinutes) return formatMinutesLeft(Number(item.remainingMinutes));
  return `${item.remainingCounts} left`;
}

function formatMinutesLeft(totalMinutes) {
  const total = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(total / 60);
  const mins = total % 60;
  const hrLabel = hrs === 1 ? "hr" : "hrs";
  if (hrs && mins) return `${hrs} ${hrLabel} ${mins} min left`;
  if (hrs) return `${hrs} ${hrLabel} left`;
  return `${mins} min left`;
}

function packageExpires(expiration) {
  if (!expiration) return "No expiration";
  const day = String(expiration).slice(0, 10);
  const date = new Date(`${day}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "No expiration";
  const text = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
  return `Expires ${text}`;
}

function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}
