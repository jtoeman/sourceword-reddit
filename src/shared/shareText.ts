import { puzzleNumberFor } from "./dates";

export type ShareInput = { dateKey: string; source: string; mode: string; score: number; grid: string[] };

// Spoiler-free result: a header with the day and score, the source word (everyone sees it), and
// one emoji row per word length. No found words, no link.
export function buildResultText({ dateKey, source, mode, score, grid }: ShareInput): string {
  const modeName = mode === "hard" ? " · Hard" : "";
  return [`Sourceword #${puzzleNumberFor(dateKey)}${modeName} · score ${score}`, `Word: ${source.toUpperCase()}`, ...grid].join("\n");
}

export type StatsTextInput = { played: number; currentStreak: number; maxStreak: number; bestScore: number; achievements: number };

export function buildStatsText(s: StatsTextInput): string {
  return [
    "Sourceword stats",
    `Played: ${s.played}`,
    `Current streak: ${s.currentStreak}`,
    `Best streak: ${s.maxStreak}`,
    `Best score: ${s.bestScore}`,
    `Achievements: ${s.achievements}`,
  ].join("\n");
}
