type PagesContext = {
  request: Request;
  env: { VERIFYPLANE_API_URL?: string };
  params: { path?: string | string[] };
};

const cookieName = "verifyplane_session";
const cookieMaxAge = 30 * 24 * 60 * 60;

function cookieValue(header: string, name: string): string | undefined {
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

export async function onRequest({ request, env, params }: PagesContext): Promise<Response> {
  const apiBase = env.VERIFYPLANE_API_URL?.replace(/\/$/, "");
  if (!apiBase) return Response.json({ error: "API upstream is not configured." }, { status: 503 });
  const parts = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
  const path = `/${parts.map((part) => encodeURIComponent(part)).join("/")}`;
  const upstream = new URL(`${apiBase}${path}${new URL(request.url).search}`);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("content-length");
  headers.delete("cookie");

  const session = cookieValue(request.headers.get("Cookie") ?? "", cookieName);
  if (session) headers.set("Authorization", `Bearer ${session}`);
  else headers.delete("Authorization");

  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : request.body;
  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(new Request(upstream, { method, headers, body, redirect: "manual" }));
  } catch {
    return Response.json({ error: "API upstream is unavailable." }, { status: 502 });
  }

  const authRoute = parts.length === 2 && parts[0] === "auth" && (parts[1] === "login" || parts[1] === "signup");
  const logoutRoute = parts.length === 2 && parts[0] === "auth" && parts[1] === "logout";
  const responseHeaders = new Headers(upstreamResponse.headers);
  responseHeaders.delete("set-cookie");
  if (authRoute && upstreamResponse.ok) {
    const payload = await upstreamResponse.json() as { token?: string; user?: unknown };
    if (!payload.token) return Response.json({ error: "API omitted the session token." }, { status: 502 });
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    responseHeaders.set("Set-Cookie", `${cookieName}=${payload.token}; Path=/; Max-Age=${cookieMaxAge}; HttpOnly; SameSite=Lax${secure}`);
    responseHeaders.set("Content-Type", "application/json; charset=utf-8");
    responseHeaders.delete("content-length");
    return new Response(JSON.stringify({ user: payload.user }), { status: upstreamResponse.status, headers: responseHeaders });
  }
  if (logoutRoute) {
    responseHeaders.set("Set-Cookie", `${cookieName}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`);
  }
  return new Response(upstreamResponse.body, { status: upstreamResponse.status, headers: responseHeaders });
}
