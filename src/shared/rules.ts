// Sourceword rules, ported from the web version's app.js (build 0.3.0-b61).
// The client and the server both use this file, so the server scores a day with exactly
// the code the player sees. Mode and goal are passed in instead of read from globals.
//
// Scoring: base by length (4 = 1, 5 = 2, 6 = 3, 7 = 5, 8+ = 11), 4-letter minimum.
// Bonus slots, each worth the points of one word of that length:
//   - all letters: a valid word using every distinct source letter (one bonus per day, worth the lowest-valued such word)
//   - perfect reuse: an anagram of the source word (one slot per such word)
//   - length: every word of one length found ("all" goal) or that length's core found ("ten" goal)
//   - all words: every word found ("all" goal) or the core complete ("ten" goal), valued at the source length
// Goal: "all" counts every valid word. "ten" counts up to 10 words per length; extra words still score.

export type Mode = "normal" | "hard";
export type Goal = "ten" | "all";

export const MIN_LENGTH = 4;
export const CORE_CAP = 10;
export const BAND_LOW = 15;
export const BAND_HIGH = 50;
export const QUICK_CORE_MS = 3 * 60 * 1000;

// Milestones shown as the player progresses toward the goal (percent of goal found).
export const LADDER = [
  { at: 0, name: "Getting started" },
  { at: 25, name: "Warming up" },
  { at: 50, name: "Halfway" },
  { at: 75, name: "Almost there" },
  { at: 100, name: "Core complete" },
];

// One day's puzzle as the rules see it.
// - words: every valid word for the day (checking list, 4+ letters, fits the source, source excluded, blocked removed)
// - curated: true when the day has a curated core list (no per-length cap)
// - inCorePool: for a found word, whether it can be core (curated list, or a common word)
// - coreGoal: core words per length (curated count, or common words capped at CORE_CAP)
export type Puzzle = {
  source: string;
  words: string[];
  wordSet: Set<string>;
  curated: boolean;
  inCorePool: (w: string) => boolean;
  coreGoal: Record<number, number>;
};

export type Counts = Record<number, number>;

export function letterCounts(word: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const ch of word) counts[ch] = (counts[ch] || 0) + 1;
  return counts;
}

export function fitsSource(word: string, source: string): boolean {
  const avail = letterCounts(source);
  for (const ch of word) {
    if (!avail[ch]) return false;
    avail[ch]--;
  }
  return true;
}

// The day's valid words: checking-list words that fit the source, at the minimum length.
export function validWordsFor(source: string, allWords: readonly string[]): string[] {
  return allWords.filter((w) => w.length >= MIN_LENGTH && w !== source && fitsSource(w, source));
}

// Points by word length. Also the value of one bonus word of that length.
export function pointsForLength(n: number): number {
  if (n <= 4) return 1;
  if (n === 5) return 2;
  if (n === 6) return 3;
  if (n === 7) return 5;
  return 11;
}

export function countByLength(words: readonly string[]): Counts {
  const out: Counts = {};
  for (const w of words) out[w.length] = (out[w.length] || 0) + 1;
  return out;
}

// Core words per length, from the full core pool. Server side only when the core is curated.
export function computeCoreGoal(words: readonly string[], inCorePool: (w: string) => boolean, curated: boolean): Counts {
  const goal: Counts = {};
  for (const w of words) if (inCorePool(w)) goal[w.length] = (goal[w.length] || 0) + 1;
  if (!curated) for (const n of Object.keys(goal)) goal[Number(n)] = Math.min(CORE_CAP, goal[Number(n)]!);
  return goal;
}

// Fills slots whose points match earned bonus points. Both lists are sorted ascending.
function fillSlots(points: number[], earned: number[]): boolean[] {
  const pool = earned.slice();
  return points.map((p) => {
    const i = pool.indexOf(p);
    if (i < 0) return false;
    pool.splice(i, 1);
    return true;
  });
}

// Core and bonus split for the day. Core is the curated list if the day has one, otherwise the
// first CORE_CAP common words of each length in play order. Obscure words are always bonus.
export function splitCore(found: readonly string[], puzzle: Puzzle): { core: string[]; extra: string[] } {
  const core: string[] = [];
  const extra: string[] = [];
  const seen: Counts = {};
  for (const w of found) {
    if (puzzle.curated) {
      (puzzle.inCorePool(w) ? core : extra).push(w);
    } else if (puzzle.inCorePool(w)) {
      seen[w.length] = (seen[w.length] || 0) + 1;
      (seen[w.length]! <= CORE_CAP ? core : extra).push(w);
    } else {
      extra.push(w);
    }
  }
  return { core, extra };
}

export function splitFound(found: readonly string[], puzzle: Puzzle, goal: Goal): { core: string[]; extra: string[] } {
  if (goal !== "ten") return { core: found.slice(), extra: [] };
  return splitCore(found, puzzle);
}

// Core words still to find. Core means the same thing under both goals.
export function coreLeft(puzzle: Puzzle, found: readonly string[]): number {
  const goal = puzzle.coreGoal;
  const got = countByLength(splitCore(found, puzzle).core);
  let left = 0;
  for (const n of Object.keys(goal)) left += Math.max(0, goal[Number(n)]! - (got[Number(n)] || 0));
  return left;
}

export type Progress = { remaining: number; goal: number; perLength: { n: number; left: number }[] };

// Words left toward the goal, and words left by length (MIN_LENGTH up to the longest word).
export function progress(puzzle: Puzzle, found: readonly string[], goal: Goal): Progress {
  const total = countByLength(puzzle.words);
  const ten = goal === "ten";
  const goalBy = ten ? puzzle.coreGoal : total;
  const got = countByLength(ten ? splitFound(found, puzzle, goal).core : found);
  const lengths = Object.keys(total).map(Number);
  const max = lengths.length ? Math.max(...lengths) : 0;
  let remaining = 0;
  let goalCount = 0;
  const perLength: { n: number; left: number }[] = [];
  for (let n = MIN_LENGTH; n <= max; n++) {
    const goalN = goalBy[n] || 0;
    const foundN = Math.min(got[n] || 0, goalN);
    const left = goalN - foundN;
    remaining += left;
    goalCount += goalN;
    perLength.push({ n, left });
  }
  return { remaining, goal: goalCount, perLength };
}

export type Slot = { id: string; label: string; points: number; filled: boolean; secret?: boolean };

// Every bonus slot for this puzzle and goal. Slots show a label and points, never a word.
export function bonusSlots(puzzle: Puzzle, found: readonly string[], goal: Goal, hints = 0, done = false): Slot[] {
  const source = puzzle.source;
  const srcCounts = letterCounts(source);
  const srcLetters = Object.keys(srcCounts);
  const ten = goal === "ten";
  const slots: Slot[] = [];

  const isAll = (w: string) => srcLetters.every((ch) => letterCounts(w)[ch]);
  const isPerm = (w: string) => w.length === source.length && srcLetters.every((ch) => letterCounts(w)[ch] === srcCounts[ch]);

  // Per-word bonuses: one slot per qualifying word in the puzzle.
  const perWord = [
    { kind: "all", label: "all letters", qual: puzzle.words.filter(isAll) },
    { kind: "perm", label: "perfect reuse", qual: puzzle.words.filter(isPerm) },
  ];
  for (const { kind, label, qual } of perWord) {
    const points = qual.map((w) => pointsForLength(w.length)).sort((a, b) => a - b);
    if (kind === "all") {
      // Once per day: one bonus, worth the lowest-valued qualifying word, earned by finding any of them.
      if (points.length) slots.push({ id: "all:0", label, points: points[0]!, filled: found.some((w) => qual.includes(w)) });
      continue;
    }
    const earned = found.filter((w) => qual.includes(w)).map((w) => pointsForLength(w.length));
    const filled = fillSlots(points, earned.sort((a, b) => a - b));
    points.forEach((p, i) => slots.push({ id: `${kind}:${i}`, label, points: p, filled: filled[i]! }));
  }

  // Length bonuses: all words of a length ("all") or that length's core ("ten").
  const total = countByLength(puzzle.words);
  const goalBy = ten ? puzzle.coreGoal : total;
  const foundByLen = countByLength(ten ? splitFound(found, puzzle, goal).core : found);
  const lengths = Object.keys(total).map(Number).sort((a, b) => a - b);
  for (const n of lengths) {
    const goalN = goalBy[n] || 0;
    slots.push({
      id: `len:${n}`,
      label: ten ? `${n}-letter core` : `all ${n}-letter words`,
      points: pointsForLength(n),
      filled: goalN > 0 && (foundByLen[n] || 0) >= goalN,
    });
  }

  // All-words bonus: every word, or the core, valued at the source word's length.
  if (puzzle.words.length) {
    const complete = ten ? progress(puzzle, found, goal).remaining === 0 : found.length === puzzle.words.length;
    slots.push({ id: "all", label: ten ? "core complete" : "all words", points: pointsForLength(source.length), filled: complete });
  }
  // Hidden until earned: core with no hints (3 points), every word with no hints (5 points), and the 37th word of the board (1 point).
  slots.push({ id: "nohint:core", label: "core, no hints", points: 3, secret: true, filled: coreLeft(puzzle, found) === 0 && hints === 0 });
  slots.push({ id: "nohint:all", label: "all words, no hints", points: 5, secret: true, filled: found.length === puzzle.words.length && hints === 0 });
  slots.push({ id: "w37", label: "37 Words", points: 1, secret: true, filled: found.length >= 37 });
  // Every word, found longest first and 4-letter words last (found order matters).
  const longestFirst = found.every((w, i) => i === 0 || w.length <= found[i - 1]!.length);
  slots.push({ id: "order:longest", label: "longest to shortest", points: 5, secret: true, filled: found.length === puzzle.words.length && longestFirst });
  // Day finished with no hints used at all.
  slots.push({ id: "nohint:none", label: "no hints at all", points: 2, secret: true, filled: done && hints === 0 });
  // One hidden bonus per distinct letter of the source word: find any word (core or bonus) that starts with it.
  for (const ch of new Set(source)) {
    slots.push({ id: `letter:${ch}`, label: `starts with ${ch.toUpperCase()}`, points: 1, secret: true, filled: found.some((w) => w[0] === ch) });
  }
  return slots;
}

export type ScoreResult = { base: number; slots: Slot[]; earned: Slot[]; total: number };

// Scores a play from the found words alone, so bonuses are always derived, never stored.
export function scorePlay(found: readonly string[], puzzle: Puzzle, goal: Goal, hints = 0, done = false): ScoreResult {
  const base = found.reduce((sum, w) => sum + pointsForLength(w.length), 0);
  const slots = bonusSlots(puzzle, found, goal, hints, done);
  const earned = slots.filter((s) => s.filled);
  const bonusTotal = earned.reduce((sum, s) => sum + s.points, 0);
  return { base, slots, earned, total: base + bonusTotal };
}

// Score on screen: words and bonuses earned, less one point per hint, never below 0.
export function displayScore(found: readonly string[], puzzle: Puzzle, goal: Goal, hints = 0, done = false): number {
  return Math.max(0, scorePlay(found, puzzle, goal, hints, done).total - hints);
}

// Max: every word, longest first, no hints, day finished.
export function maxPoints(puzzle: Puzzle, goal: Goal): number {
  const longestFirst = puzzle.words.slice().sort((a, b) => b.length - a.length);
  return scorePlay(longestFirst, puzzle, goal, 0, true).total;
}

// Milestone name for the share of the goal found so far.
export function rankFor(p: Progress): string {
  const pct = p.goal > 0 ? ((p.goal - p.remaining) / p.goal) * 100 : 100;
  let name = LADDER[0]!.name;
  for (const step of LADDER) if (pct >= step.at) name = step.name;
  return name;
}

export type HintPool = { words: string[]; bonus: boolean };

// Words a hint may point at: core words still to find. Once those are done, any word still to find (bonus).
// Needs the full core pool, so with a curated core it runs on the server only.
export function hintPool(puzzle: Puzzle, found: readonly string[]): HintPool {
  const foundSet = new Set(found);
  const goal = puzzle.coreGoal;
  const coreFound = countByLength(splitCore(found, puzzle).core);
  const core = puzzle.words.filter((w) => !foundSet.has(w) && puzzle.inCorePool(w) && (goal[w.length] || 0) > (coreFound[w.length] || 0));
  if (core.length) return { words: core, bonus: false };
  return { words: puzzle.words.filter((w) => !foundSet.has(w)), bonus: true };
}

export type HintPick = { text: string; message: string; noCost: boolean };

// The next hint for what is typed, or null when nothing fits.
export function pickHint(typed: string, pool: HintPool): HintPick | null {
  const words = pool.words;
  const byAlpha = (a: string, b: string) => a.localeCompare(b);
  const tag = (msg: string) => (pool.bonus ? `${msg} Bonus word.` : msg);

  if (!typed) {
    const target = words.slice().sort((a, b) => a.length - b.length || byAlpha(a, b))[0];
    if (!target) return null;
    return { text: target[0]!, message: tag(`Hint: starts with ${target[0]!.toUpperCase()}.`), noCost: false };
  }
  if (words.includes(typed)) return { text: typed, message: "That word is right. Press Enter to submit.", noCost: true };

  // Typed letters are all right so far: add the next letter of the alphabetically first word they start.
  const ahead = words.filter((w) => w.startsWith(typed) && w.length > typed.length).sort(byAlpha);
  if (ahead.length) {
    const target = ahead[0]!;
    const text = typed + target[typed.length];
    const done = text === target ? " Press Enter to submit." : "";
    return { text, message: tag(`Hint: next letter is ${target[typed.length]!.toUpperCase()}.${done}`), noCost: false };
  }

  // A wrong letter: aim at the word that agrees with the most typed letters, then fix its leftmost wrong letter.
  const options: { w: string; agree: number; prefix: number }[] = [];
  for (const w of words) {
    if (typed.startsWith(w)) continue;
    let agree = 0;
    let prefix = 0;
    let same = true;
    for (let i = 0; i < Math.min(w.length, typed.length); i++) {
      if (w[i] === typed[i]) {
        agree++;
        if (same) prefix++;
      } else {
        same = false;
      }
    }
    options.push({ w, agree, prefix });
  }
  if (!options.length) return null;
  options.sort((a, b) => b.agree - a.agree || b.prefix - a.prefix || a.w.length - b.w.length || byAlpha(a.w, b.w));
  const { w: target, prefix: at } = options[0]!;
  const text = typed.slice(0, at) + target[at];
  return { text, message: tag(`Hint: fixed to ${text.toUpperCase()}.`), noCost: false };
}

// One row per length: squares for the goal, filled by words found. Used in the result text.
export function gridRows(puzzle: Puzzle, found: readonly string[], goal: Goal): string[] {
  const total = countByLength(puzzle.words);
  const ten = goal === "ten";
  const goalBy = ten ? puzzle.coreGoal : total;
  const got = countByLength(ten ? splitFound(found, puzzle, goal).core : found);
  const lengths = Object.keys(total).map(Number);
  const max = lengths.length ? Math.max(...lengths) : 0;
  const rows: string[] = [];
  for (let n = MIN_LENGTH; n <= max; n++) {
    const goalN = goalBy[n] || 0;
    if (goalN === 0) continue;
    // One emoji per core word, capped at CORE_CAP squares per row. Green = found, white = not yet.
    const foundN = Math.min(got[n] || 0, goalN);
    const squares = Math.min(CORE_CAP, goalN);
    // A full 10 of 10 row is a crown, not ten green squares.
    if (foundN === goalN && goalN === CORE_CAP) {
      rows.push("👑");
      continue;
    }
    const filled = Math.round((foundN / goalN) * squares);
    rows.push("🟩".repeat(filled) + "⬜".repeat(squares - filled));
  }
  return rows;
}

export type Achievement = { id: string; name: string; desc: string; ok: boolean };

export type AchievementPlay = {
  found: readonly string[];
  hints: number;
  done: boolean;
  coreDone?: boolean;
  coreMs?: number;
};

// Every achievement with whether it is met. Length achievements are built per puzzle.
// streakNow is the current streak when the day is finished, or null otherwise.
export function achievementList(puzzle: Puzzle, play: AchievementPlay, goal: Goal, streakNow: number | null): Achievement[] {
  const found = play.found;
  const slots = bonusSlots(puzzle, found, goal, play.hints, play.done);
  const p = progress(puzzle, found, goal);
  const list: Achievement[] = [
    { id: "first_word", name: "First word", desc: "Find your first word of the day.", ok: found.length >= 1 },
    { id: "core_complete", name: "Core complete", desc: "Find every core word.", ok: Boolean(play.coreDone) },
    { id: "full_board", name: "Full board", desc: "Find every word in the puzzle.", ok: found.length === puzzle.words.length },
    { id: "perfect_reuse", name: "Perfect reuse", desc: "Make a word from every letter of the source word.", ok: slots.some((s) => s.label === "perfect reuse" && s.filled) },
    { id: "first_bonus", name: "First bonus", desc: "Fill your first bonus slot.", ok: slots.some((s) => s.filled) },
    { id: "halfway", name: "Halfway", desc: "Reach half of today's goal.", ok: p.goal > 0 && p.goal - p.remaining >= p.goal / 2 },
    { id: "quick_core", name: "Quick core", desc: "Find every core word in under 3 minutes.", ok: Boolean(play.coreDone) && (play.coreMs || 0) < QUICK_CORE_MS },
  ];
  const total = countByLength(puzzle.words);
  const foundBy = countByLength(found);
  for (const n of Object.keys(total).map(Number).sort((a, b) => a - b)) {
    if (n < MIN_LENGTH) continue;
    list.push({ id: `len:${n}`, name: `All ${n}-letter words`, desc: `Find every ${n}-letter word in the puzzle.`, ok: (foundBy[n] || 0) >= total[n]! });
  }
  if (streakNow !== null) {
    list.push({ id: "streak_3", name: "Three in a row", desc: "Finish three days in a row.", ok: streakNow >= 3 });
    list.push({ id: "streak_7", name: "Week streak", desc: "Finish seven days in a row.", ok: streakNow >= 7 });
  }
  return list;
}

// What a bonus slot asks for, shown as a tooltip.
export function bonusTip(label: string, goal: Goal): string {
  if (label === "all letters") return "Find a word that uses every letter of the source word. Counts once per day.";
  if (label === "core, no hints") return "Find every core word without using a hint.";
  if (label === "all words, no hints") return "Find every word without using a hint.";
  if (label === "37 Words") return "The 37th word you find on a board.";
  if (label === "longest to shortest") return "Find every word, longest first and 4-letter words last.";
  if (label === "no hints at all") return "Finish the day without using a hint.";
  const start = label.match(/^starts with ([A-Z])$/);
  if (start) return `Find a word that starts with ${start[1]}.`;
  if (label === "perfect reuse") return "Find an anagram of the source word, using every letter the same number of times.";
  if (label === "core complete") return goal === "ten" ? "Find every core word." : "Find every word.";
  if (label === "all words") return "Find every word.";
  const core = label.match(/^(\d+)-letter core$/);
  if (core) return `Find every core ${core[1]}-letter word.`;
  const all = label.match(/^all (\d+)-letter words$/);
  if (all) return `Find every ${all[1]}-letter word.`;
  return "Bonus.";
}

// Why a typed word can't be played, checked before the server sees it. Null if it may be a word.
// Blocked words and words not in the list are left to the caller.
export function quickReject(word: string, source: string, found: readonly string[]): string | null {
  if (word.length < MIN_LENGTH) return `Too short. ${MIN_LENGTH} letters minimum.`;
  if (!/^[a-z]+$/.test(word)) return "Letters only.";
  if (word === source) return "That's the source word.";
  if (!fitsSource(word, source)) return "Uses a letter not in the source word.";
  if (found.includes(word)) return `Already found: ${word}.`;
  return null;
}
