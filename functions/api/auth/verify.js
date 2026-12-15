import { checkCode, cleanName, clearOtpCookie, hashCode, json, loginConfigured, readOtpEmail, sameOrigin, sessionCookie } from "../../_lib/auth.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!sameOrigin(request)) return json({ error: "Bad request." }, 400);
  if (!loginConfigured(env)) return json({ error: "Login isn't set up yet." }, 503);
  const email = await readOtpEmail(request, env);
  if (!email) return json({ error: "That code expired. Request a new one." }, 400);
  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ error: "Enter the code from your email." }, 400);
  }
  const code = String(body.code || "").replace(/\D/g, "");
  const name = cleanName(body.name);
  if (code.length !== 6) return json({ error: "Enter the 6-digit code." }, 400);
  const hash = await hashCode(env.AUTH_SECRET, email, code);
  const result = await checkCode(env.AUTH_KV, email, hash);
  if (result !== "ok") return json({ error: "That code is wrong or expired." }, 400);
  return json({ ok: true }, 200, [await sessionCookie(env, email, name), clearOtpCookie()]);
}
