// View-only lesson notes and test scores for a signed-in student.
// Reads the roster, then only these tabs on that student's sheet:
// "Lesson Notes" (or "Sheet1" when "Lesson Notes" is missing),
// "Wedge Test", "Iron Test", "Driver Test".
// Never request "Evaluations" or any tab named after a person.

import { escapeHtml } from "./auth.js";

const ROSTER_ID = "152D_ma5hzcaFZTg9Xm7GNyDU8Hgv050YIZgaC1ctLls";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const CACHE_SECONDS = 60 * 10;
const RECENT_LESSONS = 5;

const ROSTER_RANGE = "A:D";
const NOTES_RANGE = "'Lesson Notes'!A:F";
const SHEET1_NOTES_RANGE = "'Sheet1'!A:F";
const TEST_SPECS = [
  {
    name: "Wedge Test",
    courseRange: "'Wedge Test'!B1",
    logRange: "'Wedge Test'!B23:D47",
    hasDate: true,
    hasCourse: true
  },
  {
    name: "Iron Test",
    courseRange: "'Iron Test'!B1",
    logRange: "'Iron Test'!B23:D47",
    hasDate: true,
    hasCourse: true
  },
  {
    name: "Driver Test",
    courseRange: "",
    logRange: "'Driver Test'!B18:C42",
    hasDate: false,
    hasCourse: false
  }
];

export const READ_RANGES = [ROSTER_RANGE, NOTES_RANGE, SHEET1_NOTES_RANGE, ...TEST_SPECS.flatMap((spec) => spec.courseRange ? [spec.courseRange, spec.logRange] : [spec.logRange])];

export async function lessonsSection(env, email) {
  try {
    const data = await loadStudentLessons(env, email);
    if (!data || !data.students || !data.students.length) return "";
    return lessonsMarkup(data);
  } catch (err) {
    return "";
  }
}

const VIDEO_REMINDER = "Reminder: check your V1 app for your most recent lesson video.";

export function lessonsMarkup(data) {
  const students = data && Array.isArray(data.students) ? data.students : [];
  if (!students.length) return "";
  const blocks = students.map((student) => studentBlock(student, students.length > 1)).filter(Boolean);
  return `<section class="account-card account-lessons"><h2>My lessons</h2><p>${VIDEO_REMINDER}</p>${blocks.join("")}</section>`;
}

function studentBlock(student, showName) {
  const notes = Array.isArray(student.lessons) ? student.lessons : [];
  const tests = Array.isArray(student.tests) ? student.tests : [];
  const parts = [];
  if (showName && !blank(student.name)) parts.push(`<h3>${escapeHtml(student.name)}</h3>`);
  if (notes.length) parts.push(notesMarkup(notes));
  if (tests.length) parts.push(testsMarkup(tests));
  return parts.join("");
}

function notesMarkup(lessons) {
  const newestFirst = lessons.slice().reverse();
  const recent = newestFirst.slice(0, RECENT_LESSONS).map(lessonMarkup).join("");
  const older = newestFirst.slice(RECENT_LESSONS);
  const toggle = older.length
    ? `<details class="account-older"><summary><span class="when-closed">Show older lessons</span><span class="when-open">Hide older lessons</span></summary>${older.map(lessonMarkup).join("")}</details>`
    : "";
  return `<h3>Lesson notes</h3>${recent}${toggle}`;
}

function lessonMarkup(lesson) {
  const entries = (lesson.entries || []).map((entry) => {
    const type = blank(entry.type) ? "" : `<p class="lesson-type">${escapeHtml(entry.type)}</p>`;
    const note = blank(entry.note) ? "" : `<p class="lesson-note">${escapeHtml(entry.note)}</p>`;
    return `${type}${note}`;
  }).join("");
  return `<article class="lesson"><p class="lesson-date"><strong>${escapeHtml(lesson.date)}</strong></p>${entries}</article>`;
}

function testsMarkup(tests) {
  const blocks = tests.map((test) => {
    const course = test.hasCourse && !blank(test.course) ? `<p class="score-course">${escapeHtml(test.course)}</p>` : "";
    const body = test.rows && test.rows.length ? scoreTable(test.rows) : `<p>No tests yet</p>`;
    return `<div class="score-block"><p class="score-name"><strong>${escapeHtml(test.name)}</strong></p>${course}${body}</div>`;
  }).join("");
  return `<h3>Test scores</h3>${blocks}`;
}

function scoreTable(rows) {
  const last = rows.length - 1;
  const body = rows.map((row, index) => {
    const latest = index === last ? ` class="is-latest"` : "";
    const mark = index === last ? `<span class="sr-only"> (latest)</span>` : "";
    return `<tr${latest}><td>${escapeHtml(row.label)}</td><td>${escapeHtml(row.score)}${mark}</td><td>${escapeHtml(row.date)}</td></tr>`;
  }).join("");
  return `<table class="account-scores"><thead><tr><th scope="col">Test #</th><th scope="col">Score</th><th scope="col">Date</th></tr></thead><tbody>${body}</tbody></table>`;
}

export function parseLessonNotes(values) {
  const table = Array.isArray(values) ? values : [];
  const notesIndex = notesColumn(table[0]);
  const rows = table.slice(1);
  const lessons = [];
  let current = null;
  for (const row of rows) {
    const date = raw(row, 0);
    const type = raw(row, 2);
    const note = lessonNote(row, notesIndex);
    if (!blank(date)) {
      current = { date, entries: [] };
      lessons.push(current);
    }
    if (!current) continue;
    if (blank(type) && blank(note)) continue;
    current.entries.push({ type, note });
  }
  return lessons;
}

function notesColumn(header) {
  if (!Array.isArray(header)) return -1;
  for (let i = 0; i < header.length; i++) {
    if (String(header[i] || "").trim().toLowerCase() === "notes") return i;
  }
  return -1;
}

function lessonNote(row, notesIndex) {
  if (notesIndex >= 0 && notesIndex !== 3) return raw(row, notesIndex);
  return blank(raw(row, 3)) ? raw(row, 4) : raw(row, 3);
}

export function parseScoreLog(values, hasDate) {
  const rows = [];
  for (const row of Array.isArray(values) ? values : []) {
    const score = raw(row, 1);
    if (blank(score)) continue;
    rows.push({
      label: raw(row, 0),
      score,
      date: hasDate ? raw(row, 2) : ""
    });
  }
  return rows;
}

export function matchStudents(values, email) {
  const want = String(email || "").trim().toLowerCase();
  if (!want) return [];
  const seen = new Set();
  const matches = [];
  for (const row of Array.isArray(values) ? values : []) {
    const rowEmail = raw(row, 0).trim().toLowerCase();
    if (rowEmail !== want) continue;
    if (!isTrue(raw(row, 3))) continue;
    const sheetId = lessonSheetId(raw(row, 2));
    if (!sheetId || seen.has(sheetId)) continue;
    seen.add(sheetId);
    matches.push({ name: raw(row, 1).trim(), sheetId });
  }
  return matches;
}

function lessonSheetId(value) {
  const rawId = String(value || "").trim();
  const fromUrl = rawId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const id = fromUrl ? fromUrl[1] : rawId;
  if (!/^[a-zA-Z0-9-_]+$/.test(id)) return "";
  return id;
}

function isTrue(value) {
  return String(value).trim().toUpperCase() === "TRUE";
}

async function loadStudentLessons(env, email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized || !env || !env.GOOGLE_SA_KEY || !env.AUTH_KV) return null;
  const cached = await readCache(env, normalized);
  if (cached) return cached;
  const token = await googleToken(env, false);
  if (!token) return null;
  let data = await fetchStudent(token, normalized);
  if (data && data.unauthorized) {
    const fresh = await googleToken(env, true);
    if (!fresh) return null;
    data = await fetchStudent(fresh, normalized);
  }
  if (!data || data.error || data.unauthorized) return null;
  await writeCache(env, normalized, { students: data.students });
  return { students: data.students };
}

async function fetchStudent(token, email) {
  const roster = await readRoster(token);
  if (roster.unauthorized) return { unauthorized: true };
  if (roster.error || roster.missing) return { error: true };
  const matches = matchStudents(roster.values, email);
  if (!matches.length) return { students: [] };
  const loaded = await Promise.all(matches.map(async (match) => {
    const sheet = await loadSheet(token, match.sheetId);
    return { match, sheet };
  }));
  if (loaded.some((item) => item.sheet.unauthorized)) return { unauthorized: true };
  if (loaded.some((item) => item.sheet.error)) return { error: true };
  return {
    students: loaded.map((item) => ({
      name: item.match.name,
      lessons: item.sheet.lessons,
      tests: item.sheet.tests
    }))
  };
}

async function loadSheet(token, spreadsheetId) {
  let notes = await readRange(token, spreadsheetId, NOTES_RANGE);
  if (notes.unauthorized || notes.error) return notes;
  if (notes.missing) {
    notes = await readRange(token, spreadsheetId, SHEET1_NOTES_RANGE);
    if (notes.unauthorized || notes.error) return notes;
  }
  const tests = [];
  for (const spec of TEST_SPECS) {
    const log = await readRange(token, spreadsheetId, spec.logRange);
    if (log.unauthorized || log.error) return log;
    if (log.missing) continue;
    let course = "";
    if (spec.hasCourse) {
      const courseCell = await readRange(token, spreadsheetId, spec.courseRange);
      if (courseCell.unauthorized || courseCell.error) return courseCell;
      if (!courseCell.missing) course = raw(courseCell.values[0], 0);
    }
    tests.push({
      name: spec.name,
      hasCourse: spec.hasCourse,
      course,
      rows: parseScoreLog(log.values, spec.hasDate)
    });
  }
  return {
    lessons: notes.missing ? [] : parseLessonNotes(notes.values),
    tests
  };
}

async function readRoster(token) {
  const title = await firstSheetTitle(token);
  if (title && title.unauthorized) return { unauthorized: true, values: [] };
  const range = title && title.name ? quotedRange(title.name) : ROSTER_RANGE;
  if (!range) return { error: true, values: [] };
  return readRange(token, ROSTER_ID, range);
}

async function firstSheetTitle(token) {
  const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(ROSTER_ID)}`);
  url.searchParams.set("fields", "sheets.properties(title,index)");
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8000)
    });
  } catch (err) {
    return null;
  }
  if (res.status === 401) return { unauthorized: true };
  if (!res.ok) return null;
  try {
    const data = await res.json();
    const sheets = (data.sheets || [])
      .map((sheet) => sheet.properties || {})
      .filter((item) => Number.isInteger(item.index) && item.title);
    sheets.sort((a, b) => a.index - b.index);
    return sheets[0] ? { name: sheets[0].title } : null;
  } catch (err) {
    return null;
  }
}

function quotedRange(title) {
  if (/[\r\n!]/.test(title)) return "";
  return `'${String(title).replace(/'/g, "''")}'!A:D`;
}

export function rangeAllowed(spreadsheetId, range) {
  if (spreadsheetId === ROSTER_ID) {
    return range === ROSTER_RANGE || /^'(?:[^']|'')+'!A:D$/.test(range);
  }
  return range === NOTES_RANGE || range === SHEET1_NOTES_RANGE || TEST_SPECS.some((spec) => range === spec.logRange || (spec.courseRange && range === spec.courseRange));
}

async function readRange(token, spreadsheetId, range) {
  if (!rangeAllowed(spreadsheetId, range)) return { error: true, values: [] };
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`;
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
  if (res.status === 400) {
    let body = "";
    try { body = await res.text(); } catch (err) { body = ""; }
    if (body.includes("Unable to parse range")) return { missing: true, values: [] };
    return { error: true, values: [] };
  }
  if (!res.ok) return { error: true, values: [] };
  try {
    const data = await res.json();
    return { values: data.values || [] };
  } catch (err) {
    return { error: true, values: [] };
  }
}

export async function googleToken(env, refresh) {
  const kv = env.AUTH_KV;
  if (refresh) {
    try { await kv.delete("gsheets:token"); } catch (err) { /* keep going */ }
  } else {
    try {
      const cached = await kv.get("gsheets:token");
      if (cached) return cached;
    } catch (err) { /* mint a new token */ }
  }
  const token = await mintToken(env.GOOGLE_SA_KEY);
  if (!token) return "";
  try { await kv.put("gsheets:token", token, { expirationTtl: CACHE_SECONDS }); } catch (err) { /* still use the token */ }
  return token;
}

async function mintToken(secret) {
  let account;
  try { account = JSON.parse(String(secret)); } catch (err) { return ""; }
  if (!account || !account.client_email || !account.private_key) return "";
  const now = Math.floor(Date.now() / 1000);
  let jwt;
  try {
    jwt = await signRs256Jwt(account.private_key, {
      iss: account.client_email,
      scope: SHEETS_SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600
    });
  } catch (err) {
    return "";
  }
  let res;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: jwt
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000)
    });
  } catch (err) {
    return "";
  }
  if (!res.ok) return "";
  try {
    const data = await res.json();
    return typeof data.access_token === "string" ? data.access_token : "";
  } catch (err) {
    return "";
  }
}

export async function signRs256Jwt(privateKeyPem, claims) {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const unsigned = `${b64urlJson({ alg: "RS256", typ: "JWT" })}.${b64urlJson(claims)}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64url(new Uint8Array(signature))}`;
}

function pemToPkcs8(pem) {
  const body = String(pem).replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function b64urlJson(value) {
  return b64url(new TextEncoder().encode(JSON.stringify(value)));
}

function b64url(bytes) {
  let raw = "";
  for (let i = 0; i < bytes.length; i++) raw += String.fromCharCode(bytes[i]);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function readCache(env, email) {
  try {
    const rawValue = await env.AUTH_KV.get(`lessons:${email}`);
    if (!rawValue) return null;
    const data = JSON.parse(rawValue);
    if (!data || !Array.isArray(data.students)) return null;
    return data;
  } catch (err) {
    return null;
  }
}

async function writeCache(env, email, data) {
  try {
    await env.AUTH_KV.put(`lessons:${email}`, JSON.stringify(data), { expirationTtl: CACHE_SECONDS });
  } catch (err) { /* the page can still render */ }
}

function raw(row, index) {
  if (!Array.isArray(row) || row[index] === undefined || row[index] === null) return "";
  return String(row[index]);
}

function blank(value) {
  return String(value || "").trim() === "";
}
