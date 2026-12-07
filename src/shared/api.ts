import type { Goal, Mode } from "./rules";
import type { PersonalStats } from "./stats";

export type ErrorResponse = { type: "error"; message: string };

// What the client may know about a day. Every valid word is derivable from the public word
// list, so it is sent. A curated core list is not sent until the player has finished the day:
// corePool is null then, and foundCore says which found words are core.
export type PuzzleView = {
  source: string;
  words: string[];
  curated: boolean;
  corePool: string[] | null;
  coreGoal: Record<number, number>;
  blockedHere: string[]; // blocked words that fit the source, so the client can say "Not accepted."
};

export type PlayView = {
  v: 1;
  found: string[];
  foundCore: string[];
  hints: number;
  mode: Mode;
  goal: Goal;
  done: boolean;
  activeMs: number;
  coreDone?: boolean;
  coreMs?: number;
  achievements: string[];
  score?: number;
  rank?: string;
  maxPoints?: number;
  goalFound?: number;
  goalTotal?: number;
  grid?: string[];
  finishedAt?: number;
};

export type Prefs = { mode: Mode; goal: Goal; tips: string[]; introSeen: string | null; tutorialSeen: boolean };

export type StateResponse = {
  type: "state";
  dateKey: string;
  todayKey: string;
  isToday: boolean;
  puzzleNumber: number;
  longDate: string;
  build: string;
  signedIn: boolean;
  username: string | null;
  puzzle: PuzzleView;
  play: PlayView;
  prefs: Prefs;
};

// Signed-out players have nothing saved on the server, so they send their play along.
export type PlayCarrier = { dateKey: string; play?: PlayView };

export type WordRequest = PlayCarrier & { word: string; activeMs: number; mode: Mode; goal: Goal };
export type NewAchievement = { id: string; name: string; desc: string };
export type WordResponse =
  | { type: "rejected"; message: string }
  | { type: "accepted"; word: string; play: PlayView; coreNow: boolean; achievements: NewAchievement[]; corePool: string[] | null };

export type HintRequest = PlayCarrier & { typed: string };
export type HintResponse = { type: "hint"; text: string | null; message: string; noCost: boolean; play: PlayView };

export type FinishRequest = PlayCarrier & { activeMs: number };
export type FinishResponse = { type: "finished"; play: PlayView; achievements: NewAchievement[]; corePool: string[] | null; resultText: string };

export type TimeRequest = { dateKey: string; activeMs: number };
export type PrefsRequest = { mode?: Mode; goal?: Goal };
export type SeenRequest = { kind: "tip" | "intro" | "tutorial"; key: string };

export type AchievementRecord = { id: string; name: string; desc: string; date: string };
export type StatsResponse = { type: "stats"; signedIn: boolean; stats: PersonalStats; achievements: AchievementRecord[]; flairOn: boolean };

export type ArchiveDay = { dateKey: string; puzzleNumber: number; source: string; status: "done" | "started" | "new"; score: number | null };
export type ArchiveResponse = { type: "archive"; todayKey: string; signedIn: boolean; days: ArchiveDay[] };

export type TeaserResponse = {
  type: "teaser";
  dateKey: string;
  isToday: boolean;
  puzzleNumber: number;
  longDate: string;
  source: string;
  wordCount: number;
  finishedCount: number;
  signedIn: boolean;
  you: { done: boolean; found: number; score: number | null; currentStreak: number } | null;
};

export type LeaderboardEntry = { rank: number; username: string; score: number; hard: boolean };
export type LeaderboardResponse = {
  type: "leaderboard";
  dateKey: string;
  locked: boolean;
  total: number;
  entries: LeaderboardEntry[];
  you: LeaderboardEntry | null;
};

export type PostResultRequest = { dateKey: string };
export type PostResultResponse = { type: "post-result"; status: "posted" | "already" | "fallback" | "no-post"; message: string };

export type FlairRequest = { enabled: boolean };
export type FlairResponse = { type: "flair"; enabled: boolean; ok: boolean; message: string };
