"use client";
import { useState } from "react";
import { api, ApiError, dateText, User, words } from "../lib/client";
import {
  ButtonLink,
  ErrorBox,
  Field,
  Form,
  Head,
  List,
  Loaded,
  Meta,
  Section,
  Tag,
  useLoad,
} from "./common";
import type { Notice, Event } from "./Notices";
import { IntakeFields, intakeBody, Right } from "./Operations";
import { Logout } from "./WorkspaceApp";
interface Published {
  business: string;
  languages: string[];
  notice: Notice | null;
}
interface Decisions {
  current: Event[];
  review_required: boolean;
}
function Permissions({ base, n }: { base: string; n: Notice | null }) {
  const state = useLoad<Decisions>(base + "/decisions");
  const [receipt, setReceipt] = useState("");
  const decided = (r: unknown) => {
    const event = r as Event;
    setReceipt(
      words(event.action) +
        " recorded · " +
        event.receipt +
        " · " +
        dateText(event.occurred_at, undefined, true),
    );
    state.retry();
  };
  return (
    <>
      <div role="status">{receipt && <p className="note">{receipt}</p>}</div>
      <Loaded state={state}>
        {(d) => (
          <>
            {d.review_required && (
              <p className="note">
                This case requires specialist review. You can still withdraw a
                current grant.
              </p>
            )}
            {n && !d.review_required && (
              <Section title="Decide by purpose">
                {n.purposes.map((p) => {
                  const current = d.current.find((e) => e.purpose_id === p.id);
                  return (
                    <div className="rowform" key={p.id}>
                      <h3>{p.description}</h3>
                      <p className="muted">{p.categories}</p>
                      {current?.action !== "grant" && (
                        <Form
                          quiet
                          label="Record decision"
                          save={(f, k) =>
                            api(
                              base + "/decisions",
                              "POST",
                              {
                                notice_id: n.id,
                                purpose_id: p.id,
                                action: f.get("action"),
                              },
                              undefined,
                              k,
                            )
                          }
                          after={decided}
                        >
                          <fieldset>
                            <legend className="visually-hidden">
                              Decision for {p.description}
                            </legend>
                            <label className="check">
                              <input
                                type="radio"
                                name="action"
                                value="grant"
                                required
                              />
                              Grant permission
                            </label>
                            <label className="check">
                              <input
                                type="radio"
                                name="action"
                                value="refuse"
                                required
                                disabled={current?.action === "refuse"}
                              />
                              Refuse permission
                            </label>
                          </fieldset>
                        </Form>
                      )}
                      {current && (
                        <small>Latest decision · {words(current.action)}</small>
                      )}
                    </div>
                  );
                })}
              </Section>
            )}
            <Section title="Current grants">
              {d.current.filter((e) => e.action === "grant").length ? (
                d.current
                  .filter((e) => e.action === "grant")
                  .map((e) => (
                    <div key={e.id} className="rowform">
                      <b>{e.description}</b>
                      <p>
                        Notice v{e.version} · {e.receipt}
                      </p>
                      <Form
                        quiet
                        label="Withdraw"
                        save={(_, k) =>
                          api(
                            base + "/decisions",
                            "POST",
                            {
                              notice_id: e.notice_id,
                              purpose_id: e.purpose_id,
                              action: "withdraw",
                            },
                            undefined,
                            k,
                          )
                        }
                        after={decided}
                      />
                    </div>
                  ))
              ) : (
                <p>No current grants.</p>
              )}
            </Section>
            <Section title="Decision receipts">
              <List<Event>
                key={receipt}
                endpoint={base + "/decisions"}
                headers={[
                  "Receipt",
                  "Purpose",
                  "Decision",
                  "Recorded",
                  "Follow-up",
                ]}
                row={(e) => [
                  e.receipt,
                  e.description,
                  <Tag value={e.action} />,
                  dateText(e.occurred_at, undefined, true),
                  e.follow_up_status ? words(e.follow_up_status) : "—",
                ]}
              />
            </Section>
          </>
        )}
      </Loaded>
    </>
  );
}
function PortalRights({
  base,
  home,
  refId,
}: {
  base: string;
  home: string;
  refId?: string;
}) {
  const state = useLoad<Right>(
    refId && refId !== "new" ? base + "/requests/" + refId : null,
  );
  if (refId === "new")
    return (
      <>
        <Head title="Submit a request" />
        <Form
          label="Submit request"
          save={(f, k) =>
            api(base + "/requests", "POST", intakeBody(f), undefined, k)
          }
          after={(r) =>
            location.assign(home + "/requests/" + (r as Right).reference)
          }
        >
          <IntakeFields />
        </Form>
      </>
    );
  if (refId)
    return (
      <Loaded state={state}>
        {(r) => (
          <>
            <Head title={r.reference} action={<Tag value={r.status} />} />
            <Meta
              items={[
                ["Type", words(r.kind)],
                ["Received", dateText(r.received_at)],
                ["Internal target", dateText(r.target_at)],
              ]}
            />
            <Section title="Business response">
              <p className="pre">{r.response || "No response recorded yet."}</p>
            </Section>
            {!["completed", "declined", "withdrawn"].includes(r.status) && (
              <Form
                label="Withdraw request"
                save={(_, k) =>
                  api(
                    base + "/requests/" + r.reference + "/withdraw",
                    "POST",
                    {},
                    r.revision,
                    k,
                  )
                }
              />
            )}
          </>
        )}
      </Loaded>
    );
  return (
    <>
      <Head
        title="Your requests"
        action={
          <ButtonLink href={home + "/requests/new"}>New request</ButtonLink>
        }
      />
      <List<Right>
        endpoint={base + "/requests"}
        mobileHidden={["Received"]}
        headers={["Reference", "Type", "Received", "Status"]}
        row={(r) => [
          <a href={home + "/requests/" + r.reference}>{r.reference}</a>,
          words(r.kind),
          dateText(r.received_at),
          <Tag value={r.status} />,
        ]}
      />
    </>
  );
}
export function Portal({ path }: { path: string[] }) {
  const home = "/portal/" + path[1],
    base = home,
    [lang, setLang] = useState("");
  const pub = useLoad<Published>(
    base + "/notice" + (lang ? "?language=" + lang : ""),
  );
  const session = useLoad<User>("/session"),
    requests = path[2] === "requests";
  const login =
    "/login?return=" +
    encodeURIComponent(
      path.map(encodeURIComponent).join("/").replace(/^/, "/"),
    );
  return (
    <main className="portal">
      <a className="skip" href="#portal-main">
        Skip to content
      </a>
      <nav aria-label="Customer portal">
        <a className="brand" href={home}>
          DPDP Shield
        </a>
        <a href={home} aria-current={!requests ? "page" : undefined}>
          Notice &amp; permissions
        </a>
        <a
          href={home + "/requests"}
          aria-current={requests ? "page" : undefined}
        >
          Your requests
        </a>
        {session.data ? <Logout /> : <a href={login}>Sign in</a>}
      </nav>
      <div id="portal-main">
        <Loaded state={pub}>
          {(p) => (
            <>
              {requests ? (
                session.data ? (
                  <PortalRights home={home} base={base} refId={path[3]} />
                ) : (
                  <ButtonLink href={login}>Sign in to view requests</ButtonLink>
                )
              ) : (
                <>
                  <Head title={p.business} subtitle="Customer privacy portal" />
                  {p.languages.length > 1 && (
                    <Field label="Notice language">
                      <select
                        value={lang || p.notice?.language}
                        onChange={(e) => setLang(e.target.value)}
                      >
                        {p.languages.map((l) => (
                          <option key={l}>{l}</option>
                        ))}
                      </select>
                    </Field>
                  )}
                  {p.notice ? (
                    <Section title={"Privacy notice v" + p.notice.version}>
                      <p className="pre">{p.notice.body}</p>
                      <p>
                        <b>Contact</b> · {p.notice.contact}
                      </p>
                      <small>Published {dateText(p.notice.published_at)}</small>
                    </Section>
                  ) : (
                    <p>No published notice is available.</p>
                  )}
                  {session.data ? (
                    <Permissions base={base} n={p.notice} />
                  ) : session.error instanceof ApiError &&
                    session.error.status === 401 ? (
                    <p>
                      <ButtonLink href={login}>
                        Sign in to manage permissions
                      </ButtonLink>
                    </p>
                  ) : session.error ? (
                    <ErrorBox error={session.error} retry={session.retry} />
                  ) : (
                    <p role="status">Loading account…</p>
                  )}
                </>
              )}
            </>
          )}
        </Loaded>
      </div>
    </main>
  );
}
