import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
async function proxy(
  req: NextRequest,
  ctx: { params: Promise<{ parts: string[] }> },
) {
  const { parts } = await ctx.params;
  if (
    parts.some((p) => !/^[A-Za-z0-9._-]+$/.test(p) || p === "." || p === "..")
  )
    return new Response(null, { status: 400 });
  const url = new URL(
    "/api/v1/" + parts.join("/"),
    process.env.API_ORIGIN || "http://api:8000",
  );
  url.search = req.nextUrl.search;
  const headers = new Headers();
  for (const name of [
    "content-type",
    "cookie",
    "origin",
    "idempotency-key",
    "if-match",
    "host",
  ])
    if (req.headers.has(name)) headers.set(name, req.headers.get(name)!);
  headers.set("x-shield-ingress-host", req.headers.get("host") || "");
  const stream = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (stream) {
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256 * 1024) {
        await stream.cancel();
        return Response.json(
          { message: "Request is too large." },
          { status: 413 },
        );
      }
      chunks.push(value);
    }
  }
  try {
    const resp = await fetch(url, {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
      cache: "no-store",
      redirect: "error",
    });
    const outgoing = new Headers();
    for (const name of [
      "content-type",
      "content-disposition",
      "cache-control",
      "x-request-id",
      "set-cookie",
    ])
      if (resp.headers.has(name)) outgoing.set(name, resp.headers.get(name)!);
    return new Response(resp.body, { status: resp.status, headers: outgoing });
  } catch {
    return Response.json(
      { message: "The API is unavailable. Please retry." },
      { status: 503 },
    );
  }
}
export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT };
