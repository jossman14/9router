import { NextResponse } from "next/server";
import { StoreError } from "./config.js";

const MAX_BODY = 1_000_000;

/** Runs `routes["METHOD path"]`; an ":id" segment is passed as `id`. */
export async function dispatch(routes, request, path, context = {}) {
  const segments = path.map(String);
  try {
    if (request.method !== "GET") assertSameOrigin(request);
    const match = Object.entries(routes).find(([key]) => {
      const [method, pattern] = key.split(" ");
      const parts = pattern.split("/");
      return method === request.method && parts.length === segments.length && parts.every((p, i) => p === ":id" || p === segments[i]);
    });
    if (!match) throw new StoreError("Tidak ditemukan", 404);
    const id = segments[match[0].split(" ")[1].split("/").indexOf(":id")];
    const body = request.method === "GET" || request.method === "DELETE" ? {} : await readBody(request);
    const result = await match[1]({ request, body, id, query: new URL(request.url).searchParams, ...context });
    return result instanceof Response ? result : json(result ?? { ok: true });
  } catch (e) {
    if (e instanceof StoreError) return json({ error: e.message }, e.status);
    console.error("[store]", request.method, segments.join("/"), e);
    return json({ error: "Terjadi kesalahan di server. Coba lagi." }, 500);
  }
}

export const json = (data, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

// The cookies are SameSite=Lax; this also refuses other subdomains of the same site.
function assertSameOrigin(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new StoreError("Permintaan lintas situs ditolak", 403);
}

/** The body as text, abandoned as soon as it passes `max` bytes. */
export async function readText(request, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > max) throw new StoreError("Data terlalu besar", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readBody(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new StoreError("Body harus JSON", 415);
  const text = await readText(request, MAX_BODY);
  try {
    const body = JSON.parse(text || "{}");
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch { /* reported below */ }
  throw new StoreError("JSON tidak valid");
}
