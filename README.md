# Live scoreboard

Cricket, soccer, basketball, American football, baseball and ice hockey, picked from the drop-down at the top.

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
| CricketData.org | Yes, free (100 calls/day) | every 15 min, to stay within the free plan |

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
The Standings button opens the league tables for the chosen sport (`/api/standings?sport=…`), one tab per league, split by conference or group where the league has them. Soccer tables show the qualification and relegation zones. Cards show each team's table position. Tables come from ESPN and are cached for 5 minutes. Cricket shows tables for the series being played now (bilateral tours don't have one), plus the IPL all year: in its off-season it shows the next season's dates (ESPN doesn't publish past IPL tables). Pin more leagues in `SPORTS.cricket.pinned`. College leagues aren't included. Teams appear with their logo or flag (a monogram only if the image is missing). On phones the leagues are a drop-down.
