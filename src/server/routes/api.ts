import { Hono } from "hono";
import { context, reddit } from "@devvit/web/server";
import type {
  ArchiveResponse,
  ErrorResponse,
  FinishRequest,
  FinishResponse,
  FlairRequest,
  FlairResponse,
  HintRequest,
  HintResponse,
  LeaderboardResponse,
  NewAchievement,
  PlayView,
  PostResultRequest,
  PostResultResponse,
  PrefsRequest,
  SeenRequest,
  StateResponse,
  StatsResponse,
  TeaserResponse,
  TimeRequest,
  WordRequest,
  WordResponse,
} from "../../shared/api";
import type { Goal, Mode } from "../../shared/rules";
import {
  achievementList,
  coreLeft,
  displayScore,
  gridRows,
  hintPool,
  maxPoints,
  pickHint,
  progress,
  quickReject,
  rankFor,
} from "../../shared/rules";
import { formatLongDate, puzzleNumberFor } from "../../shared/dates";
import { computeStats } from "../../shared/stats";
import { buildResultText } from "../../shared/shareText";
import { BUILD_LABEL } from "../../shared/build";
import { findPuzzle, playableDates, puzzleView, sourceFor, todayKey, visibleCorePool } from "../core/puzzles";
import type { ServerPuzzle } from "../core/puzzles";
import { findExisting } from "../core/dailyPost";
import { setStreakFlair } from "../core/flair";
import { finishedCount, loadLeaderboard, recordScore } from "../core/leaderboard";
import {
  currentUserId,
  freshPlay,
  loadAchievements,
  loadFinished,
  loadFlairPref,
  loadPlay,
  loadPlays,
  loadPostedComment,
  loadPrefs,
  recordAchievements,
  recordFinished,
  saveFlairPref,
  savePlay,
  savePostedComment,
  savePrefs,
} from "../core/saved";
import type { SavedPlay } from "../core/saved";

export const api = new Hono();

const fail = (message: string) => ({ type: "error", message }) satisfies ErrorResponse;
const MAX_ACTIVE_MS = 24 * 3600 * 1000;

const asMode = (v: unknown): Mode => (v === "hard" ? "hard" : "normal");
const asGoal = (v: unknown): Goal => (v === "all" ? "all" : "ten");

async function currentUsername(): Promise<string | null> {
  return context.username ?? (await reddit.getCurrentUsername()) ?? null;
}

// Which day a request is about: an explicit date (Archive), else the day stored on the post, else today.
function requestedDate(query: string | undefined): string {
  if (query) return query;
  const fromPost = context.postData?.dateKey;
  return typeof fromPost === "string" ? fromPost : todayKey();
}

// Active time only ever goes up, and is capped so a bad value can't do anything odd.
function mergeTime(saved: number, incoming: unknown): number {
  const n = Number(incoming);
  if (!Number.isFinite(n)) return saved;
  return Math.max(saved, Math.min(MAX_ACTIVE_MS, Math.floor(n)));
}

// A signed-out player's play, sent by the client. Only valid words are kept, in order.
function sanitizePlay(raw: PlayView | undefined, puzzle: ServerPuzzle): SavedPlay | null {
  if (!raw || typeof raw !== "object") return null;
  const seen = new Set<string>();
  const found: string[] = [];
  for (const w of Array.isArray(raw.found) ? raw.found : []) {
    if (typeof w === "string" && puzzle.wordSet.has(w) && !seen.has(w)) {
      seen.add(w);
      found.push(w);
    }
  }
  const play: SavedPlay = {
    v: 1,
    found,
    hints: Math.max(0, Math.min(999, Math.floor(Number(raw.hints) || 0))),
    mode: asMode(raw.mode),
    goal: asGoal(raw.goal),
    done: raw.done === true,
    activeMs: mergeTime(0, raw.activeMs),
    achievements: Array.isArray(raw.achievements) ? raw.achievements.filter((a) => typeof a === "string") : [],
  };
  if (raw.coreDone) {
    play.coreDone = true;
    play.coreMs = mergeTime(0, raw.coreMs);
  }
  return play;
}

// The day's play: saved in Redis for a signed-in player, carried by the client otherwise.
async function playFor(userId: string | undefined, dateKey: string, puzzle: ServerPuzzle, carried?: PlayView): Promise<SavedPlay> {
  if (userId) {
    const saved = await loadPlay(userId, dateKey);
    if (saved) return saved;
    const prefs = await loadPrefs(userId);
    return freshPlay(prefs.mode, prefs.goal);
  }
  return sanitizePlay(carried, puzzle) ?? freshPlay("normal", "ten");
}

function toView(play: SavedPlay, puzzle: ServerPuzzle): PlayView {
  return { ...play, foundCore: play.found.filter((w) => puzzle.inCorePool(w)) };
}

// Freeze the core time once every core word is in. Returns true the first time it happens.
function checkCore(play: SavedPlay, puzzle: ServerPuzzle): boolean {
  if (play.coreDone || coreLeft(puzzle, play.found) > 0) return false;
  play.coreDone = true;
  play.coreMs = play.activeMs || 0;
  return true;
}

// Marks newly met achievements on the play and returns them.
function newAchievements(puzzle: ServerPuzzle, play: SavedPlay, streakNow: number | null): NewAchievement[] {
  const got = achievementList(puzzle, play, play.goal, streakNow).filter((a) => a.ok && !play.achievements.includes(a.id));
  play.achievements = [...play.achievements, ...got.map((a) => a.id)];
  return got.map(({ id, name, desc }) => ({ id, name, desc }));
}

// Ends the day: the server works out the score from the saved words, hints and goal.
async function finishPlay(userId: string | undefined, dateKey: string, puzzle: ServerPuzzle, play: SavedPlay): Promise<NewAchievement[]> {
  play.done = true;
  const p = progress(puzzle, play.found, play.goal);
  play.score = displayScore(play.found, puzzle, play.goal, play.hints, true);
  play.rank = rankFor(p);
  play.maxPoints = maxPoints(puzzle, play.goal);
  play.goalTotal = p.goal;
  play.goalFound = p.goal - p.remaining;
  play.grid = gridRows(puzzle, play.found, play.goal);
  play.finishedAt = Date.now();
  checkCore(play, puzzle);
  if (!userId) return newAchievements(puzzle, play, null);

  const today = todayKey();
  await recordFinished(userId, dateKey, play.score);
  const stats = computeStats(await loadFinished(userId), today);
  const got = newAchievements(puzzle, play, dateKey === today ? stats.currentStreak : null);
  await savePlay(userId, dateKey, play);
  await recordAchievements(userId, got, dateKey);
  const username = await currentUsername();
  if (username) {
    await recordScore(username, dateKey, play.score, play.finishedAt, play.mode === "hard");
    if (await loadFlairPref(userId)) await setStreakFlair(username, stats);
  }
  return got;
}

function resultTextFor(dateKey: string, puzzle: ServerPuzzle, play: SavedPlay): string {
  return buildResultText({ dateKey, source: puzzle.source, mode: play.mode, score: play.score ?? 0, grid: play.grid ?? [] });
}

api.get("/state", async (c) => {
  const dateKey = requestedDate(c.req.query("date"));
  const found = findPuzzle(dateKey);
  if (!found.ok) return c.json(fail(found.message), 404);
  const { puzzle } = found;

  const userId = currentUserId();
  const [saved, prefs, username] = await Promise.all([
    userId ? loadPlay(userId, dateKey) : Promise.resolve(null),
    loadPrefs(userId),
    userId ? currentUsername() : Promise.resolve(null),
  ]);
  const play = saved ?? freshPlay(prefs.mode, prefs.goal);

  return c.json<StateResponse>({
    type: "state",
    dateKey,
    todayKey: todayKey(),
    isToday: dateKey === todayKey(),
    puzzleNumber: puzzleNumberFor(dateKey),
    longDate: formatLongDate(dateKey),
    build: BUILD_LABEL,
    signedIn: Boolean(userId),
    username,
    puzzle: puzzleView(puzzle, play.done),
    play: toView(play, puzzle),
    prefs,
  });
});

api.post("/word", async (c) => {
  const body = await c.req.json<WordRequest>().catch(() => null);
  if (!body) return c.json(fail("Bad request."), 400);
  const found = findPuzzle(String(body.dateKey));
  if (!found.ok) return c.json(fail(found.message), 404);
  const { puzzle } = found;

  const userId = currentUserId();
  const play = await playFor(userId, body.dateKey, puzzle, body.play);
  if (play.done) return c.json(fail("This puzzle is already finished."), 409);

  const word = String(body.word ?? "").trim().toLowerCase().slice(0, 40);
  const reject = (message: string) => c.json<WordResponse>({ type: "rejected", message });
  const quick = quickReject(word, puzzle.source, play.found);
  if (quick) return reject(quick);
  if (puzzle.blockedHere.includes(word)) return reject("Not accepted.");
  if (!puzzle.wordSet.has(word)) return reject(`Not in the word list: ${word}.`);

  // The first word locks the day's mode and goal.
  if (play.found.length === 0) {
    play.mode = asMode(body.mode);
    play.goal = asGoal(body.goal);
  }
  play.activeMs = mergeTime(play.activeMs, body.activeMs);
  play.found.push(word);
  const coreNow = checkCore(play, puzzle);
  const achievements = newAchievements(puzzle, play, null);
  if (play.found.length === puzzle.words.length) {
    if (userId) await recordAchievements(userId, achievements, body.dateKey);
    achievements.push(...(await finishPlay(userId, body.dateKey, puzzle, play)));
  } else if (userId) {
    await savePlay(userId, body.dateKey, play);
    await recordAchievements(userId, achievements, body.dateKey);
  }

  return c.json<WordResponse>({
    type: "accepted",
    word,
    play: toView(play, puzzle),
    coreNow,
    achievements,
    corePool: visibleCorePool(puzzle, play.done),
  });
});

api.post("/hint", async (c) => {
  const body = await c.req.json<HintRequest>().catch(() => null);
  if (!body) return c.json(fail("Bad request."), 400);
  const found = findPuzzle(String(body.dateKey));
  if (!found.ok) return c.json(fail(found.message), 404);
  const { puzzle } = found;

  const userId = currentUserId();
  const play = await playFor(userId, body.dateKey, puzzle, body.play);
  const reply = (text: string | null, message: string, noCost: boolean) =>
    c.json<HintResponse>({ type: "hint", text, message, noCost, play: toView(play, puzzle) });

  if (play.done || displayScore(play.found, puzzle, play.goal, play.hints, false) <= 0) return reply(null, "", true);
  const pool = hintPool(puzzle, play.found);
  if (!pool.words.length) return reply(null, "", true);
  const typed = String(body.typed ?? "").trim().toLowerCase().slice(0, 40);
  const pick = pickHint(typed, pool);
  if (!pick) return reply(null, "No hint fits what's typed. Clear the box for a hint.", true);
  if (!pick.noCost) {
    play.hints += 1;
    if (userId) await savePlay(userId, body.dateKey, play);
  }
  return reply(pick.text, pick.message, pick.noCost);
});

api.post("/finish", async (c) => {
  const body = await c.req.json<FinishRequest>().catch(() => null);
  if (!body) return c.json(fail("Bad request."), 400);
  const found = findPuzzle(String(body.dateKey));
  if (!found.ok) return c.json(fail(found.message), 404);
  const { puzzle } = found;

  const userId = currentUserId();
  const play = await playFor(userId, body.dateKey, puzzle, body.play);
  let achievements: NewAchievement[] = [];
  if (!play.done) {
    play.activeMs = mergeTime(play.activeMs, body.activeMs);
    achievements = await finishPlay(userId, body.dateKey, puzzle, play);
  }
  return c.json<FinishResponse>({
    type: "finished",
    play: toView(play, puzzle),
    achievements,
    corePool: visibleCorePool(puzzle, true),
    resultText: resultTextFor(body.dateKey, puzzle, play),
  });
});

// Active play time, sent every few seconds of play.
api.post("/time", async (c) => {
  const body = await c.req.json<TimeRequest>().catch(() => null);
  const userId = currentUserId();
  if (!body || !userId) return c.json({ type: "ok" });
  const found = findPuzzle(String(body.dateKey));
  if (!found.ok) return c.json({ type: "ok" });
  const play = await loadPlay(userId, body.dateKey);
  if (!play || play.done || play.coreDone) return c.json({ type: "ok" });
  const next = mergeTime(play.activeMs, body.activeMs);
  if (next !== play.activeMs) {
    play.activeMs = next;
    await savePlay(userId, body.dateKey, play);
  }
  return c.json({ type: "ok" });
});

// Mode and goal for days not yet started.
api.post("/prefs", async (c) => {
  const body = await c.req.json<PrefsRequest>().catch(() => null);
  const userId = currentUserId();
  if (!body || !userId) return c.json({ type: "ok" });
  const prefs = await loadPrefs(userId);
  if (body.mode) prefs.mode = asMode(body.mode);
  if (body.goal) prefs.goal = asGoal(body.goal);
  await savePrefs(userId, prefs);
  return c.json({ type: "ok" });
});

// Tips, the day's intro and the walkthrough: remembered so they show once.
api.post("/seen", async (c) => {
  const body = await c.req.json<SeenRequest>().catch(() => null);
  const userId = currentUserId();
  if (!body || !userId) return c.json({ type: "ok" });
  const prefs = await loadPrefs(userId);
  const key = String(body.key ?? "").slice(0, 32);
  if (body.kind === "tip" && key && !prefs.tips.includes(key)) prefs.tips.push(key);
  if (body.kind === "intro") prefs.introSeen = key;
  if (body.kind === "tutorial") prefs.tutorialSeen = true;
  await savePrefs(userId, prefs);
  return c.json({ type: "ok" });
});

api.get("/stats", async (c) => {
  const userId = currentUserId();
  const [outcomes, achievements, flairOn] = await Promise.all([
    userId ? loadFinished(userId) : Promise.resolve([]),
    userId ? loadAchievements(userId) : Promise.resolve([]),
    userId ? loadFlairPref(userId) : Promise.resolve(false),
  ]);
  return c.json<StatsResponse>({ type: "stats", signedIn: Boolean(userId), stats: computeStats(outcomes, todayKey()), achievements, flairOn });
});

// Past puzzles, newest first, with this player's status on each.
api.get("/archive", async (c) => {
  const userId = currentUserId();
  const today = todayKey();
  const dates = playableDates().filter((d) => d < today);
  const plays = userId ? await loadPlays(userId, dates) : dates.map(() => null);
  return c.json<ArchiveResponse>({
    type: "archive",
    todayKey: today,
    signedIn: Boolean(userId),
    days: dates.map((dateKey, i) => {
      const play = plays[i];
      return {
        dateKey,
        puzzleNumber: puzzleNumberFor(dateKey),
        source: sourceFor(dateKey) ?? "",
        status: play?.done ? "done" : play && play.found.length ? "started" : "new",
        score: play?.done ? (play.score ?? 0) : null,
      };
    }),
  });
});

// Inline feed preview: the source word, how many finished, and this player's progress.
api.get("/teaser", async (c) => {
  const dateKey = requestedDate(c.req.query("date"));
  const found = findPuzzle(dateKey);
  if (!found.ok) return c.json(fail(found.message), 404);
  const userId = currentUserId();
  const [play, outcomes, count] = await Promise.all([
    userId ? loadPlay(userId, dateKey) : Promise.resolve(null),
    userId ? loadFinished(userId) : Promise.resolve([]),
    finishedCount(dateKey),
  ]);
  return c.json<TeaserResponse>({
    type: "teaser",
    dateKey,
    isToday: dateKey === todayKey(),
    puzzleNumber: puzzleNumberFor(dateKey),
    longDate: formatLongDate(dateKey),
    source: found.puzzle.source,
    wordCount: found.puzzle.words.length,
    finishedCount: count,
    signedIn: Boolean(userId),
    you: userId
      ? {
          done: Boolean(play?.done),
          found: play?.found.length ?? 0,
          score: play?.done ? (play.score ?? 0) : null,
          currentStreak: computeStats(outcomes, todayKey()).currentStreak,
        }
      : null,
  });
});

// Top 10 and the player's own rank, once they have finished that day.
api.get("/leaderboard", async (c) => {
  const dateKey = requestedDate(c.req.query("date"));
  const found = findPuzzle(dateKey);
  if (!found.ok) return c.json(fail(found.message), 404);
  const userId = currentUserId();
  const play = userId ? await loadPlay(userId, dateKey) : null;
  if (!userId || !play?.done) {
    return c.json<LeaderboardResponse>({ type: "leaderboard", dateKey, locked: true, total: 0, entries: [], you: null });
  }
  return c.json<LeaderboardResponse>(await loadLeaderboard(dateKey, await currentUsername()));
});

// Posts the player's spoiler-free result as a comment on that day's post, from their own
// account. If Reddit would post it as the app instead, it is removed and the client copies.
api.post("/post-result", async (c) => {
  const body = await c.req.json<PostResultRequest>().catch(() => null);
  if (!body) return c.json(fail("Bad request."), 400);
  const found = findPuzzle(String(body.dateKey));
  if (!found.ok) return c.json(fail(found.message), 404);

  const userId = currentUserId();
  const username = await currentUsername();
  const play = userId ? await loadPlay(userId, body.dateKey) : null;
  if (!userId || !username || !play?.done) return c.json(fail("Finish the puzzle first."), 409);

  const reply = (status: PostResultResponse["status"], message: string) => c.json<PostResultResponse>({ type: "post-result", status, message });
  if (await loadPostedComment(userId, body.dateKey)) return reply("already", "You already posted your result for this puzzle.");
  const postId = await findExisting(body.dateKey);
  if (!postId) return reply("no-post", "There is no post for this puzzle to comment on.");

  // Two spaces before each line break keep the rows on separate lines in Reddit markdown.
  const text = resultTextFor(body.dateKey, found.puzzle, play)
    .split("\n")
    .map((line) => (line ? `${line}  ` : line))
    .join("\n");
  try {
    const comment = await reddit.submitComment({ id: postId as `t3_${string}`, text, runAs: "USER" });
    if (comment.authorName.toLowerCase() !== username.toLowerCase()) {
      await comment.delete().catch(() => undefined);
      return reply("fallback", "Reddit would not post it from your account yet. Copy it instead.");
    }
    await savePostedComment(userId, body.dateKey, comment.id);
    return reply("posted", "Posted to the comments.");
  } catch (error) {
    console.error(`Could not post a result comment: ${error}`);
    return reply("fallback", "Could not post it from your account. Copy it instead.");
  }
});

// Opt-in: show the player's streak as their flair in this community.
api.post("/flair", async (c) => {
  const body = await c.req.json<FlairRequest>().catch(() => null);
  const userId = currentUserId();
  const username = await currentUsername();
  if (!body || !userId || !username) return c.json(fail("Log in to Reddit first."), 409);
  const reply = (enabled: boolean, ok: boolean, message: string) => c.json<FlairResponse>({ type: "flair", enabled, ok, message });
  if (!body.enabled) {
    await saveFlairPref(userId, false);
    return reply(false, true, "Flair is off.");
  }
  const stats = computeStats(await loadFinished(userId), todayKey());
  if (await setStreakFlair(username, stats)) {
    await saveFlairPref(userId, true);
    return reply(true, true, "Your streak is now your flair here.");
  }
  return reply(false, false, "This community does not allow the app to set flair.");
});
