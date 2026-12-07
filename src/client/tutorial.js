// How to play: a short walkthrough with a fixed sample word (PLANET), never a real day.
// It opens by itself on a player's first puzzle and reopens from "How to play".
import { fitsSource, pointsForLength } from "../shared/rules.ts";

const SAMPLE = "planet";
// The sample's valid words (from the checking list), so the try-it box answers like the game.
const SAMPLE_WORDS = new Set("ante lane late lean leap leapt lent nape neat pale pane panel pant pate peal peat pelt penal petal plan plane plant plate plea tale tape teal".split(" "));

function tiles(word, extraClass = "") {
  const row = document.createElement("div");
  row.className = `tiles ${extraClass}`.trim();
  row.setAttribute("aria-label", word.toUpperCase());
  for (const ch of word) {
    const t = document.createElement("span");
    t.className = "tile-letter";
    t.textContent = ch.toUpperCase();
    row.appendChild(t);
  }
  return row;
}

function para(text) {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
}

function example(word, ok, why) {
  const p = document.createElement("p");
  p.className = `ex-msg ${ok ? "ok" : "no"}`;
  p.textContent = `${ok ? "✓" : "✕"} ${word.toUpperCase()}: ${why}`;
  return p;
}

// A small box to try words against the sample, with the game's own answers.
function tryBox() {
  const wrap = document.createElement("div");
  wrap.className = "try-box";
  const form = document.createElement("form");
  form.className = "try-form";
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Try a word from PLANET";
  input.setAttribute("aria-label", "Try a word from PLANET");
  input.autocomplete = "off";
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("autocorrect", "off");
  input.spellcheck = false;
  const go = document.createElement("button");
  go.type = "submit";
  go.textContent = "Try";
  form.append(input, go);
  const out = document.createElement("p");
  out.className = "ex-msg";
  out.setAttribute("aria-live", "polite");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const w = input.value.trim().toLowerCase();
    input.value = "";
    let msg;
    let ok = false;
    if (w.length < 4) msg = "Too short. 4 letters minimum.";
    else if (!/^[a-z]+$/.test(w)) msg = "Letters only.";
    else if (w === SAMPLE) msg = "That's the source word.";
    else if (!fitsSource(w, SAMPLE)) msg = "Uses a letter not in the source word.";
    else if (!SAMPLE_WORDS.has(w)) msg = `Not in the word list: ${w}.`;
    else {
      ok = true;
      msg = `${w} (${pointsForLength(w.length)}). Nice!`;
    }
    out.className = `ex-msg ${ok ? "ok" : "no"}`;
    out.textContent = `${ok ? "✓" : "✕"} ${msg}`;
  });
  wrap.append(form, out);
  return wrap;
}

function scoreTable() {
  const table = document.createElement("table");
  table.className = "score-table";
  const body = document.createElement("tbody");
  for (const [len, label] of [[4, "4 letters"], [5, "5 letters"], [6, "6 letters"], [7, "7 letters"], [8, "8 or more"]]) {
    const tr = document.createElement("tr");
    const a = document.createElement("td");
    a.textContent = label;
    const b = document.createElement("td");
    const pts = pointsForLength(len);
    b.textContent = `${pts} ${pts === 1 ? "point" : "points"}`;
    tr.append(a, b);
    body.appendChild(tr);
  }
  table.appendChild(body);
  return table;
}

const STEPS = [
  {
    title: "Build words from one word",
    body: () => [
      para("Every day has a source word. Make as many words as you can from its letters, 4 letters or longer."),
      tiles(SAMPLE),
      para("Each letter can be used as many times as it appears in the source word."),
      example("plant", true, "every letter is in PLANET"),
      example("plans", false, "PLANET has no S"),
      example("eaten", false, "PLANET has only one E"),
    ],
  },
  {
    title: "Try it",
    body: () => [para("Type a word made from PLANET and tap Try. This practice word never counts."), tiles(SAMPLE), tryBox()],
  },
  {
    title: "Longer words score more",
    body: () => [scoreTable(), para("Stuck? Hint (-1) fills in the next letter of a word you haven't found. Each hint costs a point.")],
  },
  {
    title: "Core words and bonuses",
    body: () => [
      para("Core words are the common words you're aiming for, up to 10 of each length. Rarer words count too, as bonus words."),
      para("Bonuses add points: a word that uses every letter, every core word of one length, and more. Some bonuses stay hidden until you earn them. Word has it the 37th word is a lucky one."),
    ],
  },
  {
    title: "Finishing your day",
    body: () => [
      para("Your first word locks the day's mode (Normal or Hard) and goal (10 per length or All words). Change them in Settings before you start."),
      para("Tap I'm done when you're ready. You'll see your score, the words you missed, and the leaderboard, and you can post your result to the comments."),
      para("A new puzzle comes out every day at midnight ET. Past puzzles are in the Archive."),
    ],
  },
];

let dialog = null;

function build() {
  dialog = document.createElement("dialog");
  dialog.className = "howto tutorial";
  dialog.setAttribute("aria-labelledby", "tut-title");
  document.querySelector("main").appendChild(dialog);
  return dialog;
}

// onDone runs when the player finishes or skips the walkthrough.
export function openTutorial(onDone) {
  const d = dialog ?? build();
  let step = 0;
  let finished = false;
  const close = () => {
    if (!finished) {
      finished = true;
      d.close();
      onDone?.();
    }
  };

  const draw = () => {
    const s = STEPS[step];
    d.innerHTML = "";
    const head = document.createElement("div");
    head.className = "howto-head";
    const h = document.createElement("h2");
    h.id = "tut-title";
    h.textContent = `How to play: ${s.title}`;
    const skip = document.createElement("button");
    skip.type = "button";
    skip.className = "secondary";
    skip.textContent = step === STEPS.length - 1 ? "Close" : "Skip";
    skip.addEventListener("click", close);
    head.append(h, skip);

    const body = document.createElement("div");
    body.className = "tut-body";
    body.append(...s.body());

    const dots = document.createElement("p");
    dots.className = "howto-dots";
    dots.setAttribute("aria-label", `Step ${step + 1} of ${STEPS.length}`);
    for (let i = 0; i < STEPS.length; i++) {
      const dot = document.createElement("span");
      dot.className = `dot${i === step ? " on" : ""}`;
      dots.appendChild(dot);
    }

    const nav = document.createElement("div");
    nav.className = "howto-nav";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "secondary";
    back.textContent = "Back";
    back.disabled = step === 0;
    back.addEventListener("click", () => {
      step = Math.max(0, step - 1);
      draw();
    });
    const next = document.createElement("button");
    next.type = "button";
    next.textContent = step === STEPS.length - 1 ? "Let's play" : "Next";
    next.addEventListener("click", () => {
      if (step === STEPS.length - 1) return close();
      step += 1;
      draw();
    });
    nav.append(back, next);
    d.append(head, body, dots, nav);
  };

  d.onclose = () => {
    if (!finished) {
      finished = true;
      onDone?.();
    }
  };
  draw();
  if (typeof d.showModal === "function") d.showModal();
  else d.setAttribute("open", "");
}
