"use client";
import { Table, TableHead, TableCell } from "./ui/table";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
  ReactNode,
  FormEvent,
} from "react";
import {
  api,
  ApiError,
  dateText,
  Member,
  Page,
  Role,
  User,
  Workspace,
  words,
} from "../lib/client";
export const AppContext = createContext<{
  ws: Workspace;
  user: User;
  members: Member[];
}>({} as { ws: Workspace; user: User; members: Member[] });
export function useApp() {
  const { ws, user, members } = useContext(AppContext);
  return {
    ws,
    user,
    members,
    base: "/workspaces/" + ws.id,
    home: "/w/" + ws.slug,
    edit: ws.role !== "reviewer",
    review: ws.role !== "operator",
    owner: ws.role === "owner",
    date: (s?: string | null, time = false) => dateText(s, ws.timezone, time),
  };
}
export async function allMembers(base: string) {
  const rows: Member[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<Member> = await api(
      base +
        "/members?limit=100" +
        (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
    );
    rows.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return rows;
}
export function useLoad<T>(path: string | null) {
  const [result, set] = useState<{ path: string; data?: T; error?: Error }>();
  const [serial, bump] = useState(0);
  useEffect(() => {
    let alive = true;
    if (path) {
      set(undefined);
      api<T>(path)
        .then((data) => {
          if (alive) set({ path, data });
        })
        .catch((error) => {
          if (alive) set({ path, error });
        });
    }
    return () => {
      alive = false;
    };
  }, [path, serial]);
  return {
    data: result?.path === path ? result?.data : undefined,
    error: result?.path === path ? result?.error : undefined,
    retry: () => bump((n) => n + 1),
  };
}
export function ErrorBox({
  error,
  retry,
}: {
  error: Error;
  retry?: () => void;
}) {
  return (
    <div className="alert" role="alert">
      <strong>{error.message}</strong>
      {error instanceof ApiError && Object.keys(error.fields).length > 0 && (
        <p>
          {Object.entries(error.fields)
            .map(([k, v]) => words(k) + " — " + v)
            .join(" · ")}
        </p>
      )}
      {error instanceof ApiError && [401, 403].includes(error.status) && (
        <a href={"/login?return=" + encodeURIComponent(location.pathname)}>
          Sign in again
        </a>
      )}
      {retry && (
        <button type="button" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  );
}
export function Loaded<T>({
  state,
  children,
}: {
  state: ReturnType<typeof useLoad<T>>;
  children: (r: T) => ReactNode;
}) {
  if (state.error) return <ErrorBox error={state.error} retry={state.retry} />;
  if (state.data === undefined) return <p role="status">Loading records…</p>;
  return <>{children(state.data)}</>;
}
export function Head({
  title,
  action,
  subtitle,
}: {
  title: string;
  action?: ReactNode;
  subtitle?: string;
}) {
  return (
    <header className="pagehead">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}
export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="sectionhead">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function ButtonLink({
  href,
  children,
  secondary = false,
}: {
  href: string;
  children: ReactNode;
  secondary?: boolean;
}) {
  return (
    <a className={secondary ? "button" : "button primary"} href={href}>
      {children}
    </a>
  );
}
export function Tag({ value }: { value: string }) {
  let color = "slate";
  if (
    [
      "completed",
      "published",
      "addressed",
      "closed",
      "confirmed",
      "grant",
      "accepted",
    ].includes(value)
  )
    color = "green";
  if (
    ["pending", "verifying", "open", "needs_changes", "undecided"].includes(
      value,
    )
  )
    color = "amber";
  if (["in_review", "contained", "received"].includes(value)) color = "blue";
  return <span className={"status " + color}>{words(value)}</span>;
}
export function Grid({
  headers,
  rows,
  empty = "No records match this view.",
  mobileHidden,
}: {
  mobileHidden?: string[];
  headers: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  return (
    <Table className={mobileHidden ? "compact-mobile-table" : undefined}>
      <thead>
        <tr>
          {headers.map((h) => (
            <TableHead key={h} className={mobileHidden?.includes(h) ? "mobile-hidden-column" : undefined}>
              {h}
            </TableHead>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length ? (
          rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <TableCell key={j} className={mobileHidden?.includes(headers[j]) ? "mobile-hidden-column" : undefined}>
                  {cell ?? "—"}
                </TableCell>
              ))}
            </tr>
          ))
        ) : (
          <tr>
            <td colSpan={headers.length} className="empty">
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </Table>
  );
}
export function Meta({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="meta">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function MemberSelect({
  name = "assignee_id",
  value,
  required = false,
}: {
  name?: string;
  value?: string | null;
  required?: boolean;
}) {
  const { members } = useApp();
  return (
    <select name={name} defaultValue={value || ""} required={required}>
      <option value="">{required ? "Select an owner" : "Unassigned"}</option>
      {members
        .filter((m) => m.active && m.role !== "reviewer")
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.display_name}
          </option>
        ))}
    </select>
  );
}
export function Options({ values }: { values: string[] }) {
  return (
    <>
      {values.map((s) => (
        <option key={s} value={s}>
          {words(s)}
        </option>
      ))}
    </>
  );
}
export function text(f: FormData, k: string) {
  return String(f.get(k) || "").trim();
}
export function dirty(value: boolean) {
  if (value) document.body.dataset.dirty = "true";
  else delete document.body.dataset.dirty;
}
export function useDirtyGuard() {
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (document.body.dataset.dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
}
export function Form({
  children,
  save,
  label = "Save changes",
  after,
  quiet = false,
}: {
  children?: ReactNode;
  save: (f: FormData, key: string) => Promise<unknown>;
  label?: string;
  after?: (result: unknown) => void;
  quiet?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<Error>();
  const pending = useRef(false),
    key = useRef("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    const f = new FormData(e.currentTarget);
    key.current ||= crypto.randomUUID();
    try {
      const result = await save(f, key.current);
      dirty(false);
      key.current = "";
      if (after) after(result);
      else location.reload();
    } catch (err) {
      setError(err instanceof Error ? err : Error("Request failed."));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      className={quiet ? "compact-form" : "editor"}
      onChange={() => {
        key.current = "";
        dirty(true);
        setError(undefined);
      }}
      onSubmit={submit}
    >
      {children}
      {error && <ErrorBox error={error} />}
      <button disabled={busy} className={quiet ? "" : "primary"}>
        {busy ? "Saving…" : label}
      </button>
    </form>
  );
}
type Filters = Record<string, string>;
export function List<T>({
  endpoint,
  filters = {},
  headers,
  row,
  empty,
  personal = [],
  mobileHidden,
}: {
  endpoint: string;
  filters?: Record<
    string,
    string[] | { value: string; label: string }[] | "text" | "date"
  >;
  headers: string[];
  row: (r: T) => ReactNode[];
  empty?: string;
  personal?: string[];
  mobileHidden?: string[];
}) {
  const initial = useCallback(
    () =>
      typeof window === "undefined"
        ? {}
        : Object.fromEntries(new URLSearchParams(location.search)),
    [],
  );
  const [params, setParams] = useState<Filters>({}),
    [ready, setReady] = useState(false),
    [cursors, setCursors] = useState<string[]>([]);
  useEffect(() => {
    const load = () => {
      setParams(initial());
      setReady(true);
      setCursors([]);
    };
    load();
    window.addEventListener("popstate", load);
    return () => window.removeEventListener("popstate", load);
  }, [initial]);
  const query = new URLSearchParams(params);
  if (cursors.length) query.set("cursor", cursors[cursors.length - 1]);
  const state = useLoad<Page<T>>(ready ? endpoint + "?" + query : null);
  return (
    <>
      {Object.keys(filters).length > 0 && (
        <form
          className="filters"
          key={JSON.stringify(params)}
          onSubmit={(e) => {
            e.preventDefault();
            const next: Filters = {};
            const f = new FormData(e.currentTarget);
            for (const k of Object.keys(filters))
              if (text(f, k)) next[k] = text(f, k);
            const url = new URLSearchParams(next);
            personal.forEach((k) => url.delete(k));
            history.pushState(
              null,
              "",
              location.pathname + (url.size ? "?" + url : ""),
            );
            setParams(next);
            setCursors([]);
          }}
        >
          {Object.entries(filters).map(([k, opts]) => (
            <Field key={k} label={words(k)}>
              {Array.isArray(opts) ? (
                <select name={k} defaultValue={params[k] || ""}>
                  <option value="">All</option>
                  {opts.map((o) =>
                    typeof o === "string" ? (
                      <option key={o} value={o}>
                        {words(o)}
                      </option>
                    ) : (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ),
                  )}
                </select>
              ) : (
                <input
                  name={k}
                  type={opts === "date" ? "date" : "search"}
                  defaultValue={params[k] || ""}
                />
              )}
            </Field>
          ))}
          <button>Apply filters</button>
        </form>
      )}
      <Loaded state={state}>
        {(data) => (
          <>
            <Grid headers={headers} rows={data.items.map(row)} empty={empty} mobileHidden={mobileHidden} />
            <footer className="pager">
              <span>
                {data.items.length}{" "}
                {data.items.length === 1 ? "record" : "records"} · Page{" "}
                {cursors.length + 1}
              </span>
              <div>
                <button
                  disabled={!cursors.length}
                  onClick={() => setCursors((c) => c.slice(0, -1))}
                >
                  Previous
                </button>
                <button
                  disabled={!data.next_cursor}
                  onClick={() =>
                    data.next_cursor &&
                    setCursors((c) => [...c, data.next_cursor!])
                  }
                >
                  Next
                </button>
              </div>
            </footer>
          </>
        )}
      </Loaded>
    </>
  );
}
export const roles: Role[] = ["owner", "operator", "reviewer"];
