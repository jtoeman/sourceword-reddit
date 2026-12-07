// Inline feed preview: the day's source word (never a found word or a core list), how many
// players have finished, this player's progress, and one button into the game.
import { requestExpandedMode } from "@devvit/web/client";
import { teaser } from "./api.js";

const $ = (id) => document.getElementById(id);

function drawTiles(word) {
  const box = $("tiles");
  box.innerHTML = "";
  for (const ch of word) {
    const t = document.createElement("span");
    t.className = "tile";
    t.textContent = ch.toUpperCase();
    box.appendChild(t);
  }
  box.setAttribute("aria-label", word.toUpperCase());
}

function statusLine(t) {
  const you = t.you;
  if (you && you.done) {
    const streak = you.currentStreak > 0 ? ` Streak: ${you.currentStreak} 🔥` : "";
    return `Done for today with ${you.score} points.${streak}`;
  }
  if (you && you.found > 0) return `You've found ${you.found} of ${t.wordCount} words. Keep going!`;
  if (t.finishedCount === 1) return "1 player has finished this one. Your turn.";
  if (t.finishedCount > 1) return `${t.finishedCount} players have finished this one. Your turn.`;
  return `${t.wordCount} words are hiding in this one. How many can you find?`;
}

function buttonLabel(t) {
  if (t.you && t.you.done) return "See results and leaderboard";
  if (t.you && t.you.found > 0) return "Keep playing";
  return t.isToday ? "Play today's puzzle" : `Play Sourceword #${t.puzzleNumber}`;
}

$("play").addEventListener("click", (e) => requestExpandedMode(e, "game"));

drawTiles("sourceword");
teaser()
  .then((t) => {
    $("kicker").textContent = `#${t.puzzleNumber} · ${t.longDate}`;
    drawTiles(t.source);
    $("status").textContent = statusLine(t);
    $("play").textContent = buttonLabel(t);
    $("sub").textContent = t.signedIn ? "New puzzle every day at midnight ET." : "Log in to Reddit to save your streak.";
  })
  .catch(() => undefined);
