import { acuityConfigured, escapeHtml, loginConfigured, memberPackages, readSession, sessionCookie, simulatorUrl, upcomingAppointments } from "../_lib/auth.js";
import { creditMarkup, creditSection, isPreviewHostname, sampleCredit } from "../_lib/credit.js";
import { lessonsSection } from "../_lib/lessons.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store"
  });
  if (isPreviewHostname(url.hostname) && url.searchParams.get("demo") === "shop-credit") {
    return new Response(demoCreditHtml(), { headers });
  }
  const session = await readSession(request, env);
  const html = session ? await portalHtml(env, session, url.hostname) : loginHtml(loginConfigured(env));
  if (session) headers.append("Set-Cookie", await sessionCookie(env, session.email, session.name));
  return new Response(html, { headers });
}

function demoCreditHtml() {
  return pageShell("My Go Golf", `
    <h1>My Go Golf</h1>
    <p>Preview only. This page shows sample shop credit so the section can be reviewed without a player login.</p>
    ${creditMarkup(sampleCredit())}
    <p><a href="/account">Back to log in</a></p>
  `);
}

function loginHtml(ready) {
  const form = ready
    ? `<form id="login-form" class="account-panel">
        <label for="name">Name <span class="fine">(optional)</span></label>
        <input id="name" name="name" autocomplete="name" maxlength="80">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required>
        <p><button class="btn" type="submit">Email me a code</button></p>
        <p id="login-message" role="status"></p>
        <div id="code-step" hidden>
          <label for="code">Code from your email</label>
          <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}">
          <p><button class="btn" id="verify-button" type="button">Log in</button></p>
        </div>
      </form>
      <script>
        (function () {
          var form = document.getElementById("login-form");
          var message = document.getElementById("login-message");
          var codeStep = document.getElementById("code-step");
          var savedName = "";
          form.addEventListener("submit", function (event) {
            event.preventDefault();
            message.textContent = "Sending a code…";
            savedName = document.getElementById("name").value;
            fetch("/api/auth/request-code", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ email: document.getElementById("email").value, name: savedName })
            }).then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
              .then(function (result) {
                message.textContent = result.ok ? "Check your email for a 6-digit code." : (result.data.error || "Try again.");
                if (result.ok) codeStep.hidden = false;
              }).catch(function () { message.textContent = "Try again."; });
          });
          document.getElementById("verify-button").addEventListener("click", function () {
            message.textContent = "Checking the code…";
            fetch("/api/auth/verify", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ code: document.getElementById("code").value, name: savedName })
            }).then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
              .then(function (result) {
                if (result.ok) location.reload();
                else message.textContent = result.data.error || "Try again.";
              }).catch(function () { message.textContent = "Try again."; });
          });
        })();
      </script>`
    : `<p class="notice">Login isn't set up yet.</p>`;
  return pageShell("Log in", `<h1>My Go Golf</h1>${form}`);
}

async function portalHtml(env, session, hostname) {
  const bookings = await upcomingAppointments(env, session.email);
  let list;
  if (!acuityConfigured(env)) {
    list = `<p>Bookings aren't connected yet.</p>`;
  } else if (bookings.error) {
    list = `<p>We couldn't load your bookings. You can still book a simulator.</p>`;
  } else if (!bookings.items.length) {
    list = `<p>You have no upcoming bookings.</p>`;
  } else {
    list = `<ul class="account-list">${bookings.items.map((item) => `<li><strong>${escapeHtml(item.type)}</strong><br>${escapeHtml(item.when)}${item.calendar ? `<br>${escapeHtml(item.calendar)}` : ""}</li>`).join("")}</ul>`;
  }
  const book = simulatorUrl(session);
  const packages = await memberPackages(env, session.email);
  const lessons = await lessonsSection(env, session.email);
  const credit = await creditSection(env, session.email, hostname);
  return pageShell("My Go Golf", `
    <h1>My Go Golf</h1>
    <p>Signed in as ${escapeHtml(session.email)}</p>
    <p><a class="btn" href="${escapeHtml(book)}" target="_blank" rel="noopener noreferrer">Book a simulator<span class="sr-only"> (opens in a new tab)</span></a></p>
    <article class="account-card">
      <h2>The Go Golf Cup — 2027 Winter League</h2>
      <p>Season starts January 4, 2027. 10 weeks of 9-hole simulator rounds.</p>
      <p>Sign-ups close January 11, 2027.</p>
      <p>Entry: $350 + tax</p>
      <p><a class="btn" href="https://square.link/u/N4MWJ485" target="_blank" rel="noopener noreferrer">Sign up<span class="sr-only"> (opens in a new tab)</span></a></p>
      <p><a href="/leagues/">See current players and rules</a></p>
    </article>
    <h2>Packages</h2>
    ${packagesMarkup(packages)}
    ${credit}
    ${lessons}
    <h2>Upcoming bookings</h2>
    ${list}
    <form method="post" action="/api/auth/logout"><button class="btn" type="submit">Log out</button></form>
  `);
}

export function packagesMarkup(packages) {
  if (!packages || packages.error || !packages.groups) return `<p>Couldn't load your packages right now.</p>`;
  const order = ["Simulator time", "Lessons", "Other packages"];
  const blocks = order.filter((name) => packages.groups[name].length).map((name) => {
    const items = packages.groups[name].map((item) => {
      const code = item.code ? `<br><span class="account-code">${escapeHtml(item.code)}</span>` : "";
      return `<li><strong>${escapeHtml(item.name)}</strong>${code}<br>${escapeHtml(item.balance)}<br>${escapeHtml(item.expires)}</li>`;
    }).join("");
    return `<h3>${escapeHtml(name)}</h3><ul class="account-list">${items}</ul>`;
  });
  if (!blocks.length) return `<p>No active packages.</p>`;
  return blocks.join("");
}

function pageShell(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="theme-color" content="#022C49">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="stylesheet" href="/css/styles.css">
  <script src="/js/pwa.js" defer></script>
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="header-bar">
      <a class="logo" href="/"><img src="/images/blob-637f9d3.jpg" alt="Go Golf" width="640" height="532"></a>
      <nav class="nav" aria-label="Primary"><a href="/account" class="is-current" aria-current="page">Log in</a></nav>
    </div>
  </header>
  <main id="main" tabindex="-1">
    <header class="page-head"><div class="wrap"><p class="kicker">Go Golf</p></div></header>
    <section class="section"><div class="wrap account-panel">${body}</div></section>
  </main>
</body>
</html>`;
}
