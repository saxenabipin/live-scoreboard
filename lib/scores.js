// Shared scoreboard logic: used by server.js (local) and api/*.js (Vercel).
//
// Data can come from several SOURCES. Each source knows how to fetch its own
// data and translate it into the same simple match shape, so the page never
// needs to know where a match came from (apart from the "Source" badge).

const ESPN_URL = process.env.UPSTREAM || 'https://site.api.espn.com/apis/site/v2/sports';
const CRICKETDATA_URL = process.env.CRICKETDATA_URL || 'https://api.cricapi.com/v1';
const CRICKETDATA_KEY = process.env.CRICKETDATA_API_KEY || '';   // set in Vercel → Settings → Environment Variables

// ── Sports and their competitions ───────────────────────────────────
// Each competition is one choice in the page's second drop-down. For ESPN,
// `leagues` are the feed paths fetched and combined for that choice.
const SPORTS = {
  cricket: {
    name: 'Cricket', filterLabel: 'Format', sources: ['espn', 'cricketdata'], path: 'cricket',
    // Cricket tables exist per series; the series on now are found from the live feed.
    // These leagues are always listed, even in their off-season (ESPN league ids).
    pinned: [{ league: '8048', name: 'Indian Premier League' }],
    columns: ['M', 'W', 'L', 'D', 'T', 'N/R', 'NR', 'Pts', 'PTS', 'NRR'],
    competitions: [
      { key: 'cricket-intl', name: 'International', intlOnly: true },
      { key: 'cricket', name: 'All series' },
    ],
  },
  soccer: {
    name: 'Soccer', path: 'soccer', filterLabel: 'League', sources: ['espn'], homeFirst: true,
    standings: ['eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions', 'usa.1'],
    columns: ['GP', 'W', 'D', 'L', 'GD', 'P'],
    competitions: [
      { key: 'soccer-top', name: 'Top leagues', leagues: ['eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions', 'usa.1'] },
      { key: 'soccer-eng.1', name: 'Premier League', leagues: ['eng.1'] },
      { key: 'soccer-esp.1', name: 'La Liga', leagues: ['esp.1'] },
      { key: 'soccer-ita.1', name: 'Serie A', leagues: ['ita.1'] },
      { key: 'soccer-ger.1', name: 'Bundesliga', leagues: ['ger.1'] },
      { key: 'soccer-fra.1', name: 'Ligue 1', leagues: ['fra.1'] },
      { key: 'soccer-uefa.champions', name: 'Champions League', leagues: ['uefa.champions'] },
      { key: 'soccer-usa.1', name: 'MLS', leagues: ['usa.1'] },
    ],
  },
  basketball: {
    name: 'Basketball', path: 'basketball', filterLabel: 'League', sources: ['espn'],
    standings: ['nba', 'wnba'],
    columns: ['W', 'L', 'PCT', 'GB', 'L10', 'STRK'],
    competitions: [
      { key: 'basketball-all', name: 'All leagues', leagues: ['nba', 'wnba', 'mens-college-basketball', 'womens-college-basketball'] },
      { key: 'basketball-nba', name: 'NBA', leagues: ['nba'] },
      { key: 'basketball-wnba', name: 'WNBA', leagues: ['wnba'] },
      { key: 'basketball-ncaam', name: "College (men's)", leagues: ['mens-college-basketball'] },
      { key: 'basketball-ncaaw', name: "College (women's)", leagues: ['womens-college-basketball'] },
    ],
  },
  football: {
    name: 'American football', path: 'football', filterLabel: 'League', sources: ['espn'],
    standings: ['nfl'],
    columns: ['W', 'L', 'T', 'PCT', 'DIFF', 'STRK'],
    competitions: [
      { key: 'football-all', name: 'All leagues', leagues: ['nfl', 'college-football'] },
      { key: 'football-nfl', name: 'NFL', leagues: ['nfl'] },
      { key: 'football-college', name: 'College football', leagues: ['college-football'] },
    ],
  },
  baseball: {
    name: 'Baseball', path: 'baseball', filterLabel: 'League', sources: ['espn'],
    standings: ['mlb'],
    columns: ['W', 'L', 'PCT', 'GB', 'L10', 'STRK'],
    competitions: [{ key: 'baseball-mlb', name: 'MLB', leagues: ['mlb'] }],
  },
  hockey: {
    name: 'Ice hockey', path: 'hockey', filterLabel: 'League', sources: ['espn'],
    standings: ['nhl'],
    columns: ['GP', 'W', 'L', 'OTL', 'PTS', 'STRK'],
    competitions: [{ key: 'hockey-nhl', name: 'NHL', leagues: ['nhl'] }],
  },
};

// Every competition by its key, with its sport attached.
const COMPETITIONS = {};
for (const [sportKey, sp] of Object.entries(SPORTS)) {
  for (const c of sp.competitions) COMPETITIONS[c.key] = { ...c, sport: sportKey };
}
const LEAGUES = COMPETITIONS;   // kept for server.js / api: "is this a known choice?"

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
          id: String(c.team?.id || ''), abbr: c.team?.abbreviation || '', national: Boolean(c.team?.isNational) || international,
          name: c.team?.displayName || c.team?.shortDisplayName || 'TBD',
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
        standingsRef: leagueId ? { sport: 'cricket', league: String(leagueId) } : null,
      };
    });
  });
}

// ESPN's other sports share one scoreboard shape: events → competitions → competitors.
function translateEspnTeams(json, sportKey, league) {
  const sp = SPORTS[sportKey];
  const leagueName = json.leagues?.[0]?.abbreviation || json.leagues?.[0]?.name || league;
  return (json.events || []).map(ev => {
    const comp = ev.competitions?.[0] || {};
    const st = ev.status?.type || comp.status?.type || {};
    const homeRank = c => (c.homeAway === 'home' ? 0 : 1);
    const teams = [...(comp.competitors || [])]
      .sort((a, b) => sp.homeFirst ? homeRank(a) - homeRank(b) : homeRank(b) - homeRank(a))
      .map(c => ({
        id: String(c.team?.id || ''), abbr: c.team?.abbreviation || '', national: Boolean(c.team?.isNational),
        name: c.team?.shortDisplayName || c.team?.displayName || c.athlete?.displayName || 'TBD',
        logo: c.team?.logo || '',
        record: c.records?.[0]?.summary || '',
        score: c.score ?? '',
        winner: c.winner === true,
      }));
    const links = ev.links || [];
    const page = (links.find(l => (l.rel || []).includes('summary')) || links[0] || {}).href;
    const v = comp.venue;
    return {
      id: `espn-${league}-${ev.id}`, state: st.state || 'pre',
      source: { name: 'ESPN', url: page || `${ESPN_URL}/${sp.path}/${league}/scoreboard` },
      start: ev.date || comp.date || '',
      venue: v ? { name: v.fullName || '', city: v.address?.city || '', state: v.address?.state || '', country: v.address?.country || '' } : null,
      detail: st.shortDetail || st.detail || '',
      series: leagueName, format: leagueName, international: false, scoreIsText: false, teams,
      scorecard: null,
      standingsRef: (sp.standings || []).includes(league) ? { sport: sportKey, league } : null,
    };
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

// ── Standings (league tables) ───────────────────────────────────────
// ESPN: /apis/v2/sports/{sport}/{league}/standings → children (conferences or
// one table) → standings.entries (team + stats). Cached for 5 minutes.
const STANDINGS_URL = process.env.STANDINGS_URL || 'https://site.api.espn.com/apis/v2/sports';
const STANDINGS_SECONDS = 5 * 60;
const standingsCache = {};

const statsOf = entry => {
  const byAbbr = {}, byName = {};
  for (const st of entry.stats || []) {
    const v = st.displayValue ?? st.summary ?? (st.value ?? '');
    if (st.abbreviation) byAbbr[st.abbreviation.toUpperCase()] = v;
    if (st.name) byName[st.name] = st.value ?? Number(st.displayValue);
  }
  return { byAbbr, byName };
};

function translateStandings(json, sportKey, league) {
  const sp = SPORTS[sportKey];
  // Flatten: some leagues nest divisions inside conferences.
  const flat = node => node.standings?.entries ? [node] : (node.children || []).flatMap(flat);
  const tables = flat(json);
  const groups = tables.map(t => {
    const rows = (t.standings.entries || []).map((e, i) => {
      const { byAbbr, byName } = statsOf(e);
      const rank = Number(byName.rank) || Number(byAbbr.R) || 0;
      const seed = Number(byName.playoffSeed) || 0;
      const color = (e.note?.color || '').replace(/^#+/, '#');
      return {
        order: i, rank, seed, pct: Number(byName.winPercent) || 0, pts: Number(byName.points) || 0,
        team: {
          id: String(e.team?.id || ''), name: e.team?.displayName || e.team?.shortDisplayName || e.team?.name || '',
          abbr: e.team?.abbreviation || '', logo: e.team?.logos?.[0]?.href || '', national: Boolean(e.team?.isNational),
        },
        note: e.note ? { color: /^#[0-9a-f]{3,8}$/i.test(color) ? color : '', text: e.note.description || '' } : null,
        cells: byAbbr,
      };
    });
    const by = rows.some(r => r.rank) ? (a, b) => (a.rank || 999) - (b.rank || 999)
      : rows.some(r => r.seed) ? (a, b) => (a.seed || 999) - (b.seed || 999)
      : (a, b) => b.pct - a.pct || b.pts - a.pts || a.order - b.order;
    rows.sort(by).forEach((r, i) => { r.pos = r.rank || r.seed || i + 1; });
    return { name: t.name || t.abbreviation || '', short: t.abbreviation || t.name || '', rows };
  }).filter(g => g.rows.length);

  // Only the columns this league actually has, in the sport's preferred order.
  const present = new Set(groups.flatMap(g => g.rows.flatMap(r => Object.keys(r.cells))));
  const columns = [];
  for (const c of sp.columns || []) {   // first spelling wins ("Pts" vs "PTS")
    if (present.has(c.toUpperCase()) && !columns.some(x => x.toUpperCase() === c.toUpperCase())) columns.push(c);
  }
  for (const g of groups) for (const r of g.rows) {
    r.cells = Object.fromEntries(columns.map(c => [c, r.cells[c.toUpperCase()] ?? '']));
    delete r.order; delete r.rank; delete r.seed; delete r.pct; delete r.pts;
  }
  const notes = [...new Map(groups.flatMap(g => g.rows).filter(r => r.note?.color && r.note.text)
    .map(r => [r.note.text, r.note.color])).entries()].map(([text, color]) => ({ text, color }));
  // Season label and whether it's over / not started. ESPN gives the season's dates
  // on some leagues (top-level `season`), and a display name on the tables.
  const firstTable = tables[0]?.standings || {};
  const seasonName = firstTable.seasonDisplayName || json.season?.displayName || json.seasons?.[0]?.displayName
    || (json.season?.year ? String(json.season.year) : '');
  const start = Date.parse(json.season?.startDate || ''), end = Date.parse(json.season?.endDate || '');
  const now = Date.now();
  const phase = !groups.length && start > now ? 'upcoming'
    : end && end < now ? 'over'
    : start && start > now ? 'over'          // showing last season's table before the next starts
    : 'on';
  return {
    key: league, name: json.abbreviation && json.abbreviation.length > 3 ? json.name || json.abbreviation : json.name || league,
    season: seasonName, phase,
    next: start > now ? { start: json.season.startDate, end: json.season.endDate || '', year: json.season.year || '' } : null,
    columns, notes, groups,
  };
}

async function getLeagueStandings(sportKey, league) {
  const sp = SPORTS[sportKey];
  if (!sp || !/^[\w.-]+$/.test(league)) throw new Error('Unknown league');
  const key = `${sportKey}/${league}`;
  const hit = standingsCache[key];
  if (hit && Date.now() - hit.at < STANDINGS_SECONDS * 1000) return hit.table;
  try {
    const table = translateStandings(await getJson(`${STANDINGS_URL}/${sp.path}/${league}/standings`, 6000), sportKey, league);
    standingsCache[key] = { at: Date.now(), table };
    return table;
  } catch (err) {
    if (hit) return hit.table;
    throw err;
  }
}

// All the tables for one sport. Cricket uses the series being played now.
async function getStandings(sportKey) {
  const sp = SPORTS[sportKey];
  if (!sp) throw new Error('Unknown sport');
  let leagues = sp.standings || [];
  if (sportKey === 'cricket') {
    let current = [];
    try {
      const { games } = await cached('espn:cricket', 15, `${ESPN_URL}/cricket/scorepanel`, translateEspn);
      current = games.map(g => g.standingsRef?.league).filter(Boolean);
    } catch {}
    leagues = [...new Set([...current, ...(sp.pinned || []).map(p => p.league)])];
  }
  const parts = await Promise.allSettled(leagues.map(l => getLeagueStandings(sportKey, l)));
  // Keep tables with teams, plus off-season leagues we can show the next season for.
  const tables = parts.filter(p => p.status === 'fulfilled' && (p.value.groups.length || p.value.next)).map(p => p.value);
  // Leagues being played now first; off-season ones after.
  tables.sort((a, b) => (a.phase === 'on' ? 0 : 1) - (b.phase === 'on' ? 0 : 1));
  if (!tables.length && parts.some(p => p.status === 'rejected')) throw parts.find(p => p.status === 'rejected').reason;
  return { sport: sportKey, name: sp.name, tables };
}

// Puts each team's table position on the match cards.
async function addStandings(games) {
  const refs = [...new Map(games.filter(g => g.standingsRef).map(g => [`${g.standingsRef.sport}/${g.standingsRef.league}`, g.standingsRef])).values()];
  const tables = {};
  await Promise.all(refs.map(async r => {
    // Don't hold the scores up: wait at most 1.5 s. A slower table keeps loading
    // in the background and appears on the next refresh.
    const slow = new Promise(resolve => setTimeout(resolve, 1500, null));
    const work = getLeagueStandings(r.sport, r.league).catch(() => null);
    const table = await Promise.race([work, slow]);
    if (table) tables[`${r.sport}/${r.league}`] = table;
  }));
  for (const g of games) {
    const t = g.standingsRef && tables[`${g.standingsRef.sport}/${g.standingsRef.league}`];
    if (!t) continue;
    for (const team of g.teams) {
      for (const grp of t.groups) {
        const row = grp.rows.find(r => r.team.id && r.team.id === team.id);
        if (row) {
          team.standing = { pos: row.pos, of: grp.rows.length, group: t.groups.length > 1 ? grp.short : '' };
          break;
        }
      }
    }
  }
  return games;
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
    site: 'https://www.espn.com',
    refreshSeconds: 15,
    available: () => true,
    note: 'Free, no key needed',
    async load(comp) {
      if (comp.sport === 'cricket') {
        return cached('espn:cricket', this.refreshSeconds, `${ESPN_URL}/cricket/scorepanel`, translateEspn);
      }
      const sp = SPORTS[comp.sport];
      // Fetch every league of this choice; one league failing doesn't sink the rest.
      const parts = await Promise.allSettled(comp.leagues.map(l =>
        cached(`espn:${sp.path}/${l}`, this.refreshSeconds, `${ESPN_URL}/${sp.path}/${l}/scoreboard`, j => translateEspnTeams(j, comp.sport, l))));
      const ok = parts.filter(p => p.status === 'fulfilled').map(p => p.value);
      if (!ok.length) throw parts[0].reason;
      return { at: Math.min(...ok.map(p => p.at)), stale: ok.some(p => p.stale), games: ok.flatMap(p => p.games) };
    },
  },
  cricketdata: {
    name: 'CricketData.org',
    site: 'https://cricketdata.org',
    // The free plan allows 100 calls a day, so ask at most every 15 minutes.
    refreshSeconds: 15 * 60,
    available: () => Boolean(CRICKETDATA_KEY),
    note: 'Needs a free API key (CRICKETDATA_API_KEY)',
    load() {
      return cached('cricketdata', this.refreshSeconds,
        `${CRICKETDATA_URL}/currentMatches?apikey=${encodeURIComponent(CRICKETDATA_KEY)}&offset=0`, translateCricketData);
    },
  },
};

function listSources() {
  return Object.entries(SOURCES).map(([key, s]) => ({
    key, name: s.name, site: s.site, available: s.available(),
    note: s.available() ? `Updates every ${s.refreshSeconds >= 60 ? `${s.refreshSeconds / 60} min` : `${s.refreshSeconds} s`}` : s.note,
  }));
}

function listSports() {
  return Object.entries(SPORTS).map(([key, sp]) => ({
    key, name: sp.name, filterLabel: sp.filterLabel, sources: sp.sources,
    competitions: sp.competitions.map(c => ({ key: c.key, name: c.name })),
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

const US_STATES = Object.fromEntries(('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming')
  .split('|').map(x => [x.slice(0, 2), x.slice(3)]));
const COUNTRY_ALIASES = { USA: 'United States', 'United States of America': 'United States', England: 'United Kingdom', Scotland: 'United Kingdom', Wales: 'United Kingdom' };

async function placeFor(city, country, state = '') {
  const key = `${city}|${country}|${state}`;
  if (key in geoCache) return geoCache[key];
  const q = `${GEO_URL}?name=${encodeURIComponent(city)}&count=10&language=en&format=json`;
  const results = (await getJson(q)).results || [];
  const want = COUNTRY_ALIASES[country] || country;
  const region = US_STATES[state] || state;
  const hit = (region && results.find(r => r.admin1 === region))
    || (want && results.find(r => r.country === want))
    || (!country && state && US_STATES[state] && results.find(r => r.country === 'United States'))
    || results[0];
  geoCache[key] = hit ? { tz: hit.timezone } : null;
  return geoCache[key];
}

// Adds each venue's time zone. If the lookup fails, matches still show;
// their start time is then shown in the viewer's own time.
async function addVenueDetails(games) {
  const keyOf = g => `${g.venue.city}|${g.venue.country}|${g.venue.state || ''}`;
  const keys = [...new Set(games.filter(g => g.venue?.city).map(keyOf))];
  const info = {};
  await Promise.all(keys.map(async key => {
    try {
      const [city, country, state] = key.split('|');
      const place = await placeFor(city, country, state);
      if (place) info[key] = place;
    } catch (err) {
      console.error(`time zone ${key}: ${err.message}`);
    }
  }));
  for (const g of games) {
    const i = g.venue?.city && info[keyOf(g)];
    if (i) g.venue.tz = i.tz;
  }
  return games;
}

// ── The messenger + notebook: fetch a feed, cached at its own pace ──
const cache = {};   // feed key -> { at, games }

async function cached(key, seconds, url, translate) {
  const hit = cache[key];
  if (hit && Date.now() - hit.at < seconds * 1000) return { ...hit, fromCache: true };
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const games = translate(await getJson(url, 8000))
        .filter(g => g.state !== 'post');   // only live and upcoming matches are shown
      cache[key] = { at: Date.now(), games };
      return cache[key];
    } catch (err) {
      lastErr = err;
      if (attempt === 1) await new Promise(r => setTimeout(r, 1000));
    }
  }
  // Message without the request address, so a key can never leak into the page.
  const msg = lastErr.message.replace(/apikey=[^&\s]+/gi, 'apikey=…');
  console.error(`[${new Date().toISOString()}] ${key}: ${msg}`);
  if (hit) return { ...hit, stale: true };
  throw new Error(msg);
}

// The same match can come from two sources; keep the first one picked.
const norm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
const matchKey = g => `${g.teams.map(t => norm(t.name)).sort().join('|')}|${(g.start || '').slice(0, 10)}`;

async function getScores(compKey, sourceKeys) {
  const comp = COMPETITIONS[compKey];
  if (!comp) throw new Error('Unknown competition');
  const sport = SPORTS[comp.sport];
  const usable = sport.sources.filter(k => SOURCES[k].available());
  let wanted = (sourceKeys || []).filter(k => usable.includes(k));
  if (!wanted.length) wanted = usable.slice(0, 1);   // e.g. a cricket-only source picked for soccer

  const results = await Promise.all(wanted.map(async key => {
    try { return { key, ...(await SOURCES[key].load(comp)) }; }
    catch (err) { return { key, error: `${SOURCES[key].name}: ${err.message}` }; }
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
  if (comp.intlOnly) games = games.filter(g => g.international);
  await Promise.all([addVenueDetails(games), addStandings(games)]);

  const ok = results.filter(r => !r.error);
  return {
    games,
    updatedAt: Math.min(...ok.map(r => r.at)),
    stale: ok.some(r => r.stale),
    sources: results.map(r => ({ key: r.key, name: SOURCES[r.key].name, ok: !r.error, error: r.error, updatedAt: r.at })),
  };
}

module.exports = { LEAGUES, SPORTS, SOURCES, listSources, listSports, getScores, getScorecard, getStandings };
