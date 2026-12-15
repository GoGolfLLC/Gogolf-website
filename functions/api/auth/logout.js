import { clearSessionCookie } from "../../_lib/auth.js";

export async function onRequestPost() {
  const headers = new Headers({ "cache-control": "no-store", location: "/account/" });
  headers.append("Set-Cookie", clearSessionCookie());
  return new Response(null, { status: 303, headers });
}
