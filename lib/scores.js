// Shared scoreboard logic: used by server.js (local) and api/scores.js (Vercel).
const UPSTREAM = process.env.UPSTREAM || 'https://site.api.espn.com/apis/site/v2/sports';
// With a paid API you'd keep the key here, never in the page:
// const API_KEY = process.env.SPORTS_API_KEY;
const CACHE_SECONDS = 15;


// Cricket only. To bring other sports back, add e.g.  nba: 'basketball/nba'
const LEAGUES = {
  'cricket-intl': 'cricket',    // country-vs-country matches only
  cricket: 'cricket',           // every series, including domestic
};

// ── The notebook (cache): one entry per league ──────────────────────
const cache = {}; // { nba: { at: timestamp, games: [...] } }

// ── The translator: ESPN's shape → our own simple shape ─────────────
// Add another source later? Write another translator returning this same shape.
function translateEspn(json) {
  return (json.events || []).map(ev => {
    const comp = ev.competitions?.[0] || {};
    const st = ev.status?.type || comp.status?.type || {};
    const teams = [...(comp.competitors || [])]
      .sort((a, b) => (a.homeAway === 'away' ? 0 : 1) - (b.homeAway === 'away' ? 0 : 1))
      .map(c => ({
        name: c.team?.shortDisplayName || c.team?.displayName || 'TBD',
        logo: c.team?.logo || '',
        record: c.records?.[0]?.summary || '',
        score: c.score ?? '',
      }));
    return { id: ev.id, state: st.state || 'pre', detail: st.shortDetail || '', teams };
  });
}

// Cricket needs its own translator: games are grouped by series, and a score
// is text like "215 & 34/2 (15 ov)", not a single number.
function translateEspnCricket(json) {
  return (json.scores || []).flatMap(group => {
    const series = group.leagues?.[0]?.name || '';
    return (group.events || []).map(ev => {
      const comp = ev.competitions?.[0] || {};
      const st = ev.status?.type || comp.status?.type || {};
      const cls = comp.class || {};
      const raw = comp.competitors || [];
      // International = ESPN gives it an international class (Test/ODI/T20I = non-zero),
      // or the two teams come from different countries (e.g. Nepal v Uganda).
      const countries = new Set(raw.map(c => c.team?.countryCode).filter(Boolean));
      const international = Number(cls.internationalClassId) > 0 || countries.size > 1;
      const teams = [...raw]
        .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
        .map(c => ({
          name: c.team?.shortDisplayName || c.team?.displayName || 'TBD',
          logo: c.team?.logo || '',
          record: '',
          score: c.score || '',
          winner: c.winner === true || c.winner === 'true', // ESPN sends "true"/"false" as text here
        }));
      // Where this match's data comes from: the match page if ESPN gives one, else the feed.
      const links = ev.links || [];
      const page = (links.find(l => (l.rel || []).includes('summary')) || links[0] || {}).href;
      return {
        id: ev.id, state: st.state || 'pre',
        source: { name: 'ESPN', url: page || `${UPSTREAM}/cricket/scorepanel` },
        detail: st.detail || st.shortDetail || '',
        series, format: cls.generalClassCard || '', international, scoreIsText: true, teams,
      };
    });
  });
}

// ── The messenger: ask the source, retry once if it fails ──────────
async function fetchLeague(key) {
  const isCricket = key.startsWith('cricket');
  const url = isCricket ? `${UPSTREAM}/cricket/scorepanel` : `${UPSTREAM}/${LEAGUES[key]}/scoreboard`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`source answered ${res.status}`);
      const json = await res.json();
      if (!isCricket) return translateEspn(json);
      const games = translateEspnCricket(json);
      return key === 'cricket-intl' ? games.filter(g => g.international) : games;
    } catch (err) {
      if (attempt === 2) throw err;
      await new Promise(r => setTimeout(r, 1000));
    }
  }
}

async function getScores(key) {
  const hit = cache[key];
  if (hit && Date.now() - hit.at < CACHE_SECONDS * 1000) {
    return { games: hit.games, updatedAt: hit.at, fromCache: true };
  }
  try {
    const games = await fetchLeague(key);
    cache[key] = { at: Date.now(), games };
    return { games, updatedAt: cache[key].at, fromCache: false };
  } catch (err) {
    console.error(`[${new Date().toISOString()}] ${key}: ${err.message}`);
    if (hit) return { games: hit.games, updatedAt: hit.at, stale: true }; // serve old scores
    throw err;
  }
}

module.exports = { LEAGUES, getScores, CACHE_SECONDS };
