# Live scoreboard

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
Venue and start time come from ESPN. Each venue's local time zone and current weather come from Open-Meteo (https://open-meteo.com), which is free and needs no key. Weather is cached for 15 minutes per venue; if Open-Meteo is unreachable, matches still show without weather.
