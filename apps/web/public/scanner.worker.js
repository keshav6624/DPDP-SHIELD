// Self-contained worker. The response CSP disables connections from this context.
const LIMIT = 5 * 1024 * 1024;
const detectors = {
  email: /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/,
  indian_mobile: /^(?:(?:\+91|0091|91)[ -]?)?[6-9](?:[ -]?\d){9}$/,
  pan: /^[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]$/i,
  aadhaar_like: /^[2-9]\d{3}(?:[ -]?\d{4}){2}$/,
};
function scan(text) {
  text = text.replace(/^\uFEFF/, "");
  if (!text) throw Error("The file has no header row.");
  let field = "",
    row = [],
    quoted = false,
    closed = false,
    rowCount = 0,
    width = 0;
  const counts = new Map();
  function cell() {
    row.push(field);
    if (row.length > 100) throw Error("The limit is 100 columns.");
    field = "";
    closed = false;
  }
  function finish() {
    cell();
    if (!width) {
      const normalized = row.map((h) => h.trim().toLowerCase());
      if (normalized.includes("") || new Set(normalized).size !== row.length)
        throw Error("Headers must be nonempty and unique.");
      width = row.length;
    } else {
      if (row.length !== width)
        throw Error("A row has the wrong number of columns.");
      if (++rowCount > 10000) throw Error("The limit is 10,000 data rows.");
      row.forEach((value, i) => {
        for (const [detector, pattern] of Object.entries(detectors)) {
          if (!pattern.test(value.trim())) continue;
          const key = i + "/" + detector;
          const found = counts.get(key) || {
            column_index: i + 1,
            detector,
            match_count: 0,
          };
          found.match_count++;
          counts.set(key, found);
        }
      });
    }
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === ",") cell();
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      finish();
    } else if (ch === '"' && field === "" && !closed) quoted = true;
    else if (closed || ch === '"') throw Error("Invalid quoting in the CSV.");
    else field += ch;
  }
  if (quoted) throw Error("A quoted field was left open.");
  if (field.length || row.length || closed) finish();
  return {
    row_count: rowCount,
    column_count: width,
    detector_version: "1.0",
    findings: [...counts.values()],
  };
}
const masks = {
  email: "•••@•••.•••",
  indian_mobile: "••••• •••••",
  pan: "••••• •••• •",
  aadhaar_like: "•••• •••• ••••",
};
if (typeof self !== "undefined")
  self.onmessage = async ({ data: file }) => {
    try {
      if (file.size > LIMIT) throw Error("The file exceeds 5 MiB.");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      self.postMessage({ result: scan(text), masks });
    } catch (e) {
      self.postMessage({
        error: e instanceof TypeError ? "Choose a valid UTF-8 CSV." : e.message,
      });
    }
  };
if (typeof module !== "undefined") module.exports = { scan, masks };
