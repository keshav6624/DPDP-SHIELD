"use client";
import { api, words } from "../lib/client";
import {
  ButtonLink,
  Field,
  Form,
  Head,
  List,
  Loaded,
  MemberSelect,
  Meta,
  Options,
  Section,
  Tag,
  text,
  useApp,
  useLoad,
} from "./common";
export const kinds = [
  "access",
  "correction",
  "erasure",
  "grievance",
  "nomination",
];
export interface Right {
  id: string;
  reference: string;
  kind: string;
  received_at: string;
  target_at: string;
  status: string;
  owner: string | null;
  revision: number;
  assignee_id: string | null;
  verified_at: string | null;
  details?: string;
  internal_note?: string;
  response?: string;
  evidence?: string;
  specialist_review: boolean;
  customer_reference?: string;
}
const statuses: Record<string, string[]> = {
  received: ["received", "verifying", "withdrawn"],
  verifying: ["verifying", "in_review", "withdrawn"],
  in_review: ["in_review", "completed", "declined", "withdrawn"],
};
export function IntakeFields({ offline = false }: { offline?: boolean }) {
  return (
    <>
      {offline && (
        <Field
          label="Verified customer reference (optional)"
          hint="Leave blank to create a separate offline record."
        >
          <input name="customer_reference" maxLength={80} />
        </Field>
      )}
      <Field label="Request type">
        <select name="kind">
          <Options values={kinds} />
        </select>
      </Field>
      <Field
        label="Request details"
        hint="Describe the action needed. Keep identity documents and sensitive delivery details out of this form."
      >
        <textarea name="details" minLength={4} maxLength={2000} required />
      </Field>
      <label className="check">
        <input type="checkbox" name="specialist_review" />
        Involves a child or a representative
      </label>
    </>
  );
}
export const intakeBody = (f: FormData) => ({
  kind: text(f, "kind"),
  details: text(f, "details"),
  specialist_review: f.has("specialist_review"),
});
export function RightsPage({ id }: { id?: string }) {
  const { base, home, edit, date, members } = useApp();
  const state = useLoad<Right>(
    id && id !== "new" ? base + "/requests/" + id : null,
  );
  if (!id)
    return (
      <>
        <Head
          title="Requests"
          action={
            edit && (
              <ButtonLink href={home + "/requests/new"}>New request</ButtonLink>
            )
          }
        />
        <List<Right>
          endpoint={base + "/requests"}
          filters={{
            reference: "text",
            status: [
              "open",
              "received",
              "verifying",
              "in_review",
              "completed",
              "declined",
              "withdrawn",
            ],
            assignee: members
              .filter((m) => m.role !== "reviewer")
              .map((m) => ({ value: m.id, label: m.display_name })),
          }}
          personal={["reference"]}
          mobileHidden={["Type", "Received", "Owner"]}
          headers={[
            "Reference",
            "Type",
            "Received",
            "Target date",
            "Owner",
            "Status",
          ]}
          row={(r) => [
            <a href={home + "/requests/" + r.id}>{r.reference}</a>,
            words(r.kind),
            date(r.received_at),
            date(r.target_at),
            r.owner || "Unassigned",
            <Tag value={r.status} />,
          ]}
        />
      </>
    );
  if (id === "new")
    return edit ? (
      <>
        <Head title="New offline request" />
        <Form
          label="Record request"
          save={(f, k) =>
            api(
              base + "/requests",
              "POST",
              {
                ...intakeBody(f),
                customer_reference: text(f, "customer_reference") || null,
              },
              undefined,
              k,
            )
          }
          after={(r) => location.assign(home + "/requests/" + (r as Right).id)}
        >
          <IntakeFields offline />
        </Form>
      </>
    ) : (
      <Head title="Permission required" />
    );
  return (
    <Loaded state={state}>
      {(r) => (
        <>
          <Head title={r.reference} action={<Tag value={r.status} />} />
          <Meta
            items={[
              ["Request type", words(r.kind)],
              ["Received", date(r.received_at, true)],
              ["Internal target", date(r.target_at)],
              [
                "Verification",
                r.verified_at ? date(r.verified_at, true) : "Pending",
              ],
            ]}
          />
          {r.specialist_review && (
            <p className="note">Specialist authority review required.</p>
          )}
          {edit && (
            <Section title="Request details">
              <small>Customer {r.customer_reference}</small>
              <p className="pre">{r.details}</p>
            </Section>
          )}
          {edit && statuses[r.status] ? (
            <Section title="Handle request">
              <Form
                save={(f) =>
                  api(
                    base + "/requests/" + id,
                    "PATCH",
                    {
                      assignee_id: text(f, "assignee_id") || null,
                      status: text(f, "status"),
                      target_at: text(f, "target_at"),
                      identity_and_authority_verified: f.has("verify"),
                      specialist_authority_verified: f.has("specialist"),
                      internal_note: text(f, "internal_note"),
                      response: text(f, "response"),
                      evidence: text(f, "evidence"),
                    },
                    r.revision,
                  )
                }
              >
                <Field label="Assigned operator">
                  <MemberSelect value={r.assignee_id} />
                </Field>
                <Field label="Internal target date">
                  <input
                    name="target_at"
                    type="date"
                    defaultValue={r.target_at}
                    required
                  />
                </Field>
                <Field label="Status">
                  <select name="status" defaultValue={r.status}>
                    <Options values={statuses[r.status]} />
                  </select>
                </Field>
                {r.status === "verifying" && !r.verified_at && (
                  <>
                    <label className="check">
                      <input type="checkbox" name="verify" />I verified identity
                      and authority through a trusted channel
                    </label>
                    {r.specialist_review && (
                      <label className="check">
                        <input type="checkbox" name="specialist" />
                        Specialist authority check completed
                      </label>
                    )}
                  </>
                )}
                <Field
                  label="Internal note"
                  hint="Private to staff. Record the reason when declining."
                >
                  <textarea
                    name="internal_note"
                    defaultValue={r.internal_note || ""}
                    maxLength={2000}
                  />
                </Field>
                <Field
                  label="Customer response"
                  hint="Visible in the portal. Deliver sensitive material through a verified channel."
                >
                  <textarea
                    name="response"
                    defaultValue={r.response || ""}
                    maxLength={2000}
                  />
                </Field>
                <Field label="Action evidence reference">
                  <input
                    name="evidence"
                    defaultValue={r.evidence || ""}
                    maxLength={150}
                  />
                </Field>
              </Form>
            </Section>
          ) : (
            edit && (
              <Section title="Resolution">
                <Meta
                  items={[
                    ["Customer response", r.response],
                    ["Internal note", r.internal_note],
                    ["Action evidence", r.evidence],
                  ]}
                />
              </Section>
            )
          )}
        </>
      )}
    </Loaded>
  );
}
interface Notification {
  id: string;
  audience: string;
  revision: number;
  applicability: string;
  rationale?: string;
  target_at?: string;
  sent_at?: string;
  evidence?: string;
}
interface Incident {
  id: string;
  reference: string;
  exercise: boolean;
  awareness_at: string;
  scope?: string;
  owner: string;
  owner_id: string;
  status: string;
  containment?: string;
  notifications: Notification[];
  revision: number;
}
function localValue(time?: string) {
  if (!time) return "";
  const d = new Date(time);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function timeValue(f: FormData, key: string) {
  return text(f, key) ? new Date(text(f, key)).toISOString() : null;
}
export function IncidentPage({ id }: { id?: string }) {
  const { base, home, date, edit } = useApp(),
    state = useLoad<Incident>(
      id && id !== "new" ? base + "/incidents/" + id : null,
    );
  if (!id)
    return (
      <>
        <Head
          title="Incidents"
          action={
            edit && (
              <ButtonLink href={home + "/incidents/new"}>
                New incident
              </ButtonLink>
            )
          }
        />
        <List<Incident>
          endpoint={base + "/incidents"}
          filters={{ status: ["active", "open", "contained", "closed"] }}
          mobileHidden={["Awareness", "Owner"]}
          headers={["Reference", "Record type", "Awareness", "Owner", "Status"]}
          row={(r) => [
            <a href={home + "/incidents/" + r.id}>{r.reference}</a>,
            r.exercise ? "Exercise" : "Incident",
            date(r.awareness_at, true),
            r.owner,
            <Tag value={r.status} />,
          ]}
        />
      </>
    );
  if (id === "new")
    return edit ? (
      <>
        <Head title="New incident" />
        <Form
          label="Record incident"
          save={(f, k) =>
            api(
              base + "/incidents",
              "POST",
              {
                owner_id: text(f, "owner_id"),
                awareness_at: timeValue(f, "awareness_at"),
                scope: text(f, "scope"),
                exercise: f.has("exercise"),
              },
              undefined,
              k,
            )
          }
          after={(r) =>
            location.assign(home + "/incidents/" + (r as Incident).id)
          }
        >
          <Field label="Awareness time (your local time)">
            <input
              name="awareness_at"
              type="datetime-local"
              required
              defaultValue={localValue(new Date().toISOString())}
            />
          </Field>
          <Field label="Owner">
            <MemberSelect name="owner_id" required />
          </Field>
          <Field label="Scope summary">
            <textarea name="scope" minLength={4} maxLength={800} required />
          </Field>
          <label className="check">
            <input name="exercise" type="checkbox" />
            This is an incident response exercise
          </label>
        </Form>
      </>
    ) : (
      <Head title="Permission required" />
    );
  return (
    <Loaded state={state}>
      {(r) => (
        <>
          <Head title={r.reference} action={<Tag value={r.status} />} />
          <Meta
            items={[
              ["Record type", r.exercise ? "Exercise" : "Incident"],
              ["Awareness", date(r.awareness_at, true)],
              ["Status", words(r.status)],
            ]}
          />
          {r.scope && <p className="pre">{r.scope}</p>}
          <Section title="Containment">
            {edit && r.status !== "closed" ? (
              <Form
                save={(f) =>
                  api(
                    base + "/incidents/" + id,
                    "PATCH",
                    {
                      owner_id: text(f, "owner_id"),
                      status: text(f, "status"),
                      containment: text(f, "containment"),
                    },
                    r.revision,
                  )
                }
              >
                <Field label="Owner">
                  <MemberSelect name="owner_id" value={r.owner_id} required />
                </Field>
                <Field label="Status">
                  <select name="status" defaultValue={r.status}>
                    <Options
                      values={
                        r.status === "open"
                          ? ["open", "contained"]
                          : ["contained", "closed"]
                      }
                    />
                  </select>
                </Field>
                <Field label="Containment actions">
                  <textarea
                    name="containment"
                    defaultValue={r.containment || ""}
                    maxLength={800}
                  />
                </Field>
              </Form>
            ) : (
              <p>{r.containment || words(r.status)}</p>
            )}
          </Section>
          <Section title="Notification decisions">
            {r.notifications.map((n) => (
              <details className="rowform" key={n.id}>
                <summary>
                  {n.audience === "board"
                    ? "Data Protection Board"
                    : "Affected people"}{" "}
                  · <Tag value={n.applicability} />
                </summary>
                <Meta
                  items={[
                    ["Internal target", date(n.target_at, true)],
                    ["Recorded sent time", date(n.sent_at, true)],
                    ["Delivery evidence", n.evidence],
                  ]}
                />
                {edit && r.status !== "closed" ? (
                  <Form
                    label="Save decision"
                    save={(f) =>
                      api(
                        base +
                          "/incidents/" +
                          id +
                          "/notifications/" +
                          n.audience,
                        "PUT",
                        {
                          applicability: text(f, "applicability"),
                          rationale: text(f, "rationale"),
                          target_at: timeValue(f, "target_at"),
                          sent_at: timeValue(f, "sent_at"),
                          evidence: text(f, "evidence"),
                        },
                        n.revision,
                      )
                    }
                  >
                    <Field label="Applicability">
                      <select
                        name="applicability"
                        defaultValue={
                          n.applicability === "undecided" ? "" : n.applicability
                        }
                        required
                      >
                        <option value="">Select decision</option>
                        <Options values={["required", "not_applicable"]} />
                      </select>
                    </Field>
                    <Field label="Decision rationale">
                      <textarea
                        name="rationale"
                        defaultValue={n.rationale || ""}
                        required
                        minLength={3}
                        maxLength={500}
                      />
                    </Field>
                    <Field label="Internal target (your local time)">
                      <input
                        type="datetime-local"
                        name="target_at"
                        defaultValue={localValue(n.target_at)}
                      />
                    </Field>
                    <Field label="Actually sent (your local time)">
                      <input
                        type="datetime-local"
                        name="sent_at"
                        defaultValue={localValue(n.sent_at)}
                      />
                    </Field>
                    <Field label="Delivery evidence reference">
                      <input
                        name="evidence"
                        defaultValue={n.evidence || ""}
                        maxLength={150}
                      />
                    </Field>
                  </Form>
                ) : (
                  n.rationale && <p>{n.rationale}</p>
                )}
              </details>
            ))}
          </Section>
        </>
      )}
    </Loaded>
  );
}
