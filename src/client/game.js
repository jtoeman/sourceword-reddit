// Sourceword for Reddit: the game page. Ported from the web version's app.js (build 0.3.0-b61).
// Plain JavaScript and the DOM, no framework. The rules live in ../shared/rules.ts so the server
// scores with the same code. Saved play, stats and achievements live on the server (Redis);
// signed-out players can play, but nothing is saved for them.
import {
  bonusSlots,
  bonusTip,
  countByLength,
  displayScore,
  letterCounts,
  pointsForLength,
  progress,
  quickReject,
  scorePlay,
  splitCore,
  splitFound,
} from "../shared/rules.ts";
import { fmtTime, formatCountdown, secondsUntilMidnightET, shortDate } from "../shared/dates.ts";
import { buildResultText, buildStatsText } from "../shared/shareText.ts";
import * as api from "./api.js";
import { openTutorial } from "./tutorial.js";

const MODES = ["normal", "hard"];
const GOALS = ["ten", "all"];

const $ = (id) => document.getElementById(id);
const el = {
  form: $("guess-form"),
  input: $("guess"),
  button: $("enter-btn"),
  hint: $("hint"),
  message: $("message"),
  score: $("score"),
  count: $("count"),
  found: $("found"),
  bonuses: $("bonuses"),
  source: $("source"),
  finish: $("finish"),
  doneConfirm: $("done-confirm"),
  doneBody: $("done-body"),
  doneCancel: $("done-cancel"),
  doneOk: $("done-ok"),
  coreModal: $("core-modal"),
  coreText: $("core-text"),
  coreKeep: $("core-keep"),
  coreDone: $("core-done"),
  build: $("build"),
  date: $("date"),
  settingsBtn: $("settings-btn"),
  settings: $("settings"),
  settingsClose: $("settings-close"),
  rank: $("rank"),
  statsBtn: $("stats-btn"),
  stats: $("stats"),
  statsSignedOut: $("stats-signed-out"),
  statPlayed: $("stat-played"),
  statStreak: $("stat-streak"),
  statBest: $("stat-best"),
  statBestScore: $("stat-best-score"),
  achList: $("ach-list"),
  achEmpty: $("ach-empty"),
  flairRow: $("flair-row"),
  flairOn: $("flair-on"),
  flairOff: $("flair-off"),
  flairNote: $("flair-note"),
  toasts: $("toasts"),
  results: $("results"),
  resScore: $("res-score"),
  resRank: $("res-rank"),
  resCore: $("res-core"),
  resTime: $("res-time"),
  resHints: $("res-hints"),
  resMax: $("res-max"),
  statsClose: $("stats-close"),
  statsShare: $("stats-share"),
  statsNote: $("stats-note"),
  timer: $("timer"),
  guessMirror: $("guess-mirror"),
  tip: $("tip"),
  tipText: $("tip-text"),
  tipOk: $("tip-ok"),
  shareText: $("share-text"),
  postBtn: $("post-btn"),
  copyBtn: $("copy-btn"),
  shareNote: $("share-note"),
  nextPuzzle: $("next-puzzle"),
  leaderboard: $("leaderboard"),
  archiveBtn: $("archive-btn"),
  archive: $("archive"),
  archiveList: $("archive-list"),
  archiveClose: $("archive-close"),
  todayBtn: $("today-btn"),
  howtoBtn: $("howto-btn"),
  welcome: $("welcome"),
  welcomeBody: $("welcome-body"),
  welcomeOk: $("welcome-ok"),
  lengths: $("lengths"),
  goalAll: $("goal-all"),
  goalTen: $("goal-ten"),
  modeNormal: $("mode-normal"),
  modeHard: $("mode-hard"),
  lockNote: $("lock-note"),
  bonusHead: $("bonus-head"),
};

// The day on screen. Set by loadDay().
let S = null; // { dateKey, todayKey, isToday, puzzleNumber, signedIn, view, play, puzzle }
let prefs = { mode: "normal", goal: "ten", tips: [], introSeen: null, tutorialSeen: false };
let busy = false; // one server call for a guess, hint or finish at a time

// Mode and goal for the day: locked once it has a word, else the player's preference.
function started() {
  return Boolean(S && (S.play.done || S.play.found.length > 0));
}
function MODE() {
  return started() ? S.play.mode : prefs.mode;
}
function GOAL() {
  return started() ? S.play.goal : prefs.goal;
}

// The rules' view of the day. A curated core stays on the server until the day is finished, so
// for found words the client goes by what the server said (foundCore).
function makePuzzle(view, play) {
  const pool = view.corePool ? new Set(view.corePool) : null;
  const foundCore = new Set(play.foundCore);
  return {
    source: view.source,
    words: view.words,
    wordSet: new Set(view.words),
    curated: view.curated,
    inCorePool: (w) => (pool ? pool.has(w) : foundCore.has(w)),
    coreGoal: view.coreGoal,
  };
}

function applyPlay(play, corePool) {
  S.play = play;
  if (corePool !== undefined) S.view = { ...S.view, corePool };
  S.puzzle = makePuzzle(S.view, S.play);
  if (timed) timed.play = S.play;
}

// Signed-out players carry their play in each request.
function carry() {
  return S.signedIn ? {} : { play: S.play };
}

/* ---------- Settings: mode and goal ---------- */

function syncSettings() {
  const mode = MODE();
  const goal = GOAL();
  el.modeNormal.setAttribute("aria-pressed", mode === "normal" ? "true" : "false");
  el.modeHard.setAttribute("aria-pressed", mode === "hard" ? "true" : "false");
  el.goalTen.setAttribute("aria-pressed", goal === "ten" ? "true" : "false");
  el.goalAll.setAttribute("aria-pressed", goal === "all" ? "true" : "false");
  const locked = started();
  for (const b of [el.modeNormal, el.modeHard, el.goalTen, el.goalAll]) {
    b.disabled = locked;
    b.title = locked ? "Set by your first word today." : "";
  }
  el.lockNote.textContent = locked ? "Today's mode and goal are set by your first word. Changes apply to your next puzzle." : "Your first word locks today's mode and goal.";
}

function setPref(kind, value) {
  if (started() || prefs[kind] === value) return;
  prefs[kind] = value;
  if (S && S.signedIn) api.savePrefs({ [kind]: value }).catch(() => {});
  syncSettings();
  if (S) render();
}

el.modeNormal.addEventListener("click", () => setPref("mode", "normal"));
el.modeHard.addEventListener("click", () => setPref("mode", "hard"));
el.goalTen.addEventListener("click", () => setPref("goal", "ten"));
el.goalAll.addEventListener("click", () => setPref("goal", "all"));

/* ---------- Drawing ---------- */

// Source word as letter spans. Letters the typed text uses are dimmed.
function renderSource(source, typed) {
  const avail = letterCounts(typed.toLowerCase().replace(/[^a-z]/g, ""));
  el.source.innerHTML = "";
  for (const ch of source) {
    const span = document.createElement("span");
    span.textContent = ch;
    if (avail[ch]) {
      avail[ch]--;
      span.className = "used";
    }
    el.source.appendChild(span);
  }
}

// Paints the typed letters; letters not in the source word show red and struck through.
function paintGuess() {
  const m = el.guessMirror;
  const typed = el.input.value.toLowerCase();
  const source = S ? S.view.source : "";
  m.textContent = "";
  let wrong = false;
  for (const ch of typed) {
    const span = document.createElement("span");
    span.textContent = ch;
    if (/[a-z]/.test(ch) && !source.includes(ch)) {
      span.className = "bad";
      wrong = true;
    }
    m.appendChild(span);
  }
  m.style.transform = `translateX(${-el.input.scrollLeft}px)`;
  if (wrong) queueTip("letter");
}

function render() {
  const { puzzle, play } = S;
  const goal = GOAL();
  const result = scorePlay(play.found, puzzle, goal, play.hints, play.done);
  const { core, extra } = splitFound(play.found, puzzle, goal);

  el.found.innerHTML = "";
  const latest = play.found[play.found.length - 1]; // the most recent guess is highlighted
  const sorted = core.slice().sort((a, b) => a.length - b.length || a.localeCompare(b));
  for (const w of sorted) {
    const li = document.createElement("li");
    if (w === latest) li.classList.add("latest");
    li.textContent = `${w} (${pointsForLength(w.length)})`;
    el.found.appendChild(li);
  }
  // Once the day is over, the words not found are shown in italics.
  if (play.done) {
    const missed = puzzle.words.filter((w) => !play.found.includes(w)).sort((a, b) => a.length - b.length || a.localeCompare(b));
    for (const w of missed) {
      const li = document.createElement("li");
      li.className = "missed";
      li.textContent = `${w} (${pointsForLength(w.length)})`;
      li.setAttribute("aria-label", `${w}, missed`);
      el.found.appendChild(li);
    }
  }

  el.bonuses.innerHTML = "";
  // Completed bonuses first (slots, then extra bonus words), open slots last.
  const addBonus = (text, cls, tip) => {
    const li = document.createElement("li");
    li.textContent = text;
    if (cls) li.className = cls;
    if (tip) li.dataset.tip = tip;
    el.bonuses.appendChild(li);
  };
  for (const s of result.slots) if (s.filled) addBonus(`✓ ${s.label} (bonus!) (${s.points})`, "filled", bonusTip(s.label, goal));
  const extraSorted = extra.slice().sort((a, b) => a.length - b.length || a.localeCompare(b));
  for (const w of extraSorted) addBonus(`✓ ${w} (bonus!) (${pointsForLength(w.length)})`, w === latest ? "filled latest" : "filled", "Extra word: any valid word of 4 letters or more counts toward your score.");
  for (const s of result.slots) if (!s.filled && !s.secret) addBonus(`${s.label} (bonus!) (${s.points})`, "", bonusTip(s.label, goal));

  el.score.textContent = displayScore(play.found, puzzle, goal, play.hints, play.done);

  if (MODE() === "hard") {
    el.count.textContent = play.found.length;
    el.lengths.hidden = true;
    el.rank.hidden = true;
    el.bonuses.hidden = true;
    el.bonusHead.hidden = true;
  } else {
    const p = progress(puzzle, play.found, goal);
    el.bonuses.hidden = false;
    el.bonusHead.hidden = false;
    el.count.textContent = `${p.goal - p.remaining}/${p.goal}`;
    el.rank.textContent = ""; // milestone copy is off the game screen for now (results still show it)
    el.rank.hidden = true;
    el.lengths.hidden = false;
    el.lengths.textContent = "";
    p.perLength.forEach(({ n, left }, i) => {
      if (i) el.lengths.appendChild(document.createTextNode(", "));
      el.lengths.appendChild(document.createTextNode(`${n}-letter (`));
      const count = document.createElement("span");
      count.className = "length-count";
      count.textContent = String(left);
      el.lengths.appendChild(count);
      el.lengths.appendChild(document.createTextNode(")"));
    });
  }

  const over = play.done;
  el.input.disabled = over;
  el.button.disabled = over;
  el.finish.disabled = over;
  const wordsLeft = puzzle.words.length - play.found.length;
  el.hint.disabled = over || wordsLeft <= 0 || displayScore(play.found, puzzle, goal, play.hints, false) <= 0;
  syncSettings();
  showTime();
  return result;
}

/* ---------- Messages, tips and toasts ---------- */

// Success message: the word on its own line, then one bullet per thing it earned.
function sayList(head, items) {
  el.message.classList.remove("bad");
  el.message.innerHTML = "";
  const p = document.createElement("p");
  p.textContent = head;
  el.message.appendChild(p);
  if (items.length) {
    const ul = document.createElement("ul");
    ul.className = "msg-list";
    for (const text of items) {
      const li = document.createElement("li");
      li.textContent = text;
      ul.appendChild(li);
    }
    el.message.appendChild(ul);
  }
}

function say(text, isBad = false) {
  el.message.textContent = isBad && text ? `✕ ${text}` : text;
  el.message.classList.toggle("bad", isBad);
}

// Tips: short notes that appear the first time the moment comes up, one at a time.
const TIP_TEXT = {
  source: "The source word is the big word at the top. Build words from its letters.",
  letter: "Red letters aren't in the source word. Each letter can be used only as many times as it appears in it.",
  score: "Longer words score more. Found words are listed under Found, with their points.",
  hint: "Stuck? Hint (-1) fills in the next letter of a word you haven't found. Each hint costs a point.",
  bonus: "Bonuses are extra points. They're listed under Bonuses Found, and each one fills once.",
};
let tipQueue = [];
let tipShowing = null;
const tipsSeenHere = new Set();

function tipSeen(key) {
  if (tipsSeenHere.has(key) || prefs.tips.includes(key)) return true;
  try {
    return JSON.parse(localStorage.getItem("sourceword:tips-seen") || "[]").includes(key);
  } catch {
    return false;
  }
}

function markTipSeen(key) {
  tipsSeenHere.add(key);
  if (S && S.signedIn) api.seen("tip", key).catch(() => {});
  try {
    const seen = JSON.parse(localStorage.getItem("sourceword:tips-seen") || "[]");
    if (!seen.includes(key)) seen.push(key);
    localStorage.setItem("sourceword:tips-seen", JSON.stringify(seen));
  } catch {
    // Storage blocked: the server or this visit remembers it.
  }
}

function queueTip(key) {
  if (tipSeen(key) || tipQueue.includes(key) || tipShowing === key) return;
  tipQueue.push(key);
  if (!tipShowing) nextTip();
}

function nextTip() {
  const key = tipQueue.shift();
  if (!key) {
    tipShowing = null;
    el.tip.hidden = true;
    return;
  }
  tipShowing = key;
  el.tipText.textContent = TIP_TEXT[key];
  el.tip.hidden = false;
}

el.tipOk.addEventListener("click", () => {
  if (tipShowing) markTipSeen(tipShowing);
  nextTip();
});

// Short notices at the top of the page. Tap to dismiss; they also fade after a few seconds.
function showToasts(got) {
  for (const a of got) {
    const t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    const title = document.createElement("strong");
    title.textContent = `Achievement: ${a.name}`;
    const detail = document.createElement("span");
    detail.textContent = a.desc;
    t.append(title, detail);
    t.addEventListener("click", () => t.remove());
    el.toasts.appendChild(t);
    setTimeout(() => t.remove(), 4500);
  }
}

function openDialog(d) {
  if (typeof d.showModal === "function") d.showModal();
  else d.setAttribute("open", "");
}

// A tap on the dimmed backdrop closes a dialog.
for (const d of [el.stats, el.settings, el.archive, el.welcome]) {
  d.addEventListener("click", (e) => {
    if (e.target === d) d.close();
  });
}

// Touch screens have no hover, so a tapped bonus chip or (?) shows its tip in the message line.
for (const box of [el.bonuses, el.bonusHead]) {
  box.addEventListener("click", (e) => {
    const t = e.target.closest ? e.target.closest("[data-tip]") : null;
    if (t && box.contains(t)) say(t.dataset.tip);
  });
}

// A tapped tooltip hides until the pointer leaves, so it doesn't stick on the button.
document.addEventListener("click", (e) => {
  const t = e.target.closest ? e.target.closest("[data-tip]") : null;
  if (t) t.classList.add("tip-off");
}, true);
document.addEventListener("pointerout", (e) => {
  const t = e.target.closest ? e.target.closest("[data-tip]") : null;
  if (t && !t.contains(e.relatedTarget)) t.classList.remove("tip-off");
}, true);

/* ---------- Timer ---------- */
// Counts active play time for the day on screen: only while the page is visible and the player
// touched something in the last 60 seconds. It freezes when every core word is found.
const IDLE_LIMIT_MS = 60 * 1000;
const TICK_CAP_MS = 1500; // a longer gap means the device slept, so count at most this much
let lastActivity = 0;
let lastTick = Date.now();
let timed = null; // { dateKey, play } for the day on screen
let unsaved = 0;

function markActivity() {
  lastActivity = Date.now();
}
for (const ev of ["pointerdown", "keydown", "touchstart", "scroll"]) {
  document.addEventListener(ev, markActivity, { capture: true, passive: true });
}

function flushTime() {
  if (timed && unsaved && S && S.signedIn) {
    api.saveTime(timed.dateKey, timed.play.activeMs || 0).catch(() => {});
  }
  unsaved = 0;
}

function showTime() {
  if (!timed) return;
  const p = timed.play;
  el.timer.textContent = p.coreDone ? `Core ${fmtTime(p.coreMs || 0)}` : `Time ${fmtTime(p.activeMs || 0)}`;
}

setInterval(() => {
  const now = Date.now();
  const gap = now - lastTick;
  lastTick = now;
  if (!timed || timed.play.done || timed.play.coreDone) return;
  if (document.visibilityState !== "visible" || now - lastActivity > IDLE_LIMIT_MS) return;
  timed.play.activeMs = (timed.play.activeMs || 0) + Math.min(gap, TICK_CAP_MS);
  unsaved += 1;
  if (unsaved >= 10) flushTime();
  showTime();
}, 1000);

document.addEventListener("visibilitychange", () => {
  lastTick = Date.now();
  flushTime();
});
window.addEventListener("pagehide", flushTime);

/* ---------- Playing ---------- */

el.input.addEventListener("input", () => {
  if (!S) return;
  renderSource(S.view.source, el.input.value);
  paintGuess();
});
el.input.addEventListener("scroll", paintGuess);

el.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!S || S.play.done || busy) return;
  const { puzzle, play } = S;
  const word = el.input.value.trim().toLowerCase();
  el.input.value = "";
  renderSource(puzzle.source, "");
  paintGuess();

  const quick = quickReject(word, puzzle.source, play.found);
  if (quick) return say(quick, true);
  if (S.view.blockedHere.includes(word)) return say("Not accepted.", true);
  if (!puzzle.wordSet.has(word)) return say(`Not in the word list: ${word}.`, true);

  const before = new Set(scorePlay(play.found, puzzle, GOAL(), play.hints, play.done).earned.map((s) => s.id));
  busy = true;
  let res;
  try {
    res = await api.word({ dateKey: S.dateKey, word, activeMs: play.activeMs || 0, mode: MODE(), goal: GOAL(), ...carry() });
  } catch (err) {
    busy = false;
    el.input.value = word;
    renderSource(puzzle.source, word);
    paintGuess();
    return say(`Couldn't check that word. Try again. (${err.message})`, true);
  }
  busy = false;
  if (res.type === "rejected") return say(res.message, true);

  applyPlay(res.play, res.corePool);
  const result = render();
  const earned = result.earned.filter((s) => !before.has(s.id));
  const items = earned.map((s) => `${s.label} (${s.points})`);
  if (res.coreNow) {
    items.push(GOAL() === "ten"
      ? `Core complete in ${fmtTime(S.play.coreMs || 0)}. Bonus words still count.`
      : `All core words found in ${fmtTime(S.play.coreMs || 0)}.`);
  }
  sayList(`${word} (${pointsForLength(word.length)}).`, items);
  showToasts(res.achievements);
  queueTip("score");
  queueTip("hint");
  if (earned.length) queueTip("bonus");

  if (S.play.done) afterFinish();
  else if (res.coreNow) showCoreModal();
});

el.hint.addEventListener("click", async () => {
  if (!S || S.play.done || busy) return;
  const typed = el.input.value.trim().toLowerCase();
  busy = true;
  let res;
  try {
    res = await api.hint({ dateKey: S.dateKey, typed, ...carry() });
  } catch (err) {
    busy = false;
    return say(`Couldn't get a hint. Try again. (${err.message})`, true);
  }
  busy = false;
  if (!res.text) {
    if (res.message) say(res.message, true);
    return;
  }
  el.input.value = res.text;
  renderSource(S.view.source, res.text);
  paintGuess();
  applyPlay(res.play);
  render();
  say(res.message);
  el.input.focus();
});

// "I'm done" asks first, and says what is still to find.
el.finish.addEventListener("click", () => {
  if (!S || S.play.done) return;
  const left = S.puzzle.words.length - S.play.found.length;
  if (left <= 0) return finish();
  renderDoneBody();
  openDialog(el.doneConfirm);
});
el.doneCancel.addEventListener("click", () => el.doneConfirm.close());
el.doneOk.addEventListener("click", () => {
  el.doneConfirm.close();
  finish();
});

async function finish() {
  if (!S || S.play.done || busy) return;
  busy = true;
  let res;
  try {
    res = await api.finish({ dateKey: S.dateKey, activeMs: S.play.activeMs || 0, ...carry() });
  } catch (err) {
    busy = false;
    return say(`Couldn't end the day. Try again. (${err.message})`, true);
  }
  busy = false;
  applyPlay(res.play, res.corePool);
  render();
  showToasts(res.achievements);
  afterFinish();
}

function afterFinish() {
  el.input.value = "";
  renderSource(S.view.source, "");
  paintGuess();
  tipQueue = [];
  nextTip();
  say(`Done. ${S.play.found.length} of ${S.puzzle.words.length} found. Score ${S.play.score}.`);
  renderResults();
  el.results.scrollIntoView?.({ behavior: "smooth", block: "start" });
}

// What is left to find, split into core and bonus, counted per word length.
function renderDoneBody() {
  const { puzzle, play } = S;
  const found = new Set(play.found);
  const unfoundBy = countByLength(puzzle.words.filter((w) => !found.has(w)));
  const goal = puzzle.coreGoal;
  const coreFound = countByLength(splitCore(play.found, puzzle).core);
  const core = {};
  const bonus = {};
  for (const n of Object.keys(unfoundBy).map(Number)) {
    const coreN = Math.min(unfoundBy[n], Math.max(0, (goal[n] || 0) - (coreFound[n] || 0)));
    core[n] = coreN;
    bonus[n] = unfoundBy[n] - coreN;
  }
  el.doneBody.innerHTML = "";
  const section = (title, counts) => {
    const h = document.createElement("h2");
    h.textContent = title;
    const ul = document.createElement("ul");
    ul.className = "msg-list";
    const rows = Object.keys(counts).map(Number).filter((n) => counts[n] > 0).sort((a, b) => a - b);
    if (!rows.length) {
      const li = document.createElement("li");
      li.textContent = "None left";
      ul.appendChild(li);
    }
    for (const n of rows) {
      const li = document.createElement("li");
      li.textContent = `${counts[n]} ${n}-letter word${counts[n] === 1 ? "" : "s"}`;
      ul.appendChild(li);
    }
    el.doneBody.append(h, ul);
  };
  section("Core Words Remaining", core);
  section("Bonuses Remaining", bonus);
  // Core not finished: keep playing is the main choice. Core finished: I'm Done is.
  const coreFinished = Object.values(core).every((n) => n === 0);
  el.doneCancel.className = coreFinished ? "secondary" : "";
  el.doneOk.className = coreFinished ? "" : "secondary";
  const note = document.createElement("p");
  note.textContent = "Ending now shows your current score and reveals the words you missed.";
  el.doneBody.appendChild(note);
}

// Shown the moment every core word is found: keep going for bonuses, or end the day now.
function showCoreModal() {
  el.coreText.textContent = `You found every core word. You have ${displayScore(S.play.found, S.puzzle, GOAL(), S.play.hints, false)} points. Keep playing to find the rest of the words and bonuses, or end your day now.`;
  openDialog(el.coreModal);
}
el.coreKeep.addEventListener("click", () => el.coreModal.close());
el.coreDone.addEventListener("click", () => {
  el.coreModal.close();
  finish();
});

/* ---------- The day's intro ---------- */

// Once per day, before the first guess: the day's word and the targets for it.
function introSeenLocally(dateKey) {
  try {
    return localStorage.getItem(`sourceword:intro:${dateKey}`) === "1";
  } catch {
    return false;
  }
}

function showIntro() {
  const { puzzle, play, dateKey } = S;
  if (play.done || play.found.length) return;
  if (prefs.introSeen === dateKey || introSeenLocally(dateKey)) return;
  const goal = GOAL();
  const lines = [];
  const targets = goal === "ten" ? puzzle.coreGoal : countByLength(puzzle.words);
  let targeted = 0;
  for (const n of Object.keys(targets).map(Number).sort((x, y) => x - y)) {
    if (!targets[n]) continue;
    targeted += targets[n];
    lines.push(`${targets[n]} ${n}-letter words`);
  }
  if (goal === "ten" && puzzle.words.length > targeted) lines.push(`${puzzle.words.length - targeted} bonus words`);
  const otherPoints = bonusSlots(puzzle, [], goal).filter((s) => !s.secret && s.label !== "all letters" && s.label !== "perfect reuse").reduce((sum, s) => sum + s.points, 0);
  if (otherPoints) lines.push(`${otherPoints} other bonus points`);

  el.welcomeBody.innerHTML = "";
  const kicker = document.createElement("p");
  kicker.className = "intro-kicker";
  kicker.id = "welcome-title";
  kicker.textContent = S.isToday ? "Today's Sourceword:" : `Sourceword #${S.puzzleNumber}:`;
  const word = document.createElement("p");
  word.className = "intro-word";
  word.textContent = puzzle.source.toUpperCase();
  const max = document.createElement("p");
  max.className = "intro-max";
  const strong = document.createElement("strong");
  strong.textContent = "Max Points:";
  max.append(strong, ` ${scorePlay(puzzle.words, puzzle, goal).total}`);
  const list = document.createElement("ul");
  list.className = "intro-list";
  for (const line of lines) {
    const li = document.createElement("li");
    li.textContent = line;
    list.appendChild(li);
  }
  el.welcomeBody.append(kicker, word, max, list);
  openDialog(el.welcome);
}

el.welcomeOk.addEventListener("click", () => el.welcome.close());
el.welcome.addEventListener("close", () => {
  if (!S) return;
  prefs.introSeen = S.dateKey;
  if (S.signedIn) api.seen("intro", S.dateKey).catch(() => {});
  try {
    localStorage.setItem(`sourceword:intro:${S.dateKey}`, "1");
  } catch {
    // Storage blocked: the server remembers it for signed-in players.
  }
});

/* ---------- Results ---------- */

function resultText() {
  const p = S.play;
  return buildResultText({ dateKey: S.dateKey, source: S.view.source, mode: p.mode, score: p.score ?? 0, grid: p.grid ?? [] });
}

// The result card: score, milestone, the result text and the leaderboard. Shown once the day is finished.
function renderResults() {
  const play = S.play;
  if (!play.done) {
    el.results.hidden = true;
    return;
  }
  el.results.hidden = false;
  el.resScore.textContent = play.score ?? 0;
  el.resRank.textContent = play.rank ?? "";
  el.resCore.textContent = `${play.goalFound ?? 0} of ${play.goalTotal ?? 0} ${play.goal === "ten" ? "core words" : "words"} found`;
  el.resHints.textContent = `Hints used: ${play.hints || 0}`;
  el.resMax.textContent = play.maxPoints ? `Max points with all bonuses: ${play.maxPoints}` : "";
  el.resTime.textContent = play.coreDone
    ? `You found all the core words in ${fmtTime(play.coreMs || 0)}!`
    : `Core words not all found. Time played: ${fmtTime(play.activeMs || 0)}.`;
  el.shareText.textContent = resultText();
  el.shareNote.textContent = "";
  el.postBtn.hidden = !S.signedIn;
  el.postBtn.disabled = false;
  el.postBtn.textContent = "Post my result";
  renderNextPuzzle();
  loadLeaderboard();
}

function renderNextPuzzle() {
  el.nextPuzzle.textContent = S.isToday
    ? `New puzzle at midnight ET (in ${formatCountdown(secondsUntilMidnightET())}).`
    : "This is an Archive puzzle. Today's puzzle is a tap away on Today.";
}
setInterval(() => {
  if (S && S.play.done && S.isToday) renderNextPuzzle();
}, 30 * 1000);

async function loadLeaderboard() {
  el.leaderboard.hidden = true;
  if (!S.signedIn) return;
  const dateKey = S.dateKey;
  try {
    const lb = await api.leaderboard(dateKey);
    if (!S || S.dateKey !== dateKey || lb.locked) return;
    renderLeaderboard(lb);
  } catch {
    // The rest of the result card still works.
  }
}

function renderLeaderboard(lb) {
  const box = el.leaderboard;
  box.innerHTML = "";
  const h = document.createElement("h2");
  h.textContent = `Leaderboard (${lb.total} ${lb.total === 1 ? "player" : "players"})`;
  const ol = document.createElement("ol");
  ol.className = "lb-list";
  const row = (e, mine) => {
    const li = document.createElement("li");
    if (mine) li.className = "mine";
    const rank = document.createElement("span");
    rank.className = "lb-rank";
    rank.textContent = `${e.rank}.`;
    const name = document.createElement("span");
    name.className = "lb-name";
    name.textContent = `u/${e.username}${mine ? " (you)" : ""}${e.hard ? " · Hard" : ""}`;
    const score = document.createElement("span");
    score.className = "lb-score";
    score.textContent = `${e.score}`;
    li.append(rank, name, score);
    return li;
  };
  for (const e of lb.entries) ol.appendChild(row(e, lb.you && e.username === lb.you.username));
  box.append(h, ol);
  if (lb.you && lb.you.rank > lb.entries.length) {
    const mine = document.createElement("ol");
    mine.className = "lb-list lb-you";
    mine.appendChild(row(lb.you, true));
    box.appendChild(mine);
  }
  const note = document.createElement("p");
  note.className = "muted";
  note.textContent = "Higher score ranks first. Ties go to the earlier finish.";
  box.appendChild(note);
  box.hidden = false;
}

// Copies text. Falls back to selecting it where clipboard access is blocked.
async function copyText(text, noteEl, selectEl) {
  try {
    await navigator.clipboard.writeText(text);
    noteEl.textContent = "Copied. Paste it anywhere.";
    return;
  } catch {
    // try the older way below
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  if (ok) {
    noteEl.textContent = "Copied. Paste it anywhere.";
    return;
  }
  if (selectEl) {
    const range = document.createRange();
    range.selectNodeContents(selectEl);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  noteEl.textContent = "Select and copy the text below.";
}

el.copyBtn.addEventListener("click", () => copyText(el.shareText.textContent, el.shareNote, el.shareText));

el.postBtn.addEventListener("click", async () => {
  if (!S || !S.play.done) return;
  el.postBtn.disabled = true;
  el.shareNote.textContent = "Posting...";
  try {
    const res = await api.postResult(S.dateKey);
    el.shareNote.textContent = res.message;
    if (res.status === "posted" || res.status === "already") {
      el.postBtn.textContent = "Posted";
      return;
    }
    el.postBtn.disabled = false;
    if (res.status === "fallback") await copyText(el.shareText.textContent, el.shareNote, el.shareText);
  } catch (err) {
    el.postBtn.disabled = false;
    el.shareNote.textContent = `Couldn't post it. (${err.message})`;
    await copyText(el.shareText.textContent, el.shareNote, el.shareText);
  }
});

/* ---------- Stats ---------- */

let lastStats = null;

async function openStats() {
  el.statsNote.textContent = "";
  openDialog(el.stats);
  try {
    const res = await api.stats();
    lastStats = res;
    el.statsSignedOut.hidden = res.signedIn;
    el.statPlayed.textContent = res.stats.played;
    el.statStreak.textContent = res.stats.currentStreak;
    el.statBest.textContent = res.stats.maxStreak;
    el.statBestScore.textContent = res.stats.bestScore;
    el.achList.innerHTML = "";
    for (const a of res.achievements) {
      const li = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = a.name;
      const meta = document.createElement("span");
      meta.textContent = ` ${a.desc} (${shortDate(a.date)})`;
      li.append(name, meta);
      el.achList.appendChild(li);
    }
    el.achEmpty.hidden = res.achievements.length > 0;
    el.flairRow.hidden = !res.signedIn;
    syncFlair(res.flairOn);
  } catch (err) {
    el.statsNote.textContent = `Couldn't load stats. (${err.message})`;
  }
}

function syncFlair(on) {
  el.flairOn.setAttribute("aria-pressed", on ? "true" : "false");
  el.flairOff.setAttribute("aria-pressed", on ? "false" : "true");
}

async function setFlair(enabled) {
  el.flairOn.disabled = true;
  el.flairOff.disabled = true;
  try {
    const res = await api.flair(enabled);
    syncFlair(res.enabled);
    el.flairNote.textContent = res.message;
  } catch (err) {
    el.flairNote.textContent = `Couldn't change flair. (${err.message})`;
  }
  el.flairOn.disabled = false;
  el.flairOff.disabled = false;
}
el.flairOn.addEventListener("click", () => setFlair(true));
el.flairOff.addEventListener("click", () => setFlair(false));

el.statsBtn.addEventListener("click", openStats);
el.statsClose.addEventListener("click", () => el.stats.close());
el.statsShare.addEventListener("click", () => {
  if (!lastStats) return;
  const s = lastStats.stats;
  copyText(buildStatsText({ ...s, achievements: lastStats.achievements.length }), el.statsNote, null);
});

el.settingsBtn.addEventListener("click", () => {
  syncSettings();
  openDialog(el.settings);
});
el.settingsClose.addEventListener("click", () => el.settings.close());

/* ---------- Archive ---------- */

async function openArchive() {
  el.archiveList.innerHTML = "";
  const loading = document.createElement("li");
  loading.className = "muted";
  loading.textContent = "Loading...";
  el.archiveList.appendChild(loading);
  openDialog(el.archive);
  try {
    const res = await api.archive();
    el.archiveList.innerHTML = "";
    if (!res.days.length) {
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = "No past puzzles yet.";
      el.archiveList.appendChild(li);
      return;
    }
    for (const day of res.days) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "archive-row";
      const left = document.createElement("span");
      left.textContent = `#${day.puzzleNumber} · ${shortDate(day.dateKey)} `;
      const word = document.createElement("span");
      word.className = "arch-word";
      word.textContent = day.source;
      left.appendChild(word);
      const right = document.createElement("span");
      right.className = "arch-status";
      right.textContent = day.status === "done" ? `✓ Score ${day.score}` : day.status === "started" ? "In progress" : "Not played";
      b.append(left, right);
      b.addEventListener("click", () => {
        el.archive.close();
        loadDay(day.dateKey);
      });
      li.appendChild(b);
      el.archiveList.appendChild(li);
    }
  } catch (err) {
    el.archiveList.innerHTML = "";
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = `Couldn't load the Archive. (${err.message})`;
    el.archiveList.appendChild(li);
  }
}

el.archiveBtn.addEventListener("click", openArchive);
el.archiveClose.addEventListener("click", () => el.archive.close());
el.todayBtn.addEventListener("click", () => loadDay(S ? S.todayKey : undefined));

/* ---------- How to play ---------- */

function markTutorialSeen() {
  prefs.tutorialSeen = true;
  if (S && S.signedIn) api.seen("tutorial", "1").catch(() => {});
  try {
    localStorage.setItem("sourceword:tutorial-seen", "1");
  } catch {
    // Storage blocked: the server remembers it for signed-in players.
  }
}

function tutorialSeenLocally() {
  try {
    return localStorage.getItem("sourceword:tutorial-seen") === "1";
  } catch {
    return false;
  }
}

el.howtoBtn.addEventListener("click", () => openTutorial(markTutorialSeen));

/* ---------- Loading a day ---------- */

async function loadDay(dateKey) {
  flushTime();
  say("");
  el.results.hidden = true;
  let state;
  try {
    state = await api.state(dateKey);
  } catch (err) {
    el.source.textContent = "";
    el.input.disabled = true;
    el.button.disabled = true;
    el.finish.disabled = true;
    el.hint.disabled = true;
    return say(`Couldn't load the puzzle. (${err.message})`, true);
  }
  prefs = state.prefs;
  S = {
    dateKey: state.dateKey,
    todayKey: state.todayKey,
    isToday: state.isToday,
    puzzleNumber: state.puzzleNumber,
    signedIn: state.signedIn,
    view: state.puzzle,
    play: state.play,
    puzzle: null,
  };
  if (!MODES.includes(prefs.mode)) prefs.mode = "normal";
  if (!GOALS.includes(prefs.goal)) prefs.goal = "ten";
  S.puzzle = makePuzzle(S.view, S.play);
  timed = { dateKey: S.dateKey, play: S.play };
  unsaved = 0;

  el.build.textContent = `build ${state.build}`;
  el.date.textContent = S.isToday ? `#${S.puzzleNumber} · ${shortDate(S.dateKey)}` : `#${S.puzzleNumber} · Archive`;
  el.todayBtn.hidden = S.isToday;
  el.input.value = "";
  renderSource(S.view.source, "");
  paintGuess();
  render();

  tipQueue = [];
  nextTip();
  if (S.play.done) {
    say("You've already played this puzzle.");
    renderResults();
    return;
  }
  queueTip("source");
  // First visit ever: the walkthrough, then the day's intro. Otherwise just the intro.
  if (!prefs.tutorialSeen && !tutorialSeenLocally()) {
    openTutorial(() => {
      markTutorialSeen();
      showIntro();
    });
  } else {
    showIntro();
  }
}

loadDay();
