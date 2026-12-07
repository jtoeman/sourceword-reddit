# GAME.md

Short record of the decisions for the Reddit build of Sourceword and what is stored where.

## Exceptions to the Froobaloo convention (Reddit build only)

All approved by the owner for this build [Owner, this session]:

1. No outside links: no Froobaloo header or footer, no Ko-fi, no cross-links to other games, no next-game prompt, no froobaloo.com link.
2. No analytics and no consent banner (Amplitude removed).
3. No outside services: no Google Sheets or Apps Script calls, no CDN fonts or scripts, no email signup, no push notifications. Everything is bundled; the font is the system font stack.
4. Stats, streaks and achievements move from the device to Redis, keyed by the Reddit user id, in a versioned shape.
5. Future days and curated Core lists live on the server only (see "Spoiler rule").
6. No trademarked game names anywhere in the app, README, listing or shipped code comments.

Also decided:

- Mode and goal: the first word locks both for the day (the web version locked only mode). The server scores with the goal saved on the day [Owner, this session].
- Playtest runs in r/sourceword_dev; r/sourceword gets the install and the demo post [Owner, this session].
- The leaderboard shows only after the player finishes that day [Owner, this session].
- Stats "Share" becomes "Copy stats", with no link [Owner, this session].
- No fallback day: a date with no usable puzzle gets no post [Owner, this session].
- Removed from the web version: the admin view, the Apps Script files, "Report this word", Amplitude, the Next game button, every Froobaloo link and logo, Ko-fi, the email signup, the Google Sheet fetch and the `puzzles.json` fallback.
- Day numbering: `Sourceword #1` is 2026-10-15, the first day in the sheet, then one per day.
- The client gets the day's valid words from the server (a few hundred bytes) instead of the whole dictionary; the dictionary (`words.json`, `common.json`, `blocked.json`) is bundled into the server [Claude practice].

## Spoiler rule (Sourceword)

The source word and the checking dictionary are not secret. What stays on the server:

- future days' source words and curated Core lists (the client only gets today and past days);
- a day's curated Core list until that player has finished the day (the client gets the count per length, and which of its found words are core);
- score integrity: every word is checked by the server and appended to the player's saved list in order; hints are picked and counted by the server; the score is worked out by the server from the saved words, hint count and goal. The client never sends a score.

## What stays from the web version

Rules, scoring, bonus slots (including the hidden ones and the 37th-word bonus), hints, the goal setting, Normal and Hard modes, achievements, active play time, the Archive, the spoiler-free result text with one emoji row per word length. "Today" changes at midnight America/New_York. Streaks count days played to completion. Tap targets are at least 44 px. No player-facing text under 12 px. Color is never the only signal (earned bonuses carry a check mark, wrong letters are struck through, refusals start with a cross). A visible build label (`0.1.0-bN`, bumped by `scripts/bump-build.mjs`).

## What is stored in Redis

Redis is per installation (per subreddit). No personal data beyond the Reddit user id Devvit gives the server (and the username on leaderboards).

| Key | Value |
|---|---|
| `sw:v1:u:<userId>:d:<YYYY-MM-DD>` | JSON play for one player and one day: `{ v: 1, found[], hints, mode, goal, done, activeMs, coreDone?, coreMs?, achievements[] }`, plus `score, rank, maxPoints, goalFound, goalTotal, grid, finishedAt` once finished |
| `sw:v1:u:<userId>:days` | Hash of finished days: date to score. Stats and streaks are computed from it |
| `sw:v1:u:<userId>:prefs` | JSON `{ v: 1, mode, goal, tips[], introSeen, tutorialSeen }` |
| `sw:v1:u:<userId>:ach` | Hash: achievement id to JSON `{ name, desc, date }` |
| `sw:v1:u:<userId>:flair` | `"1"` or `"0"`: streak flair opt-in |
| `sw:v1:lb:<YYYY-MM-DD>` | Sorted set, one per day. Member is the Reddit username; score packs points and finish time |
| `sw:v1:lbhard:<YYYY-MM-DD>` | Hash: username to `"1"` if they played Hard |
| `sw:v1:posted:<YYYY-MM-DD>` | Hash: user id to the id of the result comment they posted |
| `sw:v1:post:<YYYY-MM-DD>` | Id of the app's post for that day |
| `sw:v1:postlock:<YYYY-MM-DD>` | Counter so two overlapping runs never both create a day's post |

Signed-out players can play; their play travels with each request and nothing is saved for them on the server. The only things kept on the device are which tips, intros and walkthrough they have seen (local storage, when the Reddit frame allows it).

## Where the puzzle data lives

`src/server/data/days/YYYY-MM-DD.json` (`{ v, dateKey, source, core }`), made by `scripts/build-days.ts` from the sheet's CSV export, and the word lists in `src/server/data/words/`. All bundled into the server code only. See the README for how to add days.

## The daily post

A scheduled task (`daily-post` in `devvit.json`) runs every hour on the hour, so the new day's post appears at midnight ET and a missed run is made up by the next one. It skips a day with no puzzle and logs it. It does nothing if the day's post already exists (checked in Redis, then by title in the newest posts). Posts are titled `Sourceword #{n}: {Weekday, Mon D}`, store the date in `postData.dateKey`, and get a pinned comment from the app. The moderator menu item "Create today's Sourceword post" runs the same code.
