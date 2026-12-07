import { addDays } from "./dates";

// One finished day. A day counts as played once it is finished.
export type DayOutcome = { dateKey: string; score: number };

export type PersonalStats = {
  v: 1;
  played: number;
  currentStreak: number;
  maxStreak: number;
  bestScore: number;
};

// Same rules as the web version: every finished day counts, including past days played from
// the Archive. The current streak counts back from today, or from yesterday if today is not
// finished yet.
export function computeStats(outcomes: DayOutcome[], todayKey: string): PersonalStats {
  const playedDates = new Set(outcomes.map((o) => o.dateKey));
  const played = playedDates.size;

  let cursor = todayKey;
  if (!playedDates.has(cursor)) cursor = addDays(cursor, -1);
  let currentStreak = 0;
  while (playedDates.has(cursor)) {
    currentStreak++;
    cursor = addDays(cursor, -1);
  }

  let maxStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const date of [...playedDates].sort()) {
    run = prev && addDays(prev, 1) === date ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    prev = date;
  }

  const bestScore = outcomes.reduce((m, o) => Math.max(m, o.score || 0), 0);
  return { v: 1, played, currentStreak, maxStreak, bestScore };
}
