"use client";
import { useEffect, useRef, useState } from "react";
import {
  Access,
  api,
  ApiError,
  Member,
  User,
  Workspace,
  words,
} from "../lib/client";
import {
  allMembers,
  AppContext,
  ButtonLink,
  ErrorBox,
  Field,
  Form,
  Head,
  Loaded,
  text,
  useDirtyGuard,
  useLoad,
} from "./common";
import { Overview, Settings, Audit, Readiness, Reports } from "./Review";
import { ScanPage } from "./Scans";
import { NoticePage, ConsentList } from "./Notices";
import { RightsPage, IncidentPage } from "./Operations";
import { Portal } from "./Portal";
const groups = [
  ["Work", "Overview", "Scans", "Consents", "Requests", "Incidents"],
  ["Review", "Notices", "Readiness", "Reports", "Audit log"],
];
const route = (label: string) =>
  label === "Overview"
    ? ""
    : label === "Audit log"
      ? "audit"
      : label.toLowerCase();
function Login() {
  const cfg = useLoad<{ demo: boolean }>("/auth/config");
  return (
    <main className="entry">
      <span className="brand">DPDP Shield</span>
      <Head title="Sign in" />
      <Loaded state={cfg}>
        {({ demo }) => (
          <Form
            label="Sign in"
            save={(f, k) =>
              api(
                "/login",
                "POST",
                {
                  account: text(f, "account"),
                  password: String(f.get("password")),
                },
                undefined,
                k,
              )
            }
            after={() => {
              const next =
                new URLSearchParams(location.search).get("return") || "/";
              location.assign(
                /^\/(?:w|portal)\/[a-z0-9-]+(?:\/[a-zA-Z0-9-]+)*$/.test(next)
                  ? next
                  : "/",
              );
            }}
          >
            <Field label={demo ? "Demo account" : "Email address"}>
              {demo ? (
                <select name="account">
                  <option value="owner">Anika Rao · Owner</option>
                  <option value="operator">Priya Sen · Operator</option>
                  <option value="reviewer">Dev Shah · Reviewer</option>
                  <option value="other-owner">Mira Das · Konkan owner</option>
                  <option value="customer">Customer One</option>
                  <option value="customer-two">Customer Two</option>
                  <option value="specialist-case">Representative case</option>
                </select>
              ) : (
                <input
                  type="email"
                  name="account"
                  autoComplete="username"
                  required
                />
              )}
            </Field>
            <Field
              label="Password"
              hint={demo ? "Local demo password: Shield-Demo-2026!" : undefined}
            >
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
          </Form>
        )}
      </Loaded>
    </main>
  );
}
export function Logout() {
  return (
    <Form
      quiet
      label="Sign out"
      save={() => api("/logout", "POST")}
      after={() => location.assign("/login")}
    />
  );
}
function Pick({
  user,
  access,
  create,
}: {
  user: User;
  access: Access;
  create: boolean;
}) {
  useEffect(() => {
    if (!create && access.items.length)
      location.replace("/w/" + access.items[0].slug);
    else if (!create && access.portals.length)
      location.replace("/portal/" + access.portals[0].slug);
  }, [access, create]);
  return (
    <main className="entry">
      <span className="brand">DPDP Shield</span>
      {!create && (access.items.length || access.portals.length) ? (
        <p role="status">Opening your workspace…</p>
      ) : (
        <>
          <Head
            title={
              user.staff_enabled ? "Create a workspace" : "Workspace access"
            }
          />
          {user.staff_enabled ? (
            <Form
              label="Create workspace"
              save={(f, k) =>
                api(
                  "/workspaces",
                  "POST",
                  { name: text(f, "name"), slug: text(f, "slug") },
                  undefined,
                  k,
                )
              }
              after={(r) => location.assign("/w/" + (r as Workspace).slug)}
            >
              <Field label="Business name">
                <input name="name" maxLength={100} required />
              </Field>
              <Field
                label="Workspace slug"
                hint="Use lowercase letters, numbers and hyphens."
              >
                <input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" required />
              </Field>
            </Form>
          ) : (
            <p>
              Your verified account needs a workspace membership or a customer
              binding. Your verified user ID is <code>{user.id}</code>.
            </p>
          )}
          <Logout />
        </>
      )}
    </main>
  );
}
function Rail({
  ws,
  access,
  user,
  section,
}: {
  ws: Workspace;
  access: Access;
  user: User;
  section: string;
}) {
  const home = "/w/" + ws.slug;
  return (
    <aside className="rail">
      <a className="brand" href={home}>
        DPDP Shield
      </a>
      <label className="workspace-field">
        <span>Workspace</span>
        <select
          value={ws.slug}
          onChange={(e) => {
            location.assign(
              e.target.value === "+"
                ? "/new-workspace"
                : "/w/" + e.target.value,
            );
          }}
        >
          {access.items.map((w) => (
            <option key={w.id} value={w.slug}>
              {w.name}
            </option>
          ))}
          {user.staff_enabled && <option value="+">Create workspace…</option>}
        </select>
      </label>
      <nav aria-label="Workspace navigation">
        {groups.map(([group, ...links]) => (
          <div className="group" key={group}>
            <h2>{group}</h2>
            {links
              .filter(
                (l) =>
                  ws.role !== "operator" ||
                  !["Reports", "Audit log"].includes(l),
              )
              .map((label) => (
                <a
                  key={label}
                  aria-current={section === route(label) ? "page" : undefined}
                  href={home + (route(label) ? "/" + route(label) : "")}
                >
                  {label}
                </a>
              ))}
          </div>
        ))}
      </nav>
      <div className="rail-bottom">
        {ws.role === "owner" && (
          <a
            aria-current={section === "settings" ? "page" : undefined}
            href={home + "/settings"}
          >
            Settings
          </a>
        )}
        <details className="account">
          <summary>
            {user.display_name}
            <small>{words(ws.role)}</small>
          </summary>
          <p>
            <small>Verified user ID</small>
            <br />
            <code style={{ overflowWrap: "anywhere" }}>{user.id}</code>
          </p>
          <Logout />
        </details>
      </div>
    </aside>
  );
}
function StaffApp({
  path,
  user,
  access,
  ws,
}: {
  path: string[];
  user: User;
  access: Access;
  ws: Workspace;
}) {
  const section = path[2] || "",
    id = path[3];
  const [members, setMembers] = useState<Member[]>(),
    [error, setError] = useState<Error>();
  useEffect(() => {
    let active = true;
    allMembers("/workspaces/" + ws.id)
      .then((m) => {
        if (active) setMembers(m);
      })
      .catch((e) => {
        if (active) setError(e);
      });
    return () => {
      active = false;
    };
  }, [ws.id]);
  const drawer = useRef<HTMLDialogElement>(null);
  const rail = <Rail ws={ws} user={user} access={access} section={section} />;
  const title =
    section === "audit" ? "Audit log" : words(section || "Overview");
  const content = () => {
    if (path.length > 4) return <Head title="Page not found" />;
    switch (section) {
      case "":
        return <Overview />;
      case "scans":
        return <ScanPage id={id} />;
      case "notices":
        return <NoticePage id={id} />;
      case "consents":
        return <ConsentList />;
      case "requests":
        return <RightsPage id={id} />;
      case "incidents":
        return <IncidentPage id={id} />;
      case "readiness":
        return <Readiness />;
      case "reports":
        return ws.role !== "operator" ? (
          <Reports />
        ) : (
          <Head title="Permission required" />
        );
      case "audit":
        return ws.role !== "operator" ? (
          <Audit />
        ) : (
          <Head title="Permission required" />
        );
      case "settings":
        return ws.role === "owner" ? (
          <Settings />
        ) : (
          <Head title="Permission required" />
        );
      default:
        return <Head title="Page not found" />;
    }
  };
  return (
    <AppContext.Provider value={{ user, ws, members: members || [] }}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="app">
        <div className="desktopnav">{rail}</div>
        <div className="main">
          <div className="mobilebar">
            <a className="brand" href={"/w/" + ws.slug}>
              DPDP Shield
            </a>
            <button
              aria-haspopup="dialog"
              onClick={() => drawer.current?.showModal()}
            >
              Menu
            </button>
            <dialog
              className="drawer"
              ref={drawer}
              aria-label="Workspace navigation"
            >
              {rail}
              <button
                className="drawer-close"
                onClick={() => drawer.current?.close()}
              >
                Close
              </button>
            </dialog>
          </div>
          <div className="breadcrumb">
            <a href={"/w/" + ws.slug}>{ws.name}</a>
            <span>/</span>
            {id ? (
              <>
                <a href={"/w/" + ws.slug + "/" + section}>{title}</a>
                <span>/</span>
                {id === "new" ? "New" : "Details"}
              </>
            ) : (
              title
            )}
          </div>
          <main id="main" className="content">
            {error ? (
              <ErrorBox error={error} retry={() => location.reload()} />
            ) : members ? (
              content()
            ) : (
              <p role="status">Loading workspace…</p>
            )}
          </main>
        </div>
      </div>
    </AppContext.Provider>
  );
}
function Entry({ path }: { path: string[] }) {
  const session = useLoad<User>("/session"),
    access = useLoad<Access>(session.data ? "/workspaces" : null);
  useEffect(() => {
    if (session.error instanceof ApiError && session.error.status === 401)
      location.replace(
        "/login?return=" + encodeURIComponent(location.pathname),
      );
  }, [session.error]);
  return (
    <Loaded state={session}>
      {(user) => (
        <Loaded state={access}>
          {(data) => {
            if (!path.length || path[0] === "new-workspace")
              return <Pick user={user} access={data} create={!!path.length} />;
            const ws = data.items.find((w) => w.slug === path[1]);
            if (!ws || path[0] !== "w")
              return (
                <main className="entry">
                  <Head title="Workspace unavailable" />
                  <ButtonLink href="/">Your workspaces</ButtonLink>
                </main>
              );
            return (
              <StaffApp
                key={ws.id}
                user={user}
                access={data}
                ws={ws}
                path={path}
              />
            );
          }}
        </Loaded>
      )}
    </Loaded>
  );
}
export function WorkspaceApp({ path }: { path: string[] }) {
  useDirtyGuard();
  if (path[0] === "login") return <Login />;
  if (path[0] === "portal" && path[1]) return <Portal path={path} />;
  return <Entry path={path} />;
}
