import words from "../data/words/words.json";
import common from "../data/words/common.json";
import blocked from "../data/words/blocked.json";
import { computeCoreGoal, fitsSource, MIN_LENGTH, validWordsFor } from "../../shared/rules";
import type { Puzzle } from "../../shared/rules";
import type { PuzzleView } from "../../shared/api";
import { DATE_KEY_RE, FIRST_DAY, todayET } from "../../shared/dates";

// One file per day, made by scripts/build-days.ts from the puzzle sheet. These stay in the
// server bundle: the client only ever gets today's and past days through /api/.
export type DayFile = { v: 1; dateKey: string; source: string; core: string[] };

const modules = import.meta.glob<DayFile>("../data/days/*.json", { eager: true, import: "default" });
const days = new Map<string, DayFile>();
for (const day of Object.values(modules)) days.set(day.dateKey, day);

const BLOCKED = new Set(blocked.map((w) => w.toLowerCase()));
const COMMON = new Set<string>(common);
const ALL_WORDS = words.filter((w) => !BLOCKED.has(w));

export function todayKey(): string {
  return todayET();
}

// The full puzzle, with the curated core if the day has one. Server only.
export type ServerPuzzle = Puzzle & { dateKey: string; curatedList: string[]; blockedHere: string[] };

const cache = new Map<string, ServerPuzzle>();

export function buildPuzzle(day: DayFile): ServerPuzzle {
  const list = validWordsFor(day.source, ALL_WORDS);
  const wordSet = new Set(list);
  const curatedSet = new Set(day.core.filter((w) => wordSet.has(w)));
  const curated = curatedSet.size > 0;
  const inCorePool = curated ? (w: string) => curatedSet.has(w) : (w: string) => COMMON.has(w);
  const blockedHere = [...BLOCKED].filter((w) => w.length >= MIN_LENGTH && w !== day.source && fitsSource(w, day.source));
  return {
    dateKey: day.dateKey,
    source: day.source,
    words: list,
    wordSet,
    curated,
    inCorePool,
    coreGoal: computeCoreGoal(list, inCorePool, curated),
    curatedList: [...curatedSet],
    blockedHere,
  };
}

export type PuzzleLookup = { ok: true; puzzle: ServerPuzzle } | { ok: false; message: string };

// Only today's puzzle and past ones (back to Sourceword #1) can be played.
export function findPuzzle(dateKey: string): PuzzleLookup {
  if (!DATE_KEY_RE.test(dateKey)) return { ok: false, message: "That date is not valid." };
  if (dateKey < FIRST_DAY) return { ok: false, message: "That puzzle is not in the Archive." };
  if (dateKey > todayKey()) return { ok: false, message: "That puzzle is not out yet." };
  const day = days.get(dateKey);
  if (!day) return { ok: false, message: "There is no puzzle for that day." };
  let puzzle = cache.get(dateKey);
  if (!puzzle) {
    puzzle = buildPuzzle(day);
    cache.set(dateKey, puzzle);
  }
  return { ok: true, puzzle };
}

export function hasPuzzle(dateKey: string): boolean {
  return days.has(dateKey);
}

// The core pool the client may see: the common words when the core isn't curated (nothing secret),
// the curated list once the player has finished the day, otherwise nothing.
export function visibleCorePool(p: ServerPuzzle, done: boolean): string[] | null {
  if (!p.curated) return p.words.filter((w) => COMMON.has(w));
  return done ? p.curatedList.slice() : null;
}

export function puzzleView(p: ServerPuzzle, done: boolean): PuzzleView {
  return {
    source: p.source,
    words: p.words,
    curated: p.curated,
    corePool: visibleCorePool(p, done),
    coreGoal: p.coreGoal,
    blockedHere: p.blockedHere,
  };
}

// Every playable day (Sourceword #1 through today) that has a puzzle, newest first.
export function playableDates(): string[] {
  const today = todayKey();
  return [...days.keys()].filter((d) => d >= FIRST_DAY && d <= today).sort().reverse();
}

export function sourceFor(dateKey: string): string | null {
  return days.get(dateKey)?.source ?? null;
}
