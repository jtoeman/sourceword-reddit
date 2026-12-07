// Converts the Sourceword sheet (CSV export) into one file per day in src/server/data/days/.
// The files are bundled into the server code only; the client never sees future days.
//
//   curl -L "https://docs.google.com/spreadsheets/d/1x6s2B4He9OoMUQgSuK1Rm3Ag7QWJ_ZuvaygkUGn_POo/gviz/tq?tqx=out:csv&sheet=Sourceword" -o sourceword.csv
//   npm run days -- sourceword.csv --to 2026-12-31
//
// Rules match the web version (parseCsv, isoDate, parseCore, loadSheetEntries):
// rows marked draft, rows with no usable date, and source words that are not letters only are
// skipped, and so are days outside the band (15 to 50 valid words of 4+ letters).
// Unlike the web version there is no fallback: a day with no usable row gets no file, and the
// daily post job skips it.
import { readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { BAND_HIGH, BAND_LOW, validWordsFor } from "../src/shared/rules";
import { FIRST_DAY, addDays } from "../src/shared/dates";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const csvPath = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? "sourceword.csv";
const lastDay = flag("--to") ?? "2026-12-31";
const SHEET_YEAR = 2026; // the sheet's first rows are in 2026; a month that goes backwards starts the next year

const root = new URL(`file://${process.cwd()}/`); // run from the repo root (npm run days)
const read = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8")) as string[];
const blocked = new Set(read("src/server/data/words/blocked.json").map((w) => w.toLowerCase()));
const allWords = read("src/server/data/words/words.json").filter((w) => !blocked.has(w));

// Minimal CSV parser (quoted fields, embedded commas), as in the web version.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\r") { /* \n ends the row */ }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v !== ""));
}

const pad = (n: string | number) => String(n).padStart(2, "0");
let year = SHEET_YEAR;
let lastMonth = 0;
// "10/21", "10/21/2026" or "2026-10-21" -> "2026-10-21". Null if unreadable.
function isoDate(raw: string | undefined): string | null {
  const s = (raw || "").trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${pad(m[2]!)}-${pad(m[3]!)}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (!m) return null;
  const month = Number(m[1]);
  if (!m[3] && month < lastMonth) year += 1;
  lastMonth = month;
  return `${m[3] || year}-${pad(m[1]!)}-${pad(m[2]!)}`;
}

const parseCore = (raw: string | undefined) =>
  (raw || "").split(/[,\s]+/).map((w) => w.trim().toLowerCase()).filter((w) => /^[a-z]+$/.test(w));

type Row = { state: string; source?: string; n?: number; core?: string[] };
const byDate = new Map<string, Row>();
const notes: string[] = [];
for (const r of parseCsv(readFileSync(csvPath, "utf8")).slice(1)) {
  const date = isoDate(r[0]);
  const source = (r[1] || "").trim().toLowerCase();
  const status = (r[3] || "").trim().toLowerCase();
  if (!date) { notes.push(`no usable date: ${JSON.stringify(r[0])} ${source}`); continue; }
  const prev = byDate.get(date);
  if (prev?.state === "ok") { if (source) notes.push(`${date}: second row (${source}) ignored, the first row wins`); continue; }
  if (!source) { if (!prev) byDate.set(date, { state: "empty row" }); continue; }
  if (!/^[a-z]+$/.test(source)) { byDate.set(date, { state: "not letters only", source }); continue; }
  if (status === "draft") { byDate.set(date, { state: "draft", source }); continue; }
  const words = validWordsFor(source, allWords);
  const n = words.length;
  if (n < BAND_LOW || n > BAND_HIGH) { byDate.set(date, { state: `out of band (${n} words)`, source, n }); continue; }
  const core = parseCore(r[7]);
  const bad = core.filter((w) => !words.includes(w));
  if (bad.length) notes.push(`${date}: core words not valid for ${source}, dropped: ${bad.join(", ")}`);
  byDate.set(date, { state: "ok", source, n, core: core.filter((w) => words.includes(w)) });
}

const outDir = new URL("src/server/data/days/", root);
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (f.endsWith(".json")) rmSync(new URL(f, outDir));

const problems: string[] = [];
let written = 0;
for (let d = FIRST_DAY; d <= lastDay; d = addDays(d, 1)) {
  const row = byDate.get(d);
  if (row?.state !== "ok") {
    problems.push(`${d}  ${row ? row.state : "missing (no row)"}${row?.source ? `: ${row.source}` : ""}`);
    continue;
  }
  writeFileSync(new URL(`${d}.json`, outDir), JSON.stringify({ v: 1, dateKey: d, source: row.source, core: row.core }) + "\n");
  written++;
}

const dates = [...byDate.keys()].sort();
console.log(`Sheet rows run from ${dates[0]} to ${dates[dates.length - 1]}.`);
console.log(`Wrote ${written} day files, ${FIRST_DAY} to ${lastDay}.`);
console.log(problems.length ? `Days with no puzzle:\n  ${problems.join("\n  ")}` : "Every day in that range has a puzzle.");
if (notes.length) console.log(`Notes:\n  ${notes.join("\n  ")}`);
