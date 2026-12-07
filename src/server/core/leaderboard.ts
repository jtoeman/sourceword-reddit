import { redis } from "@devvit/web/server";
import { FIRST_DAY } from "../../shared/dates";
import type { LeaderboardEntry, LeaderboardResponse } from "../../shared/api";

// One sorted set per day, member = Reddit username, higher packed score = better rank.
//   sw:v1:lb:<YYYY-MM-DD>       sorted set
//   sw:v1:lbhard:<YYYY-MM-DD>   hash: username -> "1" if they played Hard mode
// The packed score puts the day's score first and the finish time second, so ties go to the
// earlier finish: packed = score * 1e9 + (1e9 - 1 - seconds since Sourceword #1).
const lbKey = (dateKey: string) => `sw:v1:lb:${dateKey}`;
const hardKey = (dateKey: string) => `sw:v1:lbhard:${dateKey}`;
const STEP = 1e9;
const EPOCH_MS = new Date(`${FIRST_DAY}T00:00:00Z`).getTime();

export function packScore(score: number, finishedAtMs: number): number {
  const sec = Math.max(0, Math.min(STEP - 1, Math.floor((finishedAtMs - EPOCH_MS) / 1000)));
  return score * STEP + (STEP - 1 - sec);
}

export function unpackScore(packed: number): number {
  return Math.floor(packed / STEP);
}

// Only finished players are added, once.
export async function recordScore(username: string, dateKey: string, score: number, finishedAtMs: number, hard: boolean): Promise<void> {
  const existing = await redis.zScore(lbKey(dateKey), username);
  if (existing !== undefined) return;
  await redis.zAdd(lbKey(dateKey), { member: username, score: packScore(score, finishedAtMs) });
  if (hard) await redis.hSet(hardKey(dateKey), { [username]: "1" });
}

export async function loadLeaderboard(dateKey: string, username: string | null): Promise<LeaderboardResponse> {
  const key = lbKey(dateKey);
  const [total, top, hard] = await Promise.all([
    redis.zCard(key),
    redis.zRange(key, 0, 9, { by: "rank", reverse: true }),
    redis.hGetAll(hardKey(dateKey)),
  ]);
  const entries: LeaderboardEntry[] = top.map((row, i) => ({
    rank: i + 1,
    username: row.member,
    score: unpackScore(row.score),
    hard: hard[row.member] === "1",
  }));
  let you: LeaderboardEntry | null = null;
  if (username) {
    const [mine, asc] = await Promise.all([redis.zScore(key, username), redis.zRank(key, username)]);
    if (mine !== undefined && asc !== undefined) you = { rank: total - asc, username, score: unpackScore(mine), hard: hard[username] === "1" };
  }
  return { type: "leaderboard", dateKey, locked: false, total, entries, you };
}

export async function finishedCount(dateKey: string): Promise<number> {
  return redis.zCard(lbKey(dateKey));
}
