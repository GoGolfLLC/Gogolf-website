import { cleanEmail, cleanName, clientIp, hashCode, json, loginConfigured, newCode, otpCookie, allowSend, sameOrigin, saveCode, sendCode } from "../../_lib/auth.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!sameOrigin(request)) return json({ error: "Bad request." }, 400);
  if (!loginConfigured(env)) return json({ error: "Login isn't set up yet." }, 503);
  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ error: "Enter your email." }, 400);
  }
  const email = cleanEmail(body.email);
  const name = cleanName(body.name);
  if (!email) return json({ error: "Enter a valid email address." }, 400);
  const allowed = await allowSend(env.AUTH_KV, email, clientIp(request));
  if (!allowed) return json({ error: "Too many code requests. Wait an hour and try again." }, 429);
  const code = newCode();
  const hash = await hashCode(env.AUTH_SECRET, email, code);
  const sent = await sendCode(env, email, code);
  if (!sent) return json({ error: "We couldn't send the code. Try again in a few minutes." }, 502);
  await saveCode(env.AUTH_KV, email, hash);
  return json({ ok: true, name }, 200, [await otpCookie(env, email)]);
}
