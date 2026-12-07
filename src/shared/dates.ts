// Sourceword #1 is the first usable day in the puzzle sheet, then one per day.
export const FIRST_DAY = "2026-10-15";

export const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Today's date in Eastern time, YYYY-MM-DD. Puzzles roll over at midnight ET.
export function todayET(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(dateKey: string, days: number): string {
  const t = new Date(`${dateKey}T00:00:00Z`).getTime() + days * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

export function puzzleNumberFor(dateKey: string): number {
  const ms = new Date(`${dateKey}T00:00:00Z`).getTime() - new Date(`${FIRST_DAY}T00:00:00Z`).getTime();
  return Math.round(ms / 86400000) + 1;
}

// "Tuesday, Dec 8"
export function formatLongDate(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// "12/8"
export function shortDate(dateKey: string): string {
  const [, m, d] = dateKey.split("-").map(Number);
  return `${m}/${d}`;
}

// Post title: "Sourceword #55: Tuesday, Dec 8"
export function postTitleFor(dateKey: string): string {
  return `Sourceword #${puzzleNumberFor(dateKey)}: ${formatLongDate(dateKey)}`;
}

// Seconds until the next midnight in New York, when the next puzzle appears.
export function secondsUntilMidnightET(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const elapsed = (get("hour") % 24) * 3600 + get("minute") * 60 + get("second");
  return 86400 - elapsed;
}

export function formatCountdown(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return "less than a minute";
}

// Active play time, "M:SS" or "H:MM:SS".
export function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
