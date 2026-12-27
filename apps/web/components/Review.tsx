"use client";
import { useState } from "react";
import { api, Member, today, words } from "../lib/client";
import {
  Field,
  Form,
  Grid,
  Head,
  List,
  Loaded,
  Options,
  Section,
  Tag,
  roles,
  text,
  useApp,
  useLoad,
} from "./common";
interface RequestRow {
  id: string;
  reference: string;
  kind: string;
  target_at: string;
  status: string;
}
interface Event {
  id: string;
  actor: string;
  action: string;
  resource_type: string;
  resource_id: string;
  occurred_at: string;
  change: string | null;
}
interface Summary {
  open_requests: number;
  unresolved_findings: number;
  active_incidents: number;
  requests: RequestRow[];
  activity: Event[];
  is_empty: boolean;
}
const resources: Record<string, string> = {
  requests: "requests",
  scans: "scans",
  incidents: "incidents",
  notices: "notices",
};
export function Overview() {
  const { base, home, date, edit, review, owner } = useApp(),
    state = useLoad<Summary>(base + "/overview");
  return (
    <>
      <Head title="Overview" />
      <Loaded state={state}>
        {(r) => (
          <>
            <div className="summary">
              {(
                [
                  ["Open requests", r.open_requests, "requests?status=open"],
                  [
                    "Unresolved findings",
                    r.unresolved_findings,
                    "scans?status=open",
                  ],
                  [
                    "Active incidents",
                    r.active_incidents,
                    "incidents?status=active",
                  ],
                ] as const
              ).map(([label, count, url]) => (
                <a key={label} href={home + "/" + url}>
                  <b>{count}</b>
                  {label}
                </a>
              ))}
            </div>
            {r.is_empty && edit && (
              <Section title="Set up your workspace">
                <ol className="setup">
                  {owner && (
                    <li>
                      <a href={home + "/settings"}>Add your privacy team</a>
                    </li>
                  )}
                  <li>
                    <a href={home + "/notices/new"}>Draft a privacy notice</a>
                  </li>
                  <li>
                    <a href={home + "/scans/new"}>Scan your first CSV</a>
                  </li>
                </ol>
              </Section>
            )}
            <Section
              title="Requests needing attention"
              action={
                <a href={home + "/requests?status=open"}>View requests</a>
              }
            >
              <Grid
                mobileHidden={["Type"]}
                headers={["Reference", "Type", "Target date", "Status"]}
                rows={r.requests.map((x) => [
                  <a href={home + "/requests/" + x.id}>{x.reference}</a>,
                  words(x.kind),
                  date(x.target_at),
                  <Tag value={x.status} />,
                ])}
                empty="No open requests."
              />
            </Section>
            <Section
              title="Recent activity"
              action={review && <a href={home + "/audit"}>View audit log</a>}
            >
              {r.activity.length ? (
                <ul className="timeline">
                  {r.activity.map((x) => (
                    <li key={x.id}>
                      {resources[x.resource_type] ? (
                        <a
                          href={
                            home +
                            "/" +
                            resources[x.resource_type] +
                            "/" +
                            x.resource_id
                          }
                        >
                          {words(x.action)}
                        </a>
                      ) : (
                        words(x.action)
                      )}
                      <time>{date(x.occurred_at, true)}</time>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No activity recorded.</p>
              )}
            </Section>
          </>
        )}
      </Loaded>
    </>
  );
}
export function Audit() {
  const { base, home, date, members } = useApp();
  return (
    <>
      <Head title="Audit log" />
      <List<Event>
        endpoint={base + "/audit"}
        filters={{
          actor: members.map((m) => ({
            value: m.user_id,
            label: m.display_name,
          })),
          action: "text",
          record: "text",
          from: "date",
          to: "date",
        }}
        personal={["actor"]}
        headers={["Date and time", "Actor", "Action", "Record", "State change"]}
        row={(r) => [
          date(r.occurred_at, true),
          r.actor,
          words(r.action),
          resources[r.resource_type] ? (
            <a
              href={
                home + "/" + resources[r.resource_type] + "/" + r.resource_id
              }
            >
              {words(r.resource_type)} · {r.resource_id.slice(0, 8)}
            </a>
          ) : (
            words(r.resource_type) + " · " + r.resource_id.slice(0, 8)
          ),
          r.change ? words(r.change) : "—",
        ]}
      />
    </>
  );
}
export function Settings() {
  const { ws, base, members } = useApp();
  return (
    <>
      <Head title="Settings" />
      <Section title="Workspace preferences">
        <Form
          save={(f) =>
            api(
              base + "/settings",
              "PATCH",
              {
                timezone: text(f, "timezone"),
                target_days: Number(f.get("target_days")),
              },
              ws.revision,
            )
          }
        >
          <Field label="Timezone">
            <input name="timezone" defaultValue={ws.timezone} required />
          </Field>
          <Field
            label="Internal request target (days)"
            hint="Used for newly received requests."
          >
            <input
              name="target_days"
              type="number"
              min={1}
              max={365}
              defaultValue={ws.target_days}
              required
            />
          </Field>
        </Form>
      </Section>
      <Section title="Team members">
        {members.map((m) => (
          <details className="rowform" key={m.id}>
            <summary>
              {m.display_name} · {words(m.role)} ·{" "}
              {m.active ? "Active" : "Inactive"}
            </summary>
            <Form
              save={(f) =>
                api(
                  base + "/members/" + m.id,
                  "PATCH",
                  { role: text(f, "role"), active: f.has("active") },
                  m.revision,
                )
              }
            >
              <Field label="Role">
                <select name="role" defaultValue={m.role}>
                  <Options values={roles} />
                </select>
              </Field>
              <label className="check">
                <input
                  name="active"
                  type="checkbox"
                  defaultChecked={m.active}
                />
                Active membership
              </label>
            </Form>
          </details>
        ))}
      </Section>
      <Section title="Add a verified member">
        <Form
          label="Add member"
          save={(f, k) =>
            api<Member>(
              base + "/members",
              "POST",
              { user_id: text(f, "user_id"), role: text(f, "role") },
              undefined,
              k,
            )
          }
        >
          <Field
            label="Verified user ID"
            hint="The user can copy this ID from their account menu."
          >
            <input name="user_id" required />
          </Field>
          <Field label="Role">
            <select name="role" defaultValue="operator">
              <Options values={roles} />
            </select>
          </Field>
        </Form>
      </Section>
      <Section title="Offline customer bindings">
        <List<{
          id: string;
          reference: string;
          revision: number;
          review_required: boolean;
        }>
          endpoint={base + "/customers/unbound"}
          headers={["Customer reference", "Case", "Verified binding"]}
          empty="No offline customers awaiting binding."
          row={(c) => [
            c.reference,
            c.review_required ? "Specialist review" : "Adult customer",
            <details>
              <summary>Bind account</summary>
              <Form
                quiet
                label="Bind verified user"
                save={(f) =>
                  api(
                    base + "/customers/" + c.id + "/binding",
                    "PATCH",
                    {
                      user_id: text(f, "user_id"),
                      verified_identity_and_authority: f.has("verified"),
                    },
                    c.revision,
                  )
                }
              >
                <Field label="Verified user ID">
                  <input name="user_id" required />
                </Field>
                <label className="check">
                  <input type="checkbox" name="verified" required />I verified
                  identity and authority through a trusted channel
                </label>
              </Form>
            </details>,
          ]}
        />
      </Section>
    </>
  );
}
interface Check {
  key: string;
  revision: number;
  evidence_id: string | null;
  documented: boolean;
  confirmed_at: string | null;
  confirmed_by: string | null;
  evidence_revision: number | null;
  current: boolean;
  choices: { id: string; reference: string; revision: number }[];
}
const labels: Record<string, string> = {
  published_notice: "Published notice",
  withdrawal_test: "Tested withdrawal flow",
  rights_workflow: "Tested rights workflow",
  reviewed_scan: "Reviewed scan",
  incident_exercise: "Incident response exercise",
};
export function Readiness() {
  const { base, review, date } = useApp();
  const state = useLoad<{ items: Check[] }>(base + "/readiness");
  return (
    <>
      <Head title="Readiness" />
      <Loaded state={state}>
        {(r) => (
          <>
            <h2>
              {r.items.filter((c) => c.documented).length} of 5 checks
              documented
            </h2>
            <p className="muted">
              Confirm current evidence for each internal preparation check.
            </p>
            {r.items.map((c) => (
              <details key={c.key} className="rowform">
                <summary>
                  {labels[c.key]} ·{" "}
                  <Tag
                    value={
                      c.documented
                        ? "confirmed"
                        : c.evidence_id
                          ? "needs_review"
                          : "open"
                    }
                  />
                </summary>
                {c.evidence_id && (
                  <p>
                    Linked evidence ·{" "}
                    {c.choices.find((x) => x.id === c.evidence_id)?.reference ||
                      c.evidence_id}{" "}
                    · Revision {c.evidence_revision}
                    {c.confirmed_at
                      ? " · Last confirmed " + date(c.confirmed_at)
                      : ""}
                  </p>
                )}
                {c.choices.length ? (
                  <Form
                    label={review ? "Confirm evidence" : "Link evidence"}
                    save={(f) =>
                      api(
                        base + "/readiness/" + c.key,
                        "PUT",
                        {
                          evidence_id: text(f, "evidence_id"),
                          confirm: review,
                        },
                        c.revision,
                      )
                    }
                  >
                    <Field label="Evidence record">
                      <select
                        name="evidence_id"
                        defaultValue={c.current ? c.evidence_id || "" : ""}
                        required
                      >
                        <option value="">Select a record</option>
                        {c.choices.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.reference} · Revision {x.revision}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </Form>
                ) : (
                  <p>No eligible evidence yet.</p>
                )}
              </details>
            ))}
          </>
        )}
      </Loaded>
    </>
  );
}
export function Reports() {
  const { base, ws } = useApp();
  const day = today(ws.timezone),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  return (
    <>
      <Head title="Reports" />
      <Section title="Activity report">
        <p className="muted">
          Download activity totals for the selected workspace dates, with
          current outstanding actions and evidence references.
        </p>
        <form
          className="editor"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setErr("");
            const f = new FormData(e.currentTarget);
            try {
              const res = await fetch(
                "/api/v1" +
                  base +
                  "/reports.pdf?" +
                  new URLSearchParams({
                    from: text(f, "from"),
                    to: text(f, "to"),
                  }),
                { cache: "no-store" },
              );
              if (!res.ok) throw Error((await res.json()).message);
              const url = URL.createObjectURL(await res.blob());
              const a = document.createElement("a");
              a.href = url;
              a.download = "dpdp-activity.pdf";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 2000);
            } catch (x) {
              setErr((x as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="From">
            <input
              type="date"
              name="from"
              defaultValue={day.slice(0, 8) + "01"}
              required
            />
          </Field>
          <Field label="Through">
            <input type="date" name="to" defaultValue={day} required />
          </Field>
          <small>Inclusive dates · {ws.timezone}</small>
          {err && <p role="alert">{err}</p>}
          <button className="primary" disabled={busy}>
            {busy ? "Generating…" : "Download PDF"}
          </button>
        </form>
      </Section>
    </>
  );
}
