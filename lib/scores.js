// Shared scoreboard logic: used by server.js (local) and api/*.js (Vercel).
//
// Data can come from several SOURCES. Each source knows how to fetch its own
// data and translate it into the same simple match shape, so the page never
// needs to know where a match came from (apart from the "Source" badge).

const ESPN_URL = process.env.UPSTREAM || 'https://site.api.espn.com/apis/site/v2/sports';
const CRICKETDATA_URL = process.env.CRICKETDATA_URL || 'https://api.cricapi.com/v1';
const CRICKETDATA_KEY = process.env.CRICKETDATA_API_KEY || '';   // set in Vercel → Settings → Environment Variables

// The two views the page offers.
const LEAGUES = {
  'cricket-intl': 'International',   // country-vs-country matches only
  cricket: 'All series',             // every series, including domestic
};

// ── Source 1: ESPN (free, no key) ───────────────────────────────────
// Games are grouped by series, and a score is text like "215 & 34/2 (15 ov)".
function translateEspn(json) {
  return (json.scores || []).flatMap(group => {
    const series = group.leagues?.[0]?.name || '';
    const leagueId = group.leagues?.[0]?.id || '';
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
      // The match page if ESPN gives one, else the feed.
      const links = ev.links || [];
      const page = (links.find(l => (l.rel || []).includes('summary')) || links[0] || {}).href;
      return {
        id: `espn-${ev.id}`, state: st.state || 'pre',
        source: { name: 'ESPN', url: page || `${ESPN_URL}/cricket/scorepanel` },
        start: ev.date || comp.date || '',
        venue: comp.venue ? {
          name: comp.venue.fullName || '',
          city: comp.venue.address?.city || (comp.venue.fullName || '').split(',').pop().trim(),
          country: comp.venue.address?.country || '',
        } : null,
        detail: st.detail || st.shortDetail || '',
        series, format: cls.generalClassCard || '', international, scoreIsText: true, teams,
        // Lets the page ask for this match's full scorecard (see getScorecard).
        scorecard: leagueId ? { source: 'espn', league: String(leagueId), event: String(ev.id) } : null,
      };
    });
  });
}

// ── Full scorecard for one ESPN match ───────────────────────────────
// ESPN's match summary holds each innings' total, extras and fall of wickets,
// and every player's batting and bowling figures per innings.
const statMap = obj => {
  const out = {};
  for (const c of obj?.statistics?.categories || []) for (const st of c.stats || []) {
    out[st.name] = st.displayValue ?? st.value;
  }
  return out;
};
const num = v => (v === undefined || v === null || v === '' ? '' : String(v));

function translateScorecard(json) {
  const comp = json.header?.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const status = comp.status?.type || json.status?.type || {};
  const teamName = c => c.team?.shortDisplayName || c.team?.displayName || '';

  // Players per team, matched by team id (falls back to name).
  const rosterFor = c => (json.rosters || []).find(r =>
    (r.team?.id && r.team.id === c.team?.id) || r.team?.displayName === c.team?.displayName)?.roster || [];

  const innings = [];
  for (const c of competitors) {
    for (const ls of c.linescores || []) {
      if (ls.runs === undefined && !ls.score) continue;            // innings not started
      const period = Number(ls.period);
      const other = competitors.find(x => x !== c) || {};
      const totals = statMap(ls);

      const batting = rosterFor(c).flatMap(pl => {
        const inn = (pl.linescores || []).find(l => Number(l.period) === period);
        const entry = (inn?.linescores || []).find(e => e.batting);
        if (!entry) return [];
        const st = statMap(entry);
        const card = st.dismissalCard || '';
        const out = entry.batting.outDetails?.shortText || '';
        const balls = Number(st.ballsFaced || 0);
        if (!balls && !out && !/not out/i.test(card)) return [];      // did not bat
        return [{
          order: Number(entry.batting.order || entry.order || 99),
          name: pl.athlete?.displayName || pl.athlete?.name || '',
          captain: Boolean(pl.captain),
          dismissal: out || (card && card !== 'out' ? card : ''),
          notOut: !out && /not out/i.test(card),
          current: Boolean(entry.batting.active),
          r: num(st.runs), b: num(st.ballsFaced), fours: num(st.fours), sixes: num(st.sixes), sr: num(st.strikeRate),
        }];
      }).sort((a, b) => a.order - b.order);

      const bowling = rosterFor(other).flatMap(pl => {
        const inn = (pl.linescores || []).find(l => Number(l.period) === period);
        const entry = (inn?.linescores || []).find(e => e.bowling);
        if (!entry) return [];
        const st = statMap(entry);
        if (!Number(st.overs || 0) && !Number(st.balls || 0)) return [];
        return [{
          order: Number(entry.bowling.order || entry.order || 99),
          name: pl.athlete?.displayName || pl.athlete?.name || '',
          current: Boolean(entry.bowling.active),
          o: num(st.overs), m: num(st.maidens), r: num(st.conceded), w: num(st.wickets), econ: num(st.economyRate),
          wd: num(st.wides), nb: num(st.noballs),
        }];
      }).sort((a, b) => a.order - b.order);

      const ex = ['byes', 'legbyes', 'wides', 'noballs', 'penalties']
        .map((k, i) => [['b', 'lb', 'w', 'nb', 'p'][i], Number(totals[k] || 0)]).filter(([, v]) => v);

      innings.push({
        period,
        team: teamName(c),
        score: ls.score || `${ls.runs}/${ls.wickets}`,
        runs: num(ls.runs), wickets: num(ls.wickets), overs: num(ls.overs),
        description: ls.description || '',
        current: Boolean(Number(ls.isCurrent)) || (status.state === 'in' && Boolean(ls.isBatting) && period === Math.max(...(c.linescores || []).map(l => Number(l.period) || 0))),
        target: Number(ls.target) || 0,
        extras: { total: num(totals.extras), detail: ex.map(([k, v]) => `${k} ${v}`).join(', ') },
        batting, bowling,
        fow: (ls.fow || []).map(f => ({
          n: num(f.wicketNumber), runs: num(f.runs), over: num(f.wicketOver),
          name: f.athlete?.displayName || f.athlete?.name || '',
        })),
      });
    }
  }
  innings.sort((a, b) => a.period - b.period);
  return {
    teams: competitors.map(c => ({ name: teamName(c), score: c.score || '' })),
    status: status.detail || json.status?.summary || '',
    state: status.state || '',
    innings,
  };
}

const cardCache = {};   // "league/event" -> { at, card }
async function getScorecard(source, league, event) {
  if (source !== 'espn' || !/^\d+$/.test(league) || !/^\d+$/.test(event)) throw new Error('No detailed scorecard for this match');
  const key = `${league}/${event}`;
  const hit = cardCache[key];
  if (hit && Date.now() - hit.at < 15 * 1000) return hit.card;
  try {
    const card = translateScorecard(await getJson(`${ESPN_URL}/cricket/${league}/summary?event=${event}`, 8000));
    cardCache[key] = { at: Date.now(), card };
    return card;
  } catch (err) {
    if (hit) return { ...hit.card, stale: true };
    throw err;
  }
}

// ── Source 2: CricketData.org (free plan: 100 calls a day, needs a key) ──
const CD_FORMATS = { test: 'Test', odi: 'ODI', t20: 'T20' };

function translateCricketData(json) {
  if (json.status !== 'success') throw new Error(json.reason || 'source refused the request');
  return (json.data || []).map(m => {
    const name = m.name || '';
    const international = /\b(Test|ODI|T20I)\b/i.test(name);
    let format = CD_FORMATS[(m.matchType || '').toLowerCase()] || (m.matchType || '').toUpperCase();
    if (format === 'T20' && /\bT20I\b/i.test(name)) format = 'T20I';
    const innings = m.score || [];
    const logos = Object.fromEntries((m.teamInfo || []).map(t => [t.name, t.img]));
    const teams = (m.teams || []).map(team => ({
      name: team,
      logo: logos[team] && !/icon512/.test(logos[team]) ? logos[team] : '',
      record: '',
      // Innings are labelled like "India Inning 1"; join a team's innings with "&".
      score: innings
        .filter(s => (s.inning || '').toLowerCase().startsWith(team.toLowerCase()))
        .map(s => `${s.r}${s.w < 10 ? `/${s.w}` : ''} (${s.o} ov)`)
        .join(' & '),
      winner: false,
    }));
    const state = m.matchEnded ? 'post'
      : m.matchStarted || innings.length ? 'in' : 'pre';
    const gmt = m.dateTimeGMT || '';
    const venue = m.venue || '';
    return {
      id: `cd-${m.id}`, state,
      source: { name: 'CricketData.org', url: 'https://cricketdata.org/' },
      start: gmt && !/Z|[+-]\d\d:?\d\d$/.test(gmt) ? `${gmt}Z` : gmt,
      venue: venue ? { name: venue, city: venue.split(',').pop().trim(), country: '' } : null,
      detail: m.status || '',
      series: name.includes(',') ? name.split(',').slice(1).join(',').trim() : name,
      format, international, scoreIsText: true, teams,
    };
  });
}

const SOURCES = {
  espn: {
    name: 'ESPN',
    site: 'https://www.espncricinfo.com',
    refreshSeconds: 15,
    available: () => true,
    note: 'Free, no key needed',
    url: () => `${ESPN_URL}/cricket/scorepanel`,
    translate: translateEspn,
  },
  cricketdata: {
    name: 'CricketData.org',
    site: 'https://cricketdata.org',
    // The free plan allows 100 calls a day, so ask at most every 15 minutes.
    refreshSeconds: 15 * 60,
    available: () => Boolean(CRICKETDATA_KEY),
    note: 'Needs a free API key (CRICKETDATA_API_KEY)',
    url: () => `${CRICKETDATA_URL}/currentMatches?apikey=${encodeURIComponent(CRICKETDATA_KEY)}&offset=0`,
    translate: translateCricketData,
  },
};

function listSources() {
  return Object.entries(SOURCES).map(([key, s]) => ({
    key, name: s.name, site: s.site, available: s.available(),
    note: s.available() ? `Updates every ${s.refreshSeconds >= 60 ? `${s.refreshSeconds / 60} min` : `${s.refreshSeconds} s`}` : s.note,
  }));
}

// ── Local time zone for each venue (Open-Meteo place lookup: free, no key) ──
const GEO_URL = process.env.GEO_URL || 'https://geocoding-api.open-meteo.com/v1/search';
const geoCache = {};      // "City|Country" -> { tz } (places don't move)

async function getJson(url, ms = 5000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return res.json();
}

async function placeFor(city, country) {
  const key = `${city}|${country}`;
  if (key in geoCache) return geoCache[key];
  const q = `${GEO_URL}?name=${encodeURIComponent(city)}&count=10&language=en&format=json`;
  const results = (await getJson(q)).results || [];
  const hit = results.find(r => r.country === country) || results[0];
  geoCache[key] = hit ? { tz: hit.timezone } : null;
  return geoCache[key];
}

// Adds each venue's time zone. If the lookup fails, matches still show;
// their start time is then shown in the viewer's own time.
async function addVenueDetails(games) {
  const keys = [...new Set(games.filter(g => g.venue?.city).map(g => `${g.venue.city}|${g.venue.country}`))];
  const info = {};
  await Promise.all(keys.map(async key => {
    try {
      const [city, country] = key.split('|');
      const place = await placeFor(city, country);
      if (place) info[key] = place;
    } catch (err) {
      console.error(`time zone ${key}: ${err.message}`);
    }
  }));
  for (const g of games) {
    const i = g.venue && info[`${g.venue.city}|${g.venue.country}`];
    if (i) g.venue.tz = i.tz;
  }
  return games;
}

// ── The messenger + notebook: fetch each source, cached at its own pace ──
const cache = {};   // sourceKey -> { at, games }

async function fetchSource(key) {
  const src = SOURCES[key];
  const hit = cache[key];
  if (hit && Date.now() - hit.at < src.refreshSeconds * 1000) return { ...hit, fromCache: true };
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const games = src.translate(await getJson(src.url(), 8000))
        .filter(g => g.state !== 'post');   // only live and upcoming matches are shown
      cache[key] = { at: Date.now(), games };
      return cache[key];
    } catch (err) {
      lastErr = err;
      if (attempt === 1) await new Promise(r => setTimeout(r, 1000));
    }
  }
  // Message without the request address, so a key can never leak into the page.
  console.error(`[${new Date().toISOString()}] ${key}: ${lastErr.message}`);
  if (hit) return { ...hit, stale: true };
  throw new Error(`${src.name}: ${lastErr.message.replace(/apikey=[^&\s]+/gi, 'apikey=…')}`);
}

// The same match can come from two sources; keep the first one picked.
const norm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
const matchKey = g => `${g.teams.map(t => norm(t.name)).sort().join('|')}|${(g.start || '').slice(0, 10)}`;

async function getScores(league, sourceKeys) {
  const wanted = (sourceKeys && sourceKeys.length ? sourceKeys : ['espn'])
    .filter(k => SOURCES[k] && SOURCES[k].available());
  if (!wanted.length) throw new Error('None of the chosen sources is available');

  const results = await Promise.all(wanted.map(async key => {
    try { return { key, ...(await fetchSource(key)) }; }
    catch (err) { return { key, error: err.message }; }
  }));
  if (results.every(r => r.error)) throw new Error(results.map(r => r.error).join('; '));

  const seen = new Set();
  let games = [];
  for (const r of results) {
    for (const g of r.games || []) {
      const k = matchKey(g);
      if (seen.has(k)) continue;
      seen.add(k);
      games.push(structuredClone(g));
    }
  }
  if (league === 'cricket-intl') games = games.filter(g => g.international);
  await addVenueDetails(games);

  const ok = results.filter(r => !r.error);
  return {
    games,
    updatedAt: Math.min(...ok.map(r => r.at)),
    stale: ok.some(r => r.stale),
    sources: results.map(r => ({ key: r.key, name: SOURCES[r.key].name, ok: !r.error, error: r.error, updatedAt: r.at })),
  };
}

module.exports = { LEAGUES, SOURCES, listSources, getScores, getScorecard };
