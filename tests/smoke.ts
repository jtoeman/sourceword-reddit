// Runs the real server routes against an in-memory Redis and a fake Reddit. `npm run test:smoke`
import { test } from "node:test";
import assert from "node:assert/strict";
import { context, fake } from "@devvit/web/server";
import { api } from "../src/server/routes/api";
import { menu } from "../src/server/routes/menu";
import { scheduler } from "../src/server/routes/scheduler";
import { ensurePostFor, PINNED_COMMENT } from "../src/server/core/dailyPost";
import { buildPuzzle, findPuzzle, puzzleView, todayKey } from "../src/server/core/puzzles";
import { packScore, unpackScore } from "../src/server/core/leaderboard";
import { displayScore, fitsSource } from "../src/shared/rules";
import { addDays, postTitleFor } from "../src/shared/dates";

const today = todayKey();
const found = findPuzzle(today);
assert.ok(found.ok, "today's puzzle must exist in the bundled data");
const puzzle = found.puzzle;
const words = puzzle.words;

const get = (path: string) => api.request(path);
const post = (path: string, body: unknown) =>
  api.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const word = async (w: string, extra: Record<string, unknown> = {}) =>
  (await post("/word", { dateKey: today, word: w, activeMs: 1000, mode: "normal", goal: "ten", ...extra })).json();

test("state sends the day's words but no curated core and no future days", async () => {
  const res = await get("/state");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.dateKey, today);
  assert.equal(body.puzzle.source, puzzle.source);
  assert.deepEqual(body.puzzle.words, words);
  assert.equal(body.play.found.length, 0);
  assert.equal(body.play.done, false);
  assert.equal((await get(`/state?date=${addDays(today, 1)}`)).status, 404);
  assert.equal((await get("/state?date=2026-10-14")).status, 404);
  assert.equal((await get("/state?date=nope")).status, 404);
});

test("a curated core list stays on the server until the day is finished", () => {
  const p = buildPuzzle({ v: 1, dateKey: "2026-10-15", source: "beginner", core: ["begin", "being", "binge", "zzzz"] });
  assert.equal(p.curated, true);
  assert.deepEqual(p.curatedList.sort(), ["begin", "being", "binge"]);
  assert.equal(puzzleView(p, false).corePool, null);
  assert.deepEqual(puzzleView(p, true).corePool?.sort(), ["begin", "being", "binge"]);
  assert.deepEqual(p.coreGoal, { 5: 3 });
});

test("bad words are refused with the web version's messages", async () => {
  const notIn = "abcdefghijklmnopqrstuvwxyz".split("").find((ch) => !puzzle.source.includes(ch))!;
  assert.equal((await word("abc")).message, "Too short. 4 letters minimum.");
  assert.equal((await word(puzzle.source)).message, "That's the source word.");
  assert.equal((await word(`${puzzle.source.slice(0, 3)}${notIn}`)).message, "Uses a letter not in the source word.");
  const fake = [...puzzle.source].reverse().join("").slice(0, 4);
  if (!puzzle.wordSet.has(fake) && !puzzle.blockedHere.includes(fake) && fitsSource(fake, puzzle.source)) {
    assert.equal((await word(fake)).message, `Not in the word list: ${fake}.`);
  }
});

test("the first word locks mode and goal; words are saved in order", async () => {
  const first = await word(words[0]!, { mode: "hard", goal: "all" });
  assert.equal(first.type, "accepted");
  assert.equal(first.play.mode, "hard");
  assert.equal(first.play.goal, "all");
  assert.ok(first.achievements.some((a: { id: string }) => a.id === "first_word"));
  const second = await word(words[1]!, { mode: "normal", goal: "ten" });
  assert.equal(second.play.mode, "hard");
  assert.equal(second.play.goal, "all");
  assert.deepEqual(second.play.found, [words[0], words[1]]);
  assert.equal((await word(words[0]!)).message, `Already found: ${words[0]}.`);
  const state = await (await get("/state")).json();
  assert.deepEqual(state.play.found, [words[0], words[1]]);
});

test("hints run on the server and cost a point", async () => {
  const res = await (await post("/hint", { dateKey: today, typed: "" })).json();
  assert.equal(res.type, "hint");
  assert.equal(res.text.length, 1);
  assert.equal(res.play.hints, 1);
  const free = await (await post("/hint", { dateKey: today, typed: words[2] })).json();
  assert.equal(free.noCost, true);
  assert.equal(free.play.hints, 1);
});

test("finishing scores on the server, from the saved words, and fills stats, archive and leaderboard", async () => {
  const res = await (await post("/finish", { dateKey: today, activeMs: 5000, score: 9999 })).json();
  assert.equal(res.type, "finished");
  const expected = displayScore([words[0]!, words[1]!], puzzle, "all", 1, true);
  assert.equal(res.play.score, expected);
  assert.equal(res.play.done, true);
  assert.ok(res.resultText.startsWith("Sourceword #"));
  assert.ok(!res.resultText.includes(words[0]!), "the result text has no found words");

  const stats = await (await get("/stats")).json();
  assert.equal(stats.stats.played, 1);
  assert.equal(stats.stats.currentStreak, 1);
  assert.equal(stats.stats.bestScore, expected);
  assert.ok(stats.achievements.length >= 1);

  const lb = await (await get(`/leaderboard?date=${today}`)).json();
  assert.equal(lb.locked, false);
  assert.equal(lb.you.rank, 1);
  assert.equal(lb.you.score, expected);
  assert.equal(lb.you.hard, true);

  assert.equal((await post("/word", { dateKey: today, word: words[3] })).status, 409);
  const again = await (await post("/finish", { dateKey: today, activeMs: 1 })).json();
  assert.equal(again.play.score, expected, "finishing twice changes nothing");
});

test("the archive lists past days with this player's status", async () => {
  const res = await (await get("/archive")).json();
  assert.ok(res.days.length > 0);
  assert.ok(res.days.every((d: { dateKey: string }) => d.dateKey < today));
  const past = res.days[0].dateKey;
  const pastState = await (await get(`/state?date=${past}`)).json();
  assert.equal(pastState.isToday, false);
  assert.equal(pastState.play.done, false);
});

test("signed-out players can play with their own carried play, and nothing is saved", async () => {
  context.userId = undefined;
  try {
    const first = await word(words[0]!, { play: undefined });
    assert.equal(first.type, "accepted");
    const second = await word(words[1]!, { play: first.play });
    assert.deepEqual(second.play.found, [words[0], words[1]]);
    const forged = await word(words[2]!, { play: { ...second.play, found: [...second.play.found, "notaword"] } });
    assert.deepEqual(forged.play.found, [words[0], words[1], words[2]]);
    const fin = await (await post("/finish", { dateKey: today, activeMs: 0, play: forged.play })).json();
    assert.equal(fin.play.score, displayScore([words[0]!, words[1]!, words[2]!], puzzle, "ten", 0, true));
    const lb = await (await get(`/leaderboard?date=${today}`)).json();
    assert.equal(lb.locked, true);
  } finally {
    context.userId = "t2_tester";
  }
});

test("leaderboard: higher score first, ties go to the earlier finish", () => {
  const t = Date.parse("2026-12-09T12:00:00Z");
  assert.ok(packScore(30, t + 9_000_000) > packScore(29, t));
  assert.ok(packScore(30, t) > packScore(30, t + 60_000));
  assert.equal(unpackScore(packScore(42, Date.now())), 42);
});

test("the daily job makes today's post once, with its date, title and a pinned comment", async () => {
  const res = await scheduler.request("/daily-post", { method: "POST" });
  assert.equal(res.status, 200);
  assert.equal(fake.posts.length, 1);
  assert.equal(fake.posts[0]!.title, postTitleFor(today));
  assert.deepEqual(fake.posts[0]!.postData, { dateKey: today });
  assert.equal(fake.comments[0]!.text, PINNED_COMMENT);
  assert.equal(fake.comments[0]!.stickied, true);
  await scheduler.request("/daily-post", { method: "POST" });
  await menu.request("/post-create", { method: "POST" });
  assert.equal(fake.posts.length, 1);
});

test("a day with no puzzle gets no post (no fallback)", async () => {
  const res = await ensurePostFor("2099-01-01");
  assert.equal(res.status, "skipped");
  assert.equal(fake.posts.length, 1);
});

test("an old post still opens its own day", async () => {
  const past = addDays(today, -3);
  context.postData = { dateKey: past };
  try {
    const state = await (await get("/state")).json();
    assert.equal(state.dateKey, past);
  } finally {
    context.postData = undefined;
  }
});

test("post my result comments from the player's account, once, with no found words", async () => {
  const res = await (await post("/post-result", { dateKey: today })).json();
  assert.equal(res.status, "posted");
  const comment = fake.comments[fake.comments.length - 1]!;
  assert.ok(comment.text.startsWith("Sourceword #"));
  assert.ok(!comment.text.includes(words[0]!));
  assert.ok(!comment.text.includes("http"));
  const again = await (await post("/post-result", { dateKey: today })).json();
  assert.equal(again.status, "already");
});

test("streak flair is opt-in", async () => {
  const on = await (await post("/flair", { enabled: true })).json();
  assert.equal(on.enabled, true);
  assert.equal(fake.flairs[fake.flairs.length - 1]!.text, "🔥 1");
  const off = await (await post("/flair", { enabled: false })).json();
  assert.equal(off.enabled, false);
});

test("the teaser shows the source word and progress, and seen flags are remembered", async () => {
  const t = await (await get("/teaser")).json();
  assert.equal(t.source, puzzle.source);
  assert.equal(t.you.done, true);
  assert.equal(t.finishedCount, 1);
  await post("/seen", { kind: "tutorial", key: "1" });
  await post("/seen", { kind: "tip", key: "score" });
  const state = await (await get(`/state?date=${addDays(today, -1)}`)).json();
  assert.equal(state.prefs.tutorialSeen, true);
  assert.deepEqual(state.prefs.tips, ["score"]);
});
