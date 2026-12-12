// Live scoreboard backend: the "helper in the back room".
// Run with:  node server.js   then open http://localhost:3000
// Needs Node 18 or newer. No packages to install.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const { LEAGUES, getScores, listSources, listSports, getScorecard, getStandings, getGameDetails } = require('./lib/scores');

// ── The web server ──────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/match') {
    try {
      const q = url.searchParams;
      const card = await getScorecard(q.get('source') || '', q.get('league') || '', q.get('event') || '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(card));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: `Couldn't load the scorecard: ${err.message}` }));
    }
  }

  if (url.pathname === '/api/game') {
    try {
      const q = url.searchParams;
      const game = await getGameDetails(q.get('sport') || '', q.get('league') || '', q.get('event') || '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(game));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: `Couldn't load the match details: ${err.message}` }));
    }
  }

  if (url.pathname === '/api/standings') {
    try {
      const data = await getStandings(url.searchParams.get('sport') || '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(data));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: `Couldn't load standings: ${err.message}` }));
    }
  }

  if (url.pathname === '/api/sports') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ sports: listSports(), sources: listSources() }));
  }

  if (url.pathname === '/api/sources') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ sources: listSources() }));
  }

  if (url.pathname === '/api/scores') {
    const key = url.searchParams.get('league') || 'cricket-intl';
    if (!LEAGUES[key]) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unknown competition' }));
    }
    try {
      const sources = (url.searchParams.get('sources') || 'espn').split(',').filter(Boolean);
      const data = await getScores(key, sources);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(data));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: `Couldn't reach the score source: ${err.message}` }));
    }
  }

  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res);
  }

  // Other files in public/ (logo, icons). Only plain file names, no folders.
  const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.css': 'text/css', '.js': 'text/javascript' };
  const name = url.pathname.slice(1);
  if (/^[\w.-]+$/.test(name) && TYPES[path.extname(name)]) {
    const file = path.join(__dirname, 'public', name);
    if (fs.existsSync(file)) {
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)], 'Cache-Control': 'public, max-age=86400' });
      return fs.createReadStream(file).pipe(res);
    }
  }

  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`Live scoreboard running → http://localhost:${PORT}`);
});
