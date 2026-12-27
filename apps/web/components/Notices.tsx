"use client";
import { useState } from "react";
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
  Section,
  Tag,
  text,
  useApp,
  useLoad,
} from "./common";
export interface Purpose {
  id: string;
  key: string;
  description: string;
  categories: string;
}
interface Review {
  id: string;
  revision: number;
  check_key: string;
  outcome: string;
  rule_version: string;
  passage_start: number | null;
  passage_end: number | null;
}
export interface Notice {
  id: string;
  state: string;
  version: number;
  revision: number;
  body: string;
  language: string;
  contact: string;
  published_at: string | null;
  created_at: string;
  purposes: Purpose[];
  reviews: Review[];
}
export interface Event {
  id: string;
  receipt: string;
  purpose_id: string;
  notice_id: string;
  description: string;
  action: string;
  sequence: number;
  occurred_at: string;
  customer_reference: string;
  follow_up_status: string | null;
  follow_up_id: string | null;
  follow_up_revision: number;
  owner_id: string | null;
  version: number;
}
function Draft({ r, copy = false }: { r?: Notice; copy?: boolean }) {
  const { base, home } = useApp();
  const initial = r?.purposes.map((p, i) => ({ ...p, uid: i })) || [
    { key: "", description: "", categories: "", uid: 0 },
  ];
  const [purposes, setPurposes] = useState(initial);
  return (
    <Form
      label={r && !copy ? "Save draft changes" : "Create draft"}
      save={(f, k) =>
        api(
          base + "/notices" + (r && !copy ? "/" + r.id : ""),
          r && !copy ? "PATCH" : "POST",
          {
            body: text(f, "body"),
            contact: text(f, "contact"),
            language: text(f, "language"),
            purposes: purposes.map((p) => ({
              key: text(f, "key" + p.uid),
              description: text(f, "description" + p.uid),
              categories: text(f, "categories" + p.uid),
            })),
          },
          r && !copy ? r.revision : undefined,
          k,
        )
      }
      after={(result) =>
        location.assign(home + "/notices/" + (result as Notice).id)
      }
    >
      <Field label="Language code">
        <input
          name="language"
          defaultValue={r?.language || "en"}
          pattern="[a-z]{2}(-[A-Z]{2})?"
          required
        />
      </Field>
      <Field label="Organization contact">
        <input
          name="contact"
          defaultValue={r?.contact}
          maxLength={250}
          required
        />
      </Field>
      <Field
        label="Notice text"
        hint="Describe data categories, purposes, withdrawal, individual rights, grievance and complaint instructions."
      >
        <textarea
          name="body"
          rows={9}
          defaultValue={r?.body}
          minLength={20}
          maxLength={24000}
          required
        />
      </Field>
      {purposes.map((p, i) => (
        <fieldset className="subform" key={p.uid}>
          <legend>Purpose {i + 1}</legend>
          <Field
            label="Stable purpose key"
            hint="Use a new key if the meaning or data categories change."
          >
            <input
              name={"key" + p.uid}
              defaultValue={p.key}
              pattern="[a-z][a-z0-9_\-]{1,49}"
              required
            />
          </Field>
          <Field label="Purpose wording">
            <input
              name={"description" + p.uid}
              defaultValue={p.description}
              minLength={4}
              maxLength={300}
              required
            />
          </Field>
          <Field label="Data categories">
            <input
              name={"categories" + p.uid}
              defaultValue={p.categories}
              required
            />
          </Field>
          {purposes.length > 1 && (
            <button
              type="button"
              onClick={() =>
                setPurposes((prev) => prev.filter((x) => x.uid !== p.uid))
              }
            >
              Remove purpose
            </button>
          )}
        </fieldset>
      ))}
      {purposes.length < 25 && (
        <button
          type="button"
          onClick={() =>
            setPurposes((prev) => [
              ...prev,
              {
                key: "",
                description: "",
                categories: "",
                uid: Math.max(...prev.map((p) => p.uid)) + 1,
              },
            ])
          }
        >
          Add purpose
        </button>
      )}
    </Form>
  );
}
export function NoticePage({ id }: { id?: string }) {
  const { base, home, edit, owner, review, date } = useApp(),
    state = useLoad<Notice>(
      id && id !== "new" ? base + "/notices/" + id : null,
    );
  if (!id)
    return (
      <>
        <Head
          title="Notices"
          action={
            edit && (
              <ButtonLink href={home + "/notices/new"}>New draft</ButtonLink>
            )
          }
        />
        <List<Notice>
          endpoint={base + "/notices"}
          filters={{ state: ["draft", "published", "superseded"] }}
          mobileHidden={["Language", "Created", "Published"]}
          headers={["Notice", "Language", "Status", "Created", "Published"]}
          row={(r) => [
            <a href={home + "/notices/" + r.id}>Privacy notice v{r.version}</a>,
            r.language,
            <Tag value={r.state} />,
            date(r.created_at),
            date(r.published_at),
          ]}
        />
      </>
    );
  if (id === "new")
    return edit ? (
      <>
        <Head title="New notice" />
        <Draft />
      </>
    ) : (
      <Head title="Permission required" />
    );
  return (
    <Loaded state={state}>
      {(r) => (
        <>
          <Head
            title={"Privacy notice v" + r.version}
            action={<Tag value={r.state} />}
          />
          <Meta
            items={[
              ["Language", r.language],
              ["Organization contact", r.contact],
              ["Revision", r.revision],
              ["Published", date(r.published_at)],
            ]}
          />
          <Section title="Notice wording and purposes">
            <p className="pre">{r.body}</p>
            {r.purposes.map((p) => (
              <p key={p.key}>
                <b>{p.description}</b> · {p.categories}
              </p>
            ))}
          </Section>
          <Section title="Notice review">
            <p className="muted">
              Local English-language checks locate passages for human review.
            </p>
            {r.reviews.map((check) => (
              <div className="rowform" key={check.id}>
                <h3>
                  {words(check.check_key)} · <Tag value={check.outcome} />
                </h3>
                <p>
                  {check.passage_start === null
                    ? "Could not locate a matching passage."
                    : "“" +
                      Array.from(r.body)
                        .slice(
                          check.passage_start,
                          check.passage_end ?? undefined,
                        )
                        .join("") +
                      "”"}{" "}
                  <small> · {check.rule_version}</small>
                </p>
                {review && r.state === "draft" && (
                  <Form
                    quiet
                    label="Record outcome"
                    save={(f) =>
                      api(
                        base + "/reviews/" + check.id,
                        "PATCH",
                        { outcome: text(f, "outcome") },
                        check.revision,
                      )
                    }
                  >
                    <Field label="Review outcome">
                      <select
                        name="outcome"
                        required
                        defaultValue={
                          check.outcome === "pending" ? "" : check.outcome
                        }
                      >
                        <option value="">Select outcome</option>
                        <option value="accepted">Accepted after review</option>
                        <option value="needs_changes">Needs changes</option>
                      </select>
                    </Field>
                  </Form>
                )}
              </div>
            ))}
            {r.state === "draft" && !r.reviews.length && (
              <Form
                label="Run local checks"
                save={(_, k) =>
                  api(
                    base + "/notices/" + id + "/review",
                    "POST",
                    {},
                    r.revision,
                    k,
                  )
                }
              />
            )}
            {owner &&
              r.state === "draft" &&
              r.reviews.length === 6 &&
              r.reviews.every((x) => x.outcome === "accepted") && (
                <Form
                  label="Publish notice"
                  save={(_, k) =>
                    api(
                      base + "/notices/" + id + "/publish",
                      "POST",
                      {},
                      r.revision,
                      k,
                    )
                  }
                />
              )}
          </Section>
          {edit && (
            <details className="rowform">
              <summary>
                {r.state === "draft"
                  ? "Edit draft"
                  : "Create a new draft from this version"}
              </summary>
              <Draft r={r} copy={r.state !== "draft"} />
            </details>
          )}
        </>
      )}
    </Loaded>
  );
}
export function ConsentList() {
  const { base, date, edit } = useApp();
  return (
    <>
      <Head title="Consents" />
      <List<Event>
        endpoint={base + "/consents"}
        filters={{
          action: ["grant", "refuse", "withdraw"],
          status: ["pending", "completed"],
        }}
        headers={[
          "Receipt",
          "Purpose",
          "Notice",
          "Decision",
          "Recorded",
          "Follow-up",
        ]}
        row={(e) => [
          e.receipt,
          e.description,
          "v" + e.version,
          <Tag value={e.action} />,
          date(e.occurred_at, true),
          e.follow_up_status ? (
            <>
              <Tag value={e.follow_up_status} />
              {edit && e.follow_up_status === "pending" && (
                <details>
                  <summary>Update follow-up</summary>
                  <Form
                    quiet
                    label="Save follow-up"
                    save={(f) =>
                      api(
                        base + "/follow-ups/" + e.follow_up_id,
                        "PATCH",
                        {
                          owner_id: text(f, "owner_id") || null,
                          status: text(f, "status"),
                          evidence: text(f, "evidence"),
                        },
                        e.follow_up_revision,
                      )
                    }
                  >
                    <Field label="Owner">
                      <MemberSelect name="owner_id" value={e.owner_id} />
                    </Field>
                    <Field label="Status">
                      <select name="status">
                        <option>pending</option>
                        <option>completed</option>
                      </select>
                    </Field>
                    <Field label="External action reference">
                      <input name="evidence" maxLength={150} />
                    </Field>
                  </Form>
                </details>
              )}
            </>
          ) : (
            "—"
          ),
        ]}
      />
    </>
  );
}
