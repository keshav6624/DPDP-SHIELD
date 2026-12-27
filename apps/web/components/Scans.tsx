"use client";
import { useEffect, useRef, useState } from "react";
import { api, words } from "../lib/client";
import {
  ButtonLink,
  dirty,
  Field,
  Form,
  Grid,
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
import type { Finding, Scan as Aggregate } from "../lib/api.generated";
interface Saved extends Finding {
  id: string;
  assignee_id: string | null;
  status: string;
  reason_code: string | null;
  revision: number;
}
interface Scan {
  id: string;
  reference: string;
  created_at: string;
  row_count: number;
  column_count: number;
  unresolved: number;
  detector_version: string;
  findings: Saved[];
}
const detector = (s: string) =>
  ({
    pan: "PAN",
    email: "Email",
    indian_mobile: "Indian mobile",
    aadhaar_like: "Aadhaar-like",
  })[s] || words(s);
function NewScan() {
  const { base, home } = useApp();
  const worker = useRef<Worker | null>(null),
    input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [result, setResult] = useState<Aggregate>(),
    [masks, setMasks] = useState<Record<string, string>>({});
  function clear() {
    worker.current?.terminate();
    worker.current = null;
    setBusy(false);
    setResult(undefined);
    setMessage("");
    if (input.current) input.current.value = "";
    dirty(false);
  }
  useEffect(
    () => () => {
      worker.current?.terminate();
    },
    [],
  );
  return (
    <>
      <Head title="New scan" />
      <Section title="Scan a CSV locally">
        <p className="muted">
          Choose a UTF-8 CSV with a header row. Limit 5 MiB, 10,000 data rows
          and 100 columns. Only candidate counts are saved when you select Save
          results.
        </p>
        <div className="editor">
          <Field label="CSV file">
            <input
              ref={input}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                worker.current?.terminate();
                setResult(undefined);
                setMessage("");
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) {
                  setMessage("The file exceeds 5 MiB.");
                  setBusy(false);
                  return;
                }
                dirty(true);
                setBusy(true);
                const w = new Worker("/scanner.worker.js");
                worker.current = w;
                w.onmessage = ({ data }) => {
                  w.terminate();
                  worker.current = null;
                  setBusy(false);
                  if (data.error) setMessage(data.error);
                  else {
                    setResult(data.result);
                    setMasks(data.masks);
                  }
                  if (input.current) input.current.value = "";
                };
                w.onerror = () => {
                  clear();
                  setMessage("The scanner could not read this file.");
                };
                w.postMessage(file);
              }}
            />
          </Field>
          {busy && (
            <>
              <p role="status">Processing locally…</p>
              <button onClick={clear}>Cancel scan</button>
            </>
          )}
          {message && <p role="alert">{message}</p>}
        </div>
      </Section>
      {result && (
        <Section title="Local results">
          <p role="status">
            {result.row_count.toLocaleString()} rows processed ·{" "}
            {result.column_count} columns
          </p>
          <Grid
            headers={["Column", "Candidate detector", "Count", "Masked format"]}
            rows={result.findings.map((f) => [
              f.column_index,
              detector(f.detector),
              f.match_count.toLocaleString(),
              masks[f.detector],
            ])}
            empty="No candidate matches."
          />
          <Form
            label="Save results"
            save={(_, k) => api(base + "/scans", "POST", result, undefined, k)}
            after={(r) => location.assign(home + "/scans/" + (r as Scan).id)}
          />
          <button onClick={clear}>Discard results</button>
        </Section>
      )}
    </>
  );
}
function Disposition({ f }: { f: Saved }) {
  const { base } = useApp();
  const [status, setStatus] = useState(f.status);
  const reasons: Record<string, string[]> = {
    open: ["reopened"],
    addressed: ["corrected", "removed"],
    false_positive: ["expected_format", "not_personal"],
  };
  return (
    <details className="rowform">
      <summary>
        Column {f.column_index} · {detector(f.detector)} · {words(f.status)}
      </summary>
      <Form
        save={(form) =>
          api(
            base + "/findings/" + f.id,
            "PATCH",
            {
              status,
              reason_code: text(form, "reason") || null,
              assignee_id: text(form, "assignee_id") || null,
            },
            f.revision,
          )
        }
      >
        <Field label="Assigned operator">
          <MemberSelect value={f.assignee_id} />
        </Field>
        <Field label="Disposition">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {Object.keys(reasons).map((x) => (
              <option key={x} value={x}>
                {words(x)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reason">
          <select
            name="reason"
            key={status}
            defaultValue={f.status === status ? f.reason_code || "" : ""}
            required={status !== "open" || f.status !== "open"}
          >
            <option value="">Select a reason</option>
            {reasons[status].map((x) => (
              <option key={x} value={x}>
                {words(x)}
              </option>
            ))}
          </select>
        </Field>
      </Form>
    </details>
  );
}
export function ScanPage({ id }: { id?: string }) {
  const { base, home, edit, date } = useApp(),
    state = useLoad<Scan>(id && id !== "new" ? base + "/scans/" + id : null);
  if (id === "new")
    return edit ? <NewScan /> : <Head title="Permission required" />;
  if (!id)
    return (
      <>
        <Head
          title="Scans"
          action={
            edit && <ButtonLink href={home + "/scans/new"}>New scan</ButtonLink>
          }
        />
        <List<Scan>
          endpoint={base + "/scans"}
          filters={{ status: ["open", "reviewed"] }}
          headers={[
            "Scan reference",
            "Saved",
            "Rows",
            "Columns",
            "Unresolved findings",
          ]}
          row={(r) => [
            <a href={home + "/scans/" + r.id}>{r.reference}</a>,
            date(r.created_at),
            <span className="num">{r.row_count.toLocaleString()}</span>,
            <span className="num">{r.column_count}</span>,
            <span className="num">{r.unresolved}</span>,
          ]}
        />
      </>
    );
  return (
    <Loaded state={state}>
      {(r) => (
        <>
          <Head title={r.reference} />
          <Meta
            items={[
              ["Rows processed", r.row_count.toLocaleString()],
              ["Columns", r.column_count],
              ["Saved", date(r.created_at, true)],
              ["Detector version", r.detector_version],
            ]}
          />
          <Section title="Scan findings">
            <Grid
              headers={[
                "Column",
                "Candidate detector",
                "Count",
                "Review status",
              ]}
              rows={r.findings.map((f) => [
                f.column_index,
                detector(f.detector),
                f.match_count,
                <Tag value={f.status} />,
              ])}
              empty="No candidates found."
            />
          </Section>
          {edit && r.findings.length > 0 && (
            <Section title="Review findings">
              {r.findings.map((f) => (
                <Disposition f={f} key={f.id} />
              ))}
            </Section>
          )}
        </>
      )}
    </Loaded>
  );
}
