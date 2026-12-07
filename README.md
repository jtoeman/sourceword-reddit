# Sourceword

A daily word puzzle for Reddit. Every day has one source word. Build as many words as you can from its letters.

Built on Reddit's Developer Platform (Devvit Web) for the Reddit Game of the Day Hackathon. Free to play, no sign-up, no outside links.

## How to play

- Each day has a source word, like **PLANET**. Make words of 4 letters or more from its letters.
- Each letter can be used as many times as it appears in the source word. `PLANT` works. `PLANS` doesn't (no S). `EATEN` doesn't (only one E).
- Longer words score more: 4 letters = 1 point, 5 = 2, 6 = 3, 7 = 5, 8 or more = 11.
- **Core words** are the common words you're aiming for, up to 10 of each length. Rarer words count too, as **bonus words**.
- **Bonuses** add points: a word that uses every letter, an anagram of the source word, every core word of one length, the whole core, and some hidden ones you only see when you earn them.
- **Hint (-1)** fills in the next letter of a word you haven't found. Each hint costs a point.
- **Normal or Hard:** Hard hides the counts by length and the bonus list. **Goal:** "10 per length" (the default) or "All words". Your first word locks both for the day.
- Tap **I'm done** to end your day. You'll see your score, the words you missed, and the leaderboard.
- A new puzzle comes out every day at midnight ET. Past puzzles are in the **Archive**, and each keeps its own result.

A short walkthrough with a practice word opens on your first puzzle and reopens from **How to play**.

## Reddit features

- **A new post every day.** At midnight ET the app posts `Sourceword #N: Weekday, Mon D` with a pinned comment. Old posts keep their own day's puzzle, so the subreddit becomes a playable archive.
- **Leaderboard per day.** Top 10 and your own rank, shown once you finish that day. Higher score ranks first; ties go to the earlier finish. Archive days have their own leaderboards.
- **Post my result.** One tap adds a spoiler-free comment from your own account: the day number, your score, the source word (everyone sees it) and one emoji row per word length. No found words, no link. If Reddit won't post it from your account, the app copies it for you instead.
- **Streak flair (opt-in).** Turn it on in Stats to show your streak, like `🔥 12`, as your flair in the community.
- **Feed preview.** The post shows the day's source word, how many players have finished, and your own progress or streak, with one button to play.
- **Stats and achievements follow your Reddit account,** not your device.
- Signed-out readers can play too; nothing is saved for them.

## Ported from the web

Sourceword is my own game, first published on the web. This is a port of it to Reddit. What changed:

- **Runs in a Reddit post** (Devvit Web): an inline feed preview plus the full game in the expanded view, laid out phone first.
- **Puzzles live on the server.** The web version read a shared spreadsheet in the browser. Here, each day is bundled into the server code, and the client only ever gets today's puzzle and past ones.
- **The server checks every word, picks every hint, and works out the score** from your saved words, hints and goal. The client never sends a score, so the leaderboard can be trusted. A curated Core list for a day stays on the server until you finish that day.
- **Saved play, stats, streaks and achievements move from the device to Redis,** keyed by your Reddit user id.
- **Mode and goal both lock with your first word** (the web version locked only the mode), so the score you see is the score that's ranked.
- **New for Reddit:** the daily post, the leaderboard, Post my result, streak flair and the feed preview.
- **Removed:** outside links and cross-promotion, analytics and the consent banner, the email signup, the "Report this word" button, the support link, the next-game button, and the admin view.
- **No fallback day.** The web version showed the most recent earlier puzzle if a day had none; here a day with no puzzle gets no post.
- **Small polish:** every tap target is at least 44 px, no text is smaller than 12 px, and color is never the only signal (earned bonuses carry a check mark, wrong letters are struck through, refusals start with a cross).

## Run and playtest

Needs Node 22 or newer (24 recommended) and a Reddit developer account.

```bash
npm install
npx devvit login
npm run dev
```

`npm run dev` bumps the build label shown in the app and starts a playtest in r/sourceword_dev. In the subreddit, use the moderator menu item **Create today's Sourceword post**. The hourly job also creates it on the next hour.

Local layout preview, with Reddit and Redis faked:

```bash
npm run preview:local
```

Then open http://localhost:5199/game.html or http://localhost:5199/splash.html.

Checks:

```bash
npm run test:types
npm run lint
npm run test:smoke
```

Upload a new version (bumps the build label, type-checks and lints first):

```bash
npm run deploy
```

## Add more days

The daily words come from the `Sourceword` tab of the puzzle sheet. To add days:

1. Fill in the sheet as usual (Date as M/D, Source Word, Status, and optionally Core Words in column H).
2. Export it and rebuild the day files:

```bash
curl -L "https://docs.google.com/spreadsheets/d/1x6s2B4He9OoMUQgSuK1Rm3Ag7QWJ_ZuvaygkUGn_POo/gviz/tq?tqx=out:csv&sheet=Sourceword" -o sourceword.csv
npm run days -- sourceword.csv --to 2027-01-31
```

The script writes `src/server/data/days/YYYY-MM-DD.json` for every usable day from Sourceword #1 (2026-10-15) through `--to`, and lists every day it had to skip. A row is skipped if it is marked `draft`, has no usable date, has a source word that isn't letters only, or falls outside the band (15 to 50 valid words of 4+ letters). Sheet dates have no year: the first rows are 2026, and a month that goes backwards (12/31 then 1/1) moves on to the next year.

3. Upload: `npm run deploy`, then update the installation in the subreddit.

## Project layout

- `src/client/`: the game page (`game.html`, `game.js`, `style.css`, `tutorial.js`) in plain JavaScript, and the feed preview (`splash.html`, `splash.js`).
- `src/shared/rules.ts`: the game rules, ported from the web version and used by both the client and the server.
- `src/server/`: the Hono server: `/api/*` routes, the daily post job, the moderator menu item, Redis saves, the leaderboard and flair.
- `src/server/data/`: the day files and the word lists (server only).
- `GAME.md`: the decisions for this build and everything stored in Redis.

## Credits

- Word list: built from the Wordnik word list (MIT license, see `LICENSE-wordnik.txt`) intersected with a common-word list derived from Wiktionary frequency data (CC BY-SA).
- App template code: Reddit's Devvit Web template (BSD-3-Clause, see `LICENSE`).
