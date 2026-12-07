import { context, redis } from "@devvit/web/server";
import type { AchievementRecord, PlayView, Prefs } from "../../shared/api";
import type { Goal, Mode } from "../../shared/rules";
import type { DayOutcome } from "../../shared/stats";

// Redis keys (per installation, so per subreddit). Versioned so shapes can change later.
// Nothing personal is stored beyond the Reddit user id Devvit gives the server.
//   sw:v1:u:<userId>:d:<YYYY-MM-DD>   one player's play for one day (SavedPlay JSON)
//   sw:v1:u:<userId>:days             hash: finished date -> score
//   sw:v1:u:<userId>:prefs            JSON: mode and goal for the next day, tips seen, intro and tutorial seen
//   sw:v1:u:<userId>:ach              hash: achievement id -> JSON { name, desc, date }
//   sw:v1:u:<userId>:flair            "1" or "0": streak flair opt-in
//   sw:v1:posted:<YYYY-MM-DD>         hash: user id -> id of the result comment they posted
export type SavedPlay = Omit<PlayView, "foundCore">;

const P = "sw:v1";
const dayKey = (userId: string, dateKey: string) => `${P}:u:${userId}:d:${dateKey}`;
const daysKey = (userId: string) => `${P}:u:${userId}:days`;
const prefsKey = (userId: string) => `${P}:u:${userId}:prefs`;
const achKey = (userId: string) => `${P}:u:${userId}:ach`;
const flairKey = (userId: string) => `${P}:u:${userId}:flair`;
const postedKey = (dateKey: string) => `${P}:posted:${dateKey}`;

export function currentUserId(): string | undefined {
  return context.userId;
}

export function freshPlay(mode: Mode, goal: Goal): SavedPlay {
  return { v: 1, found: [], hints: 0, mode, goal, done: false, activeMs: 0, achievements: [] };
}

function parsePlay(raw: string | undefined | null): SavedPlay | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SavedPlay;
    return parsed.v === 1 && Array.isArray(parsed.found) ? parsed : null;
  } catch {
    return null;
  }
}

export async function loadPlay(userId: string, dateKey: string): Promise<SavedPlay | null> {
  return parsePlay(await redis.get(dayKey(userId, dateKey)));
}

export async function loadPlays(userId: string, dateKeys: string[]): Promise<(SavedPlay | null)[]> {
  if (!dateKeys.length) return [];
  const raw = await redis.mGet(dateKeys.map((d) => dayKey(userId, d)));
  return raw.map((r) => parsePlay(r));
}

export async function savePlay(userId: string, dateKey: string, play: SavedPlay): Promise<void> {
  await redis.set(dayKey(userId, dateKey), JSON.stringify(play));
}

export async function recordFinished(userId: string, dateKey: string, score: number): Promise<void> {
  await redis.hSet(daysKey(userId), { [dateKey]: String(score) });
}

export async function loadFinished(userId: string): Promise<DayOutcome[]> {
  const all = await redis.hGetAll(daysKey(userId));
  return Object.entries(all).map(([dateKey, v]) => ({ dateKey, score: Number(v) || 0 }));
}

const DEFAULT_PREFS: Prefs = { mode: "normal", goal: "ten", tips: [], introSeen: null, tutorialSeen: false };

export async function loadPrefs(userId: string | undefined): Promise<Prefs> {
  if (!userId) return { ...DEFAULT_PREFS, tips: [] };
  const raw = await redis.get(prefsKey(userId));
  if (!raw) return { ...DEFAULT_PREFS, tips: [] };
  try {
    const p = JSON.parse(raw) as Partial<Prefs> & { v?: number };
    return {
      mode: p.mode === "hard" ? "hard" : "normal",
      goal: p.goal === "all" ? "all" : "ten",
      tips: Array.isArray(p.tips) ? p.tips.filter((t) => typeof t === "string") : [],
      introSeen: typeof p.introSeen === "string" ? p.introSeen : null,
      tutorialSeen: p.tutorialSeen === true,
    };
  } catch {
    return { ...DEFAULT_PREFS, tips: [] };
  }
}

export async function savePrefs(userId: string, prefs: Prefs): Promise<void> {
  await redis.set(prefsKey(userId), JSON.stringify({ v: 1, ...prefs }));
}

export async function loadAchievements(userId: string): Promise<AchievementRecord[]> {
  const all = await redis.hGetAll(achKey(userId));
  const out: AchievementRecord[] = [];
  for (const [id, raw] of Object.entries(all)) {
    try {
      const a = JSON.parse(raw) as Omit<AchievementRecord, "id">;
      out.push({ id, name: a.name, desc: a.desc, date: a.date });
    } catch {
      // skip a bad record
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

// Keeps the first date each achievement was earned.
export async function recordAchievements(userId: string, got: { id: string; name: string; desc: string }[], dateKey: string): Promise<void> {
  if (!got.length) return;
  const existing = await redis.hGetAll(achKey(userId));
  const add: Record<string, string> = {};
  for (const a of got) if (!existing[a.id]) add[a.id] = JSON.stringify({ name: a.name, desc: a.desc, date: dateKey });
  if (Object.keys(add).length) await redis.hSet(achKey(userId), add);
}

export async function loadFlairPref(userId: string): Promise<boolean> {
  return (await redis.get(flairKey(userId))) === "1";
}

export async function saveFlairPref(userId: string, value: boolean): Promise<void> {
  await redis.set(flairKey(userId), value ? "1" : "0");
}

export async function loadPostedComment(userId: string, dateKey: string): Promise<string | undefined> {
  return redis.hGet(postedKey(dateKey), userId);
}

export async function savePostedComment(userId: string, dateKey: string, commentId: string): Promise<void> {
  await redis.hSet(postedKey(dateKey), { [userId]: commentId });
}
