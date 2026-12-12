# Live scoreboard

Cricket, soccer, basketball, American football, baseball, tennis and ice hockey, picked from the drop-down at the top.

A small live sports scoreboard: a Node backend fetches, translates and caches scores; the page shows them and refreshes every 30 seconds.

## Run it
1. Install Node.js 18 or newer (https://nodejs.org).
2. Open a terminal in this folder and run:  node server.js
3. Open http://localhost:3000 in your browser.
4. Stop it with Ctrl+C.

## Test it
- http://localhost:3000/api/scores?league=cricket-intl shows the clean, translated data your backend serves.
- Options: cricket-intl (international matches only), cricket (all series)
- Turn off Wi-Fi: the page keeps the last scores and shows a message, then recovers on its own.

## How it's built
- server.js: messenger (fetchLeague, retries once), translator (translateEspn), notebook (cache, 15 s), web server (/api/scores and the page)
- public/index.html: the scoreboard (polls /api/scores every 30 s)

## Notes
- The data comes from ESPN's unofficial public feed: fine for learning, may change without warning.
- For a paid API, put its key in an environment variable (SPORTS_API_KEY) and read it in server.js. Never put it in the page.

## Put it online with Vercel (free)
The project works on Vercel as-is: `public/` is the page, `api/scores.js` is the backend, `lib/scores.js` is the shared logic.

Option A, drag and drop:
1. Sign in at https://vercel.com, then Add New → Project.
2. Push this folder to a GitHub repo and import it (Framework preset: Other). Click Deploy.

Option B, from the terminal:
1. npm i -g vercel
2. In this folder run:  vercel   (answer the questions; defaults are fine)
3. Run:  vercel --prod   to get your live address.

Local running still works the same: node server.js

## Match details
Series, venue and start time come from ESPN. Each venue's local time zone comes from Open-Meteo's place lookup (https://open-meteo.com), which is free and needs no key. If it's unreachable, start times are shown in the viewer's own time.

## Data sources
Viewers pick their sources at the top of the page (remembered in their browser). Matches reported by more than one source are shown once.

| Source | Key needed | Refreshes |
|---|---|---|
| ESPN | No | every 15 s |
| CricketData.org | Yes, free (100 calls/day) | every 20 min, to stay within the free plan |

To turn on CricketData.org:
1. Sign up free at https://cricketdata.org and copy your API key.
2. In Vercel: your project → Settings → Environment Variables → add `CRICKETDATA_API_KEY` with the key.
3. Redeploy (Deployments → ⋯ → Redeploy), or push any change.

Locally: `CRICKETDATA_API_KEY=your-key node server.js`

To add another source, add an entry to `SOURCES` in `lib/scores.js` with a `url` and a `translate` function that returns the same match shape.

## Full scorecard
Live ESPN matches have an expand button next to LIVE. It opens the full scorecard (batting, bowling, extras, fall of wickets for each innings), served by `/api/match` from ESPN's match summary and refreshed with the page. CricketData.org matches don't have it, because each scorecard would use one of the 100 daily calls.

## Sports
Sports and their competitions are listed in `SPORTS` in `lib/scores.js`. Each competition names the ESPN feeds it combines (for example "Top leagues" = Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Champions League, MLS). To add a league, add its ESPN path to a competition. Cricket also has CricketData.org and the full scorecard; other sports use ESPN only.

## Standings
The Standings button opens the league tables for the chosen sport (`/api/standings?sport=…`), one tab per league (a drop-down on phones), split by conference or group where the league has them.

Every league always shows its **current or latest** table, worked out at the time of the request:
- In season: the live table. Cards also show each team's position (current season only).
- Off-season: the last season's final table, labelled "Off-season · 2026 final standings", with the next season's start or the next game day when ESPN gives it.
- Before a new season's first game, if ESPN's new table is empty, the previous season's table is used.
- Cricket leagues ESPN has no table for (e.g. the IPL between seasons): the table comes from CricketData.org when its key is set; otherwise an off-season panel shows the next season's dates.

Cricket lists the series being played now plus pinned leagues (`SPORTS.cricket.pinned`): the IPL, Big Bash, PSL, CPL, SA20 and The Hundred (the name-only ones need the CricketData.org key). CricketData live scores refresh every 20 minutes and each points table at most twice a day, to stay within the free plan's 100 calls a day. College leagues aren't included.

## Match details (all sports)
Every live card has an expand button next to LIVE. Cricket opens the full scorecard (`/api/match`). Other sports open match details (`/api/game?sport=…&league=…&event=…`, from ESPN's game summary): Summary (score by half/quarter/period/inning, key moments or scoring plays, top performers, venue, attendance, officials), Team stats side by side, and a Box score (basketball, football, hockey, baseball) or Line-ups (soccer). Sections are tabs on wider screens and a drop-down on phones.

## Tennis
ATP and WTA matches from ESPN, grouped by tournament (the filter chips), with set-by-set scores (tiebreaks in small numbers), seeds, flags and doubles pairs. Standings show the ATP and WTA world rankings (top 100) with movement since the last list. Tennis has no expand view yet.

## Where to watch
Cards with broadcast information show a TV button. It lists the official US channels and streaming services ESPN gives for that match (radio and other countries are left out), each linking to the service's own site (`WATCH_LINKS` in `lib/scores.js`). Services not in that list are shown by name only. The app doesn't play video: live sports streams are licensed to these broadcasters.

## Themes
Dark and light themes. The sun/moon button in the top-right corner switches them; the choice is remembered in the browser. Until someone picks, the app follows their device setting. Colours live in the `:root` and `:root[data-theme=light]` variables at the top of `public/index.html`.

## Globe view
The globe button in the top-right corner (next to the theme button) switches between the cards and a 3D globe of the live matches. Each venue's coordinates come from the same Open-Meteo place lookup as its time zone. Hover a point for the score; select a point or a match in the list to fly there and see its card (with the scorecard / details and where-to-watch buttons). The filters still apply. The globe shows real-time day and night: a shader blends the daytime earth with the night-lights earth along the sunrise/sunset line, using the sun's position worked out from the current time (updated every minute). A cloud layer drifts slowly over it; the clouds are an illustrative pattern generated for this app (`public/clouds.webp`), not live weather. The globe uses globe.gl 2.46.2 and three.js 0.185 core (both MIT), loaded from jsDelivr only when someone opens the globe; the earth images (`public/earth-night.jpg`, `public/earth-day.jpg`) come from three-globe (MIT). If the day/night layer can't load, the plain earth image is shown. The choice of view is remembered in the browser.
