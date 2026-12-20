import { lessonsMarkup, lessonsSection, matchStudents, parseLessonNotes, parseScoreLog, rangeAllowed, signRs256Jwt } from "../functions/_lib/lessons.js";

const ROSTER_ID = "152D_ma5hzcaFZTg9Xm7GNyDU8Hgv050YIZgaC1ctLls";
let failed = 0;

function check(name, ok) {
  if (!ok) {
    failed += 1;
    console.error("FAIL", name);
  }
}

const notes = parseLessonNotes([
  ["DATE", "REMAINING", "TYPE", "NOTES", "EXTRA"],
  ["Thursday (make-up)", "99 hours left", "Wedge", "Path was left.", "ignore me"],
  ["", "still hidden", "Iron", "", "Use column E\nSecond line"],
  ["", "nope", "", "", ""],
  ["2/30/2026", "hidden again", "Driver", "Tee height was good.", "not used"],
  ["3/1/2026", "1", "Notes", "Hands < ahead & through.", ""],
  ["3/8/2026", "1", "A", "four", ""],
  ["3/15/2026", "1", "B", "five", ""],
  ["3/22/2026", "1", "C", "six", ""]
]);

check("skips the header and remaining column", notes.length === 6 && notes[0].date === "Thursday (make-up)");
check("keeps notes inside a lesson in sheet order", notes[0].entries.map((entry) => entry.type).join(",") === "Wedge,Iron");
check("uses column E only when D is empty and keeps the line break", notes[0].entries[1].note === "Use column E\nSecond line");
check("prefers column D when both note columns have text", notes[1].entries[0].note === "Tee height was good.");
check("keeps an odd date exactly", notes[1].date === "2/30/2026");

const blankHeader = parseLessonNotes([
  ["", "REMAINING", "TYPE", "NOTES"],
  ["1/5/2026", "hidden", "Wedge", "Path was left."]
]);
check("reads Fil notes when column A has a blank header", blankHeader.length === 1 && blankHeader[0].entries[0].note === "Path was left.");

const noHeader = parseLessonNotes([
  ["1/1/2026", "hidden", "Skip", "first row skipped", ""],
  ["1/5/2026", "hidden", "Wedge", "From column D", "ignored because D is filled"],
  ["", "hidden", "Iron", "", "From column E"]
]);
check("keeps D then E when a sheet has no header", noHeader.length === 1 && noHeader[0].entries[0].note === "From column D" && noHeader[0].entries[1].note === "From column E");

const richNotes = parseLessonNotes([
  ["Date", "Remaining", "Type", "Plan", "Notes"],
  ["1/5/2026", "3 hours left", "Wedge", "Work on path", "Path was left."],
  ["", "still hidden", "Iron", "Keep the tempo", ""],
  ["1/12/2026", "2 hours left", "Driver", "Tee it higher", "Contact was solid."]
]);
check("reads Rich Sheet1 notes from the Notes column", richNotes.length === 2 && richNotes[0].date === "1/5/2026" && richNotes[0].entries[0].note === "Path was left.");
check("does not show Rich Plan text as the lesson note", richNotes[0].entries.every((entry) => entry.note !== "Work on path" && entry.note !== "Keep the tempo") && richNotes[1].entries[0].note === "Contact was solid.");
check("keeps Rich follow-up rows with a type and a blank note", richNotes[0].entries.map((entry) => entry.type).join(",") === "Wedge,Iron");

const richNotesLower = parseLessonNotes([
  ["date", "remaining", "type", "plan", "notes"],
  ["2/2/2026", "1", "Full swing", "Do not show this plan", "Show this note"]
]);
check("finds the Notes header regardless of case", richNotesLower[0].entries[0].note === "Show this note");

const html = lessonsMarkup({
  students: [{
    name: "Alex Sample",
    lessons: notes,
    tests: [
      { name: "Wedge Test", hasCourse: true, course: "Sample Wedge Course", rows: parseScoreLog([["Test 1", "4/10", "1/5/2026"], ["", "", ""], ["Test 2", "8/10", ""]], true) },
      { name: "Iron Test", hasCourse: true, course: "Sample Iron Course", rows: [] },
      { name: "Driver Test", hasCourse: false, course: "should not show", rows: parseScoreLog([["1", "72"], ["2", "81"]], false) }
    ]
  }]
});

check("reminds students to check the V1 app", html.includes("<h2>My lessons</h2><p>Reminder: check your V1 app for your most recent lesson video.</p>") && html.indexOf("Reminder:") < html.indexOf("Lesson notes"));
check("newest lesson is first", html.indexOf("3/22/2026") < html.indexOf("3/15/2026") && html.indexOf("3/15/2026") < html.indexOf(">3/8/2026"));
check("older lessons sit behind the toggle", html.includes("Show older lessons") && html.indexOf("Show older lessons") < html.indexOf("Thursday (make-up)"));
check("does not show remaining time", !html.includes("99 hours left") && !html.includes("still hidden") && !html.includes("REMAINING"));

const richHtml = lessonsMarkup({ students: [{ name: "Alex Sample", lessons: richNotes, tests: [] }] });
check("Rich lesson markup shows Notes and hides Plan and Remaining", richHtml.includes("Path was left.") && richHtml.includes("Contact was solid.") && !richHtml.includes("Work on path") && !richHtml.includes("Keep the tempo") && !richHtml.includes("Tee it higher") && !richHtml.includes("3 hours left") && !richHtml.includes("2 hours left"));
check("escapes note html", html.includes("Hands &lt; ahead &amp; through.") && !html.includes("<script") && !html.includes("Hands < ahead"));
check("shows an empty test log plainly", html.includes("No tests yet"));
check("highlights only the latest wedge score", html.includes("8/10") && html.match(/class="is-latest"/g).length === 2);
check("shows wedge course and not a driver course", html.includes("Sample Wedge Course") && !html.includes("should not show"));
check("driver rows have no date", html.includes(">81<span") && html.includes(">72</td>"));

const five = lessonsMarkup({ students: [{ name: "Alex Sample", lessons: notes.slice(1), tests: [] }] });
check("five lessons do not get a toggle", !five.includes("Show older lessons") && five.includes("Lesson notes"));

const empty = lessonsMarkup({ students: [{ name: "Alex Sample", lessons: [], tests: [] }] });
check("reminder shows with no notes or scores", empty.includes("<h2>My lessons</h2><p>Reminder: check your V1 app for your most recent lesson video.</p>") && !empty.includes("Lesson notes") && !empty.includes("Test scores") && !empty.includes("<a "));
check("no matched students still hides the section", lessonsMarkup({ students: [] }) === "" && lessonsMarkup({}) === "");

const roster = [
  ["Email", "Student", "Lesson Sheet ID", "Show"],
  [" Alex@Example.com ", "Alex Sample", "abcdefghijklmnopqrst", "TRUE"],
  ["alex@example.com", "Duplicate", "abcdefghijklmnopqrst", "true"],
  ["alex@example.com", "Hidden", "bbcdefghijklmnopqrstuv", "FALSE"],
  ["alex@example.com", "Linked", "https://docs.google.com/spreadsheets/d/cccdefghijklmnopqrstuv/edit", "TRUE"],
  ["other@example.com", "Other", "ddddefghijklmnopqrstuv", "TRUE"]
];
const matches = matchStudents(roster, "alex@example.com");
check("matches email and TRUE only, once per sheet", matches.length === 2 && matches[0].sheetId === "abcdefghijklmnopqrst" && matches[1].sheetId === "cccdefghijklmnopqrstuv");
check("nobody else matches", matchStudents(roster, "nope@example.com").length === 0);

check("lesson sheets cannot read Evaluations", rangeAllowed("lesson-sheet-id", "'Evaluations'!A:Z") === false);
check("lesson sheets cannot read the first tab wholesale", rangeAllowed("lesson-sheet-id", "A:D") === false);
check("lesson sheets can read the notes tab", rangeAllowed("lesson-sheet-id", "'Lesson Notes'!A:F") === true);
check("lesson sheets can read Sheet1 notes when that is the fallback tab", rangeAllowed("lesson-sheet-id", "'Sheet1'!A:F") === true);
check("lesson sheets cannot read Practice Log", rangeAllowed("lesson-sheet-id", "'Practice Log'!A:F") === false);
check("lesson sheets cannot read a tab named after a person", rangeAllowed("lesson-sheet-id", "'Alex Sample'!A:F") === false);
check("roster read stays on columns A:D", rangeAllowed(ROSTER_ID, "'Students'!A:D") === true && rangeAllowed(ROSTER_ID, "'Students'!A:Z") === false);
check("roster cannot use the lesson Sheet1 notes range", rangeAllowed(ROSTER_ID, "'Sheet1'!A:F") === false);

const pair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"]
);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
let body = "";
for (let i = 0; i < pkcs8.length; i++) body += String.fromCharCode(pkcs8[i]);
const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(body).match(/.{1,64}/g).join("\n")}\n-----END PRIVATE KEY-----\n`;
const claims = { iss: "sample@example.iam.gserviceaccount.com", scope: "https://www.googleapis.com/auth/spreadsheets.readonly", aud: "https://oauth2.googleapis.com/token", iat: 1, exp: 2 };
const jwt = await signRs256Jwt(pem, claims);
const [header, payload, signature] = jwt.split(".");
const verified = await crypto.subtle.verify(
  "RSASSA-PKCS1-v1_5",
  pair.publicKey,
  Buffer.from(signature.replace(/-/g, "+").replace(/_/g, "/"), "base64"),
  new TextEncoder().encode(`${header}.${payload}`)
);
const decoded = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString());
check("signs an RS256 JWT for the readonly sheets scope", verified && decoded.scope === claims.scope && decoded.iss === claims.iss);

const LESSON_SHEET_ID = "abcdefghijklmnopqrst";
const originalFetch = globalThis.fetch;

function memoryKv() {
  const store = new Map();
  return {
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
  });
}

async function loadPortalLessons(sheetHandlers) {
  const urls = [];
  globalThis.fetch = async (url) => {
    const href = String(url);
    urls.push(href);
    if (href === "https://oauth2.googleapis.com/token") return jsonResponse({ access_token: "token" });
    if (href.includes(`/spreadsheets/${ROSTER_ID}?`)) {
      return jsonResponse({ sheets: [{ properties: { title: "Sheet1", index: 0 } }] });
    }
    if (href.includes(`/spreadsheets/${ROSTER_ID}/values/`)) {
      return jsonResponse({
        values: [
          ["Email", "Student", "Lesson Sheet ID", "Show"],
          ["alex@example.com", "Alex Sample", LESSON_SHEET_ID, "TRUE"]
        ]
      });
    }
    const range = requestedRanges([href])[0];
    if (Object.prototype.hasOwnProperty.call(sheetHandlers, range)) return sheetHandlers[range]();
    return jsonResponse({ error: "unexpected range" }, 500);
  };
  try {
    const html = await lessonsSection({
      GOOGLE_SA_KEY: JSON.stringify({ client_email: "sample@example.iam.gserviceaccount.com", private_key: pem }),
      AUTH_KV: memoryKv()
    }, "alex@example.com");
    return { html, ranges: requestedRanges(urls) };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const testTabs = {
  "'Wedge Test'!B23:D47": () => jsonResponse({ values: [["Test 1", "4/10", "1/5/2026"]] }),
  "'Wedge Test'!B1": () => jsonResponse({ values: [["Sample Wedge Course"]] }),
  "'Iron Test'!B23:D47": () => jsonResponse({ values: [] }),
  "'Iron Test'!B1": () => jsonResponse({ values: [["Sample Iron Course"]] }),
  "'Driver Test'!B18:C42": () => jsonResponse({ values: [["1", "72"]] })
};

const filLoad = await loadPortalLessons({
  "'Lesson Notes'!A:F": () => jsonResponse({
    values: [
      ["DATE", "REMAINING", "TYPE", "NOTES"],
      ["1/5/2026", "hidden remaining", "Wedge", "Fil note from column D"]
    ]
  }),
  "'Sheet1'!A:F": () => jsonResponse({ error: "Sheet1 should not be read when Lesson Notes exists" }, 500),
  ...testTabs
});
check("Fil sheets keep reading the Lesson Notes tab", filLoad.html.includes("Fil note from column D") && filLoad.html.includes("Sample Wedge Course") && filLoad.html.includes("4/10") && filLoad.html.includes(">72<span"));
check("Fil sheets do not fall back to Sheet1 when Lesson Notes is present", !filLoad.ranges.includes("'Sheet1'!A:F"));
check("portal never requests Evaluations or a person-named tab", filLoad.ranges.every((range) => !/Evaluations|Alex Sample|Practice Log/.test(range)));

const richLoad = await loadPortalLessons({
  "'Lesson Notes'!A:F": () => new Response("Unable to parse range: 'Lesson Notes'!A:F", { status: 400 }),
  "'Sheet1'!A:F": () => jsonResponse({
    values: [
      ["Date", "Remaining", "Type", "Plan", "Notes"],
      ["1/5/2026", "3 hours left", "Wedge", "Work on path", "Rich note from column E"]
    ]
  }),
  ...testTabs
});
check("Rich sheets fall back to Sheet1 and show Notes, not Plan", richLoad.html.includes("Rich note from column E") && !richLoad.html.includes("Work on path") && !richLoad.html.includes("3 hours left"));
check("Rich sheets still load wedge, iron, and driver scores", richLoad.html.includes("Sample Wedge Course") && richLoad.html.includes("4/10") && richLoad.html.includes("Sample Iron Course") && richLoad.html.includes(">72<span"));
check("Rich fallback requests Lesson Notes first, then Sheet1", richLoad.ranges.indexOf("'Lesson Notes'!A:F") !== -1 && richLoad.ranges.indexOf("'Sheet1'!A:F") > richLoad.ranges.indexOf("'Lesson Notes'!A:F"));
check("Rich fallback never requests Evaluations", richLoad.ranges.every((range) => !range.includes("Evaluations")));

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("ok");
