import { createRequire } from "node:module";
import { describe, it, expect } from "vitest";
import { dateText } from "./client";
const require = createRequire(import.meta.url);
const { scan, masks } = require("../public/scanner.worker.js");
describe("local CSV processing", () => {
  it("saves only the fixture aggregates", () =>
    expect(
      scan(
        '\uFEFFcontact,comment\r\none@example.test,"quoted, text"\r\ntwo@example.test,no identifier\r\n,empty contact',
      ),
    ).toEqual({
      row_count: 3,
      column_count: 2,
      detector_version: "1.0",
      findings: [{ column_index: 1, detector: "email", match_count: 2 }],
    }));
  it.each([
    ["email", "one@example.test"],
    ["indian_mobile", "+91 9876500000"],
    ["pan", "ABCPE0000Q"],
    ["aadhaar_like", "2345 0000 0000"],
  ])("locates %s without sending values", (detector, value) => {
    expect(scan("column\n" + value).findings).toEqual([
      { column_index: 1, detector, match_count: 1 },
    ]);
    expect(masks[detector]).not.toContain(value);
  });
  it.each([
    "a,A\nx,y",
    "a,b\nx",
    'a\n"unclosed',
    'a\n"text"x',
    "a\n" + "x\n".repeat(10001),
    Array.from({ length: 101 }, (_, i) => String(i)).join(","),
  ])("rejects malformed or oversized input", (input) =>
    expect(() => scan(input)).toThrow(),
  );
  it("supports escaped quotes and multiline cells", () =>
    expect(scan('a,b\n"one\ntwo","a ""quote"""').findings).toEqual([]));
  it("handles an empty result", () => expect(scan("a,b\n").row_count).toBe(0));
});
it("keeps date-only targets and converts timestamps to workspace dates", () => {
  expect(dateText("2026-12-24", "America/Los_Angeles")).toBe("24 Dec 2026");
  expect(dateText("2026-12-23T20:00:00Z", "Asia/Kolkata")).toBe("24 Dec 2026");
});
