import { lessonsMarkup, matchStudents, parseLessonNotes, parseScoreLog, rangeAllowed, signRs256Jwt } from "../functions/_lib/lessons.js";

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
check("roster read stays on columns A:D", rangeAllowed(ROSTER_ID, "'Students'!A:D") === true && rangeAllowed(ROSTER_ID, "'Students'!A:Z") === false);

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

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("ok");
