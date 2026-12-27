export type Role = "owner" | "operator" | "reviewer";
export interface Workspace {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  target_days: number;
  role: Role;
  revision: number;
}
export interface User {
  id: string;
  display_name: string;
  staff_enabled: boolean;
}
export interface Member {
  id: string;
  user_id: string;
  display_name: string;
  role: Role;
  active: boolean;
  revision: number;
}
export interface Access {
  items: Workspace[];
  portals: { slug: string; name: string }[];
}
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  revision?: number,
  key?: string,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    if (method === "POST")
      headers["Idempotency-Key"] = key || crypto.randomUUID();
  }
  if (revision !== undefined) headers["If-Match"] = String(revision);
  const res = await fetch("/api/v1" + path, {
    method,
    headers,
    credentials: "same-origin",
    cache: "no-store",
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
  });
  if (!res.ok) {
    const data = await res
      .json()
      .catch(() => ({
        message: "The service could not complete the request.",
      }));
    throw new ApiError(
      res.status,
      data.message || "Request failed.",
      data.fields,
    );
  }
  return res.json() as Promise<T>;
}
export function words(s: string) {
  return s
    .replaceAll("_", " ")
    .replaceAll(".", " ")
    .replace(/^./, (c) => c.toUpperCase());
}
export function dateText(
  s: string | null | undefined,
  tz = "Asia/Kolkata",
  time = false,
) {
  if (!s) return "—";
  const plain = s.length === 10;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: plain ? "UTC" : tz,
    ...(time && !plain ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(new Date(plain ? s + "T12:00:00Z" : s));
}
export function today(tz: string) {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: tz,
  }).format(new Date());
}
