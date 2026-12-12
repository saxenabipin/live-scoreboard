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
    pinned: [
      { league: '8048', name: 'Indian Premier League' },
      { name: 'Big Bash League' }, { name: 'Pakistan Super League' }, { name: 'Caribbean Premier League' },
      { name: 'SA20' }, { name: 'The Hundred' },
    ],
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
  tennis: {
    name: 'Tennis', path: 'tennis', filterLabel: 'Tournament', sources: ['espn'],
    standings: ['atp', 'wta'],          // world rankings (see getLeagueStandings)
    columns: ['PTS', 'MOVE'],
    competitions: [
      { key: 'tennis-all', name: 'ATP & WTA', leagues: ['atp', 'wta'] },
      { key: 'tennis-atp', name: 'ATP (men)', leagues: ['atp'] },
      { key: 'tennis-wta', name: 'WTA (women)', leagues: ['wta'] },
    ],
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

// ── Where to watch ──────────────────────────────────────────────────
// ESPN lists the official US broadcasters per match. We only link to services'
// own official sites; anything not in this list is shown by name without a link.
const WATCH_LINKS = [
  [/^peacock/i, 'Peacock', 'https://www.peacocktv.com/sports'],
  [/^espn\+|^espn plus/i, 'ESPN+', 'https://plus.espn.com/'],
  [/^(espn|espn2|espnu|espnews|sec network|acc network|abc)\b/i, null, 'https://www.espn.com/watch/'],
  [/^usa net/i, 'USA Network', 'https://www.usanetwork.com/live'],
  [/^(tele|telemundo|universo)/i, 'Telemundo', 'https://www.telemundodeportes.com/'],
  [/^nbc/i, null, 'https://www.nbcsports.com/watch'],
  [/^(cbs|cbssn|cbs sports)/i, null, 'https://www.cbssports.com/watch/'],
  [/^paramount/i, 'Paramount+', 'https://www.paramountplus.com/sports/'],
  [/^(fox|fs1|fs2|fox sports)/i, null, 'https://www.foxsports.com/live'],
  [/^(tnt|tbs|trutv|max)\b/i, null, 'https://www.max.com/sports'],
  [/^nba tv|^league pass/i, null, 'https://www.nba.com/watch'],
  [/^nfl net|^nfl\+/i, null, 'https://www.nfl.com/plus/'],
  [/^mlb net|^mlb\.tv/i, null, 'https://www.mlb.com/tv'],
  [/^nhl net/i, null, 'https://www.nhl.com/tv'],
  [/^(prime video|amazon)/i, 'Prime Video', 'https://www.amazon.com/primevideo'],
  [/^apple/i, 'Apple TV', 'https://tv.apple.com/'],
  [/^willow/i, 'Willow', 'https://www.willow.tv/'],
  [/^tennis channel|^t2/i, null, 'https://www.tennischannel.com/'],
  [/^dazn/i, 'DAZN', 'https://www.dazn.com/'],
  [/^bein/i, null, 'https://www.beinsports.com/us/'],
  [/^fubo/i, 'Fubo', 'https://www.fubo.tv/'],
  [/^univision|^tudn|^vix/i, null, 'https://www.vix.com/'],
];
function watchOf(comp) {
  const out = [];
  const add = (name, kind) => {
    name = String(name || '').trim();
    if (!name || out.some(w => w.name.toLowerCase() === name.toLowerCase())) return;
    const hit = WATCH_LINKS.find(([re]) => re.test(name));
    out.push({ name: (hit && hit[1]) || name, kind, url: hit ? hit[2] : '' });
  };
  for (const g of comp?.geoBroadcasts || []) {
    if (g.region && String(g.region).toLowerCase() !== 'us') continue;
    const t = String(g.type?.shortName || '').toUpperCase();
    add(g.media?.shortName || g.media?.name, t === 'STREAMING' ? 'Streaming' : t === 'RADIO' ? 'Radio' : 'TV');
  }
  if (!out.length) for (const b of comp?.broadcasts || []) for (const n of b.names || []) add(n, 'TV');
  return out.filter(w => w.kind !== 'Radio').slice(0, 6);
}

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
        watch: watchOf(comp),
        standingsRef: leagueId ? { sport: 'cricket', league: String(leagueId) } : null,
      };
    });
  });
}

// ESPN's other sports share one scoreboard shape: events → competitions → competitors.
// What each ESPN scoreboard says about its league's season, kept for the
// standings: season type and the next day with games.
const leagueMeta = {};

function translateEspnTeams(json, sportKey, league) {
  const sp = SPORTS[sportKey];
  const lg = json.leagues?.[0] || {};
  leagueMeta[`${sportKey}/${league}`] = {
    type: lg.season?.type?.name || '', year: lg.season?.year || json.season?.year || '',
    day: json.day?.date || '', at: Date.now(),
  };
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
      watch: watchOf(comp),
      details: { sport: sportKey, league, event: String(ev.id) },
      standingsRef: (sp.standings || []).includes(league) ? { sport: sportKey, league } : null,
    };
  });
}

// Tennis: tournaments (events) → draws (groupings, e.g. "Men's Singles") → matches.
// A player's "score" is their games in each set, e.g. "6 3 7⁽⁵⁾".
const SUP = n => String(n).split('').map(d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d] || d).join('');
function translateEspnTennis(json, league) {
  const lg = json.leagues?.[0] || {};
  leagueMeta[`tennis/${league}`] = { type: lg.season?.type?.name || '', year: lg.season?.year || '', day: json.day?.date || '', at: Date.now() };
  return (json.events || []).flatMap(ev => (ev.groupings || []).flatMap(gr => (gr.competitions || []).map(c => {
    const st = c.status?.type || {};
    const players = [...(c.competitors || [])].sort((a, b) => (a.order || 0) - (b.order || 0)).map(p => {
      const ath = p.athlete || {};
      const pair = p.roster?.athletes || p.athletes || [];   // doubles
      const name = ath.displayName || pair.map(x => x.athlete?.shortName || x.athlete?.displayName || x.shortName || x.displayName).filter(Boolean).join(' / ') || 'TBD';
      const flag = ath.flag?.href || pair[0]?.athlete?.flag?.href || pair[0]?.flag?.href || '';
      const sets = (p.linescores || []).map(l => `${Math.round(Number(l.value) || 0)}${l.tiebreak !== undefined && l.tiebreak !== null ? SUP(l.tiebreak) : ''}`);
      return {
        id: String(p.id || ''), abbr: name.split(/\s+/).map(w => w[0]).join('').slice(0, 3),
        name, logo: flag, national: Boolean(flag), record: '',
        score: sets.join('  '), winner: p.winner === true,
        standing: p.curatedRank?.current ? { pos: p.curatedRank.current, of: 0, group: '' } : null,
      };
    });
    const where = String(c.venue?.fullName || ev.venue?.fullName || '');
    const draw = gr.grouping?.displayName || c.type?.text || '';
    return {
      id: `espn-tennis-${c.id}`, state: st.state || 'pre',
      source: { name: 'ESPN', url: (ev.links || []).find(l => (l.rel || []).includes('summary'))?.href || `${ESPN_URL}/tennis/${league}/scoreboard` },
      start: c.date || c.startDate || ev.date || '',
      venue: where ? { name: [where, c.venue?.court].filter(Boolean).join(' · '), city: where.split(',')[0].trim(), country: where.includes(',') ? where.split(',').pop().trim() : '' } : null,
      detail: st.shortDetail || st.detail || '',
      series: [ev.name, draw, c.round?.displayName].filter(Boolean).join(' · '),
      format: ev.shortName || ev.name || '', seriesLabel: 'Tournament', international: false, scoreIsText: true, teams: players,
      scorecard: null, details: null, standingsRef: null, watch: watchOf(c),
    };
  }))).filter(g => g.teams.some(t => t.name !== 'TBD'));   // skip draws with no players yet
}

// World rankings shaped like a league table (top 100).
function translateRankings(json, league) {
  const r = (json.rankings || [])[0] || {};
  const rows = (r.ranks || []).slice(0, 100).map(x => {
    const a = x.athlete || {};
    const move = Number(x.previous) && Number(x.current) ? Number(x.previous) - Number(x.current) : 0;
    return {
      pos: Number(x.current) || 0,
      team: { id: String(a.id || ''), name: a.displayName || '', abbr: a.citizenshipCountry || '', logo: a.flag || a.flag?.href || '', national: true },
      note: null,
      cells: { PTS: x.points !== undefined ? Math.round(Number(x.points)).toLocaleString('en-US') : '', MOVE: move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : '–' },
    };
  }).filter(x => x.team.name);
  return {
    key: league, name: `${r.name || league.toUpperCase()} rankings`, season: r.date ? String(r.date).slice(0, 10) : '',
    tableYear: 0, currentYear: 0, seasonEnd: '', next: null,
    columns: ['PTS', 'MOVE'], notes: [], groups: rows.length ? [{ name: '', short: '', rows }] : [],
  };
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
  const teamName = c => c.team?.displayName || c.team?.shortDisplayName || '';
  const same = (a = {}, b = {}) => (a.id && b.id && String(a.id) === String(b.id))
    || (a.abbreviation && a.abbreviation === b.abbreviation) || (a.displayName && a.displayName === b.displayName);

  // Players per team; matched by id, abbreviation or name (whichever ESPN gives).
  const rosterFor = c => (json.rosters || []).find(r => same(r.team, c.team))?.roster
    || (json.rosters || []).find(r => r.homeAway && r.homeAway === c.homeAway)?.roster || [];
  // A player's figures for one innings of the match ("period" = match innings 1, 2, 3, 4).
  const entryFor = (pl, period, kind) => ((pl.linescores || []).find(l => Number(l.period) === period)?.linescores || []).find(e => e[kind]);

  // Which match innings each team batted in, from the players' own batting entries.
  const battedIn = c => {
    const set = new Set();
    for (const pl of rosterFor(c)) for (const l of pl.linescores || []) {
      const e = (l.linescores || []).find(x => x.batting);
      if (!e) continue;
      const st = statMap(e);
      if (Number(st.batted) || Number(st.ballsFaced) || e.batting.outDetails || /not out/i.test(st.dismissalCard || '')) set.add(Number(l.period));
    }
    return [...set].sort((a, b) => a - b);
  };
  // The team's innings totals, in order (whatever numbering ESPN uses for them).
  const totalsFor = c => (c.linescores || [])
    .filter(ls => ls.isBatting === true || Number(ls.runs) > 0 || Number(ls.wickets) > 0 || Number(ls.overs) > 0)
    .sort((a, b) => Number(a.period) - Number(b.period));

  const innings = [];
  competitors.forEach((c, ci) => {
    const other = competitors.find(x => x !== c) || {};
    const periods = battedIn(c);
    const totals = totalsFor(c);
    // Team innings k ↔ k-th batting period and k-th total. If players' data is missing,
    // fall back to the totals alone (with their own period numbers).
    const n = Math.max(periods.length, totals.length);
    for (let k = 0; k < n; k++) {
      const period = periods[k] ?? Number(totals[k]?.period) ?? k + 1;
      const ls = totals[k] || {};
      const tot = statMap(ls);

      const batting = rosterFor(c).flatMap(pl => {
        const e = entryFor(pl, period, 'batting');
        if (!e) return [];
        const st = statMap(e);
        const card = String(st.dismissalCard || '');
        const out = e.batting.outDetails?.shortText || '';
        if (!Number(st.batted) && !Number(st.ballsFaced) && !out && !/not out/i.test(card)) return [];   // did not bat
        return [{
          order: Number(st.battingPosition || e.batting.order || e.order || 99),
          name: pl.athlete?.displayName || pl.athlete?.name || '',
          captain: Boolean(pl.captain),
          dismissal: out || (/not out/i.test(card) || !Number(st.outs) ? 'not out' : ''),
          notOut: !out && (/not out/i.test(card) || !Number(st.outs)),
          current: Boolean(e.batting.active),
          r: num(st.runs), b: num(st.ballsFaced), fours: num(st.fours), sixes: num(st.sixes), sr: num(st.strikeRate),
        }];
      }).sort((a, b) => a.order - b.order);

      const bowling = rosterFor(other).flatMap(pl => {
        const e = entryFor(pl, period, 'bowling');
        if (!e) return [];
        const st = statMap(e);
        if (!Number(st.overs || 0) && !Number(st.balls || 0)) return [];   // fielded only
        return [{
          order: Number(st.bowlingPosition || e.bowling.order || e.order || 99),
          name: pl.athlete?.displayName || pl.athlete?.name || '',
          current: Boolean(e.bowling.active),
          o: num(st.overs), m: num(st.maidens), r: num(st.conceded), w: num(st.wickets), econ: num(st.economyRate),
          wd: num(st.wides), nb: num(st.noballs),
        }];
      }).sort((a, b) => a.order - b.order);

      // Total: from ESPN's innings line if present, else added up from the batters.
      const extras = ['byes', 'legbyes', 'wides', 'noballs', 'penalties']
        .map((x, i) => [['b', 'lb', 'w', 'nb', 'p'][i], Number(tot[x] || 0)]).filter(([, v]) => v);
      const runs = ls.runs !== undefined ? num(ls.runs) : batting.length ? String(batting.reduce((t, p) => t + (Number(p.r) || 0), 0) + (Number(tot.extras) || 0)) : '';
      const wickets = ls.wickets !== undefined ? num(ls.wickets) : batting.length ? String(batting.filter(p => !p.notOut).length) : '';
      if (!batting.length && runs === '' && !ls.score) continue;

      innings.push({
        key: `${ci}-${period}`, period, n: k + 1,
        team: teamName(c),
        score: ls.score || (runs !== '' ? `${runs}${wickets !== '' && wickets !== '10' ? `/${wickets}` : ''}` : ''),
        runs, wickets, overs: num(ls.overs),
        description: ls.description || '',
        current: Boolean(Number(ls.isCurrent)) || (status.state === 'in' && batting.some(p => p.current)),
        target: Number(ls.target) || 0,
        extras: { total: num(tot.extras), detail: extras.map(([x, v]) => `${x} ${v}`).join(', ') },
        batting, bowling,
        fow: (ls.fow || []).map(f => ({
          n: num(f.wicketNumber), runs: num(f.runs ?? f.fowRuns), over: num(f.wicketOver ?? f.fowOver),
          name: f.athlete?.displayName || f.athlete?.name || '',
        })),
      });
    }
  });
  innings.sort((a, b) => a.period - b.period || a.key.localeCompare(b.key));
  if (status.state === 'in' && !innings.some(i => i.current) && innings.length) innings[innings.length - 1].current = true;
  return {
    teams: competitors.map(c => ({ name: teamName(c), score: c.score || '' })),
    status: status.detail || json.status?.summary || '',
    state: status.state || '',
    innings,
  };
}

// ── Match details for the other sports (ESPN game summary) ─────────
// Same shape for every sport: score by period, key moments, top performers,
// team stats side by side, player box scores, line-ups and game info.
const PERIOD_LABELS = {
  basketball: n => (n <= 4 ? `Q${n}` : n === 5 ? 'OT' : `${n - 4}OT`),
  football: n => (n <= 4 ? `Q${n}` : 'OT'),
  hockey: n => (['1st', '2nd', '3rd'][n - 1] || (n === 4 ? 'OT' : 'SO')),
  baseball: n => String(n),
  soccer: n => (n === 1 ? '1st half' : n === 2 ? '2nd half' : n === 3 ? 'ET 1' : n === 4 ? 'ET 2' : 'Pens'),
};
// Team stats worth showing first, per sport (by ESPN label); others follow up to 14.
const STAT_PICKS = {
  basketball: ['FG', 'Field Goal %', '3PT', 'Three Point %', 'FT', 'Rebounds', 'Assists', 'Steals', 'Blocks', 'Total Turnovers', 'Points in Paint', 'Fast Break Points', 'Largest Lead'],
  soccer: ['Possession', 'SHOTS', 'ON GOAL', 'Corner Kicks', 'Fouls', 'Yellow Cards', 'Red Cards', 'Offsides', 'Saves', 'Passes', 'Pass Completion %', 'Tackles'],
};
const SOCCER_EVENT_TYPES = /goal|card|penalty|substitution|own-goal/i;

function translateGame(json, sportKey) {
  const sp = SPORTS[sportKey];
  const comp = json.header?.competitions?.[0] || {};
  const status = comp.status?.type || {};
  const homeRank = c => (c.homeAway === 'home' ? 0 : 1);
  const competitors = [...(comp.competitors || [])]
    .sort((a, b) => sp.homeFirst ? homeRank(a) - homeRank(b) : homeRank(b) - homeRank(a));
  const sideOf = t => competitors.findIndex(c => (t?.id && String(c.team?.id) === String(t.id)) || (t?.displayName && c.team?.displayName === t.displayName));
  const teams = competitors.map(c => ({
    id: String(c.team?.id || ''), name: c.team?.displayName || c.team?.shortDisplayName || '',
    abbr: c.team?.abbreviation || '', logo: c.team?.logos?.[0]?.href || c.team?.logo || '', score: c.score ?? '',
    homeAway: c.homeAway || '',
  }));

  // Score by period (+ hits/errors in baseball).
  const n = Math.max(0, ...competitors.map(c => (c.linescores || []).length));
  const label = PERIOD_LABELS[sportKey] || (k => String(k));
  const lineScore = n ? {
    periods: Array.from({ length: Math.max(n, sportKey === 'baseball' ? 9 : 0) }, (_, i) => label(i + 1)),
    extra: sportKey === 'baseball' ? ['R', 'H', 'E'] : ['T'],
    rows: competitors.map(c => {
      const vals = Array.from({ length: Math.max(n, sportKey === 'baseball' ? 9 : 0) }, (_, i) => {
        const ls = (c.linescores || [])[i];
        return ls ? String(ls.displayValue ?? ls.value ?? '') : '';
      });
      const extra = sportKey === 'baseball' ? [c.score ?? '', c.hits ?? '', c.errors ?? ''].map(String) : [String(c.score ?? '')];
      return { vals, extra };
    }),
  } : null;

  // Key moments: soccer's goals/cards/subs, otherwise scoring plays.
  let moments = [];
  if (Array.isArray(json.keyEvents) && json.keyEvents.length) {
    moments = json.keyEvents.filter(e => SOCCER_EVENT_TYPES.test(e.type?.type || e.type?.text || '')).map(e => ({
      clock: e.clock?.displayValue || '', side: sideOf(e.team),
      kind: /own/i.test(e.type?.type || '') ? 'own goal' : /goal|penalty---scored/i.test(e.type?.type || '') || e.scoringPlay ? 'goal'
        : /red/i.test(e.type?.type || '') ? 'red' : /yellow/i.test(e.type?.type || '') ? 'yellow' : /sub/i.test(e.type?.type || '') ? 'sub' : 'other',
      who: (e.participants || []).map(x => x.athlete?.displayName).filter(Boolean),
      fallback: e.shortText || e.text || '',
    })).map(m => {
      const [a, b] = m.who;
      const text = !a ? m.fallback
        : m.kind === 'sub' ? (b ? `${a} on, ${b} off` : `${a} on`)
        : (m.kind === 'goal' || m.kind === 'own goal') ? `${a}${m.kind === 'own goal' ? ' (own goal)' : ''}${b ? ` (assist: ${b})` : ''}`
        : a;
      return { clock: m.clock, side: m.side, kind: m.kind, text };
    });
  } else if (Array.isArray(json.scoringPlays)) {
    moments = json.scoringPlays.map(e => ({
      clock: [e.period?.number ? label(e.period.number) : '', e.clock?.displayValue || ''].filter(Boolean).join(' '),
      side: sideOf(e.team), kind: 'score', text: e.text || e.type?.text || '',
      score: e.awayScore !== undefined ? (sp.homeFirst ? `${e.homeScore}-${e.awayScore}` : `${e.awayScore}-${e.homeScore}`) : '',
    }));
  }

  // Top performers per team.
  const leaders = (json.leaders || []).map(t => ({
    side: sideOf(t.team),
    cats: (t.leaders || []).slice(0, 4).map(c => ({
      cat: c.displayName || c.name || '',
      name: c.leaders?.[0]?.athlete?.displayName || '', value: c.leaders?.[0]?.displayValue || '',
    })).filter(c => c.name),
  })).filter(t => t.cats.length && t.side >= 0).sort((a, b) => a.side - b.side);

  // Team stats side by side, in card order.
  const statTeams = (json.boxscore?.teams || []).map(t => ({ side: sideOf(t.team), stats: t.statistics || [] })).filter(t => t.side >= 0);
  const pick = STAT_PICKS[sportKey] || [];
  const labels = [...new Set(statTeams.flatMap(t => t.stats.map(x => x.label || x.displayName || x.name)))];
  const ordered = [...pick.filter(l => labels.includes(l)), ...labels.filter(l => !pick.includes(l))].slice(0, 14);
  const teamStats = statTeams.length === 2 ? ordered.map(l => {
    const v = side => { const st = statTeams.find(t => t.side === side)?.stats.find(x => (x.label || x.displayName || x.name) === l); return st ? String(st.displayValue ?? st.value ?? '') : ''; };
    return { label: l, vals: [v(0), v(1)] };
  }).filter(r => r.vals.some(Boolean)) : [];

  // Player box scores (every sport except soccer, which gets line-ups).
  const box = (json.boxscore?.players || []).map(t => ({
    side: sideOf(t.team), team: t.team?.displayName || '',
    groups: (t.statistics || []).slice(0, sportKey === 'football' ? 4 : 2).map(g => {
      const cols = (g.labels || g.names || []).slice(0, sportKey === 'basketball' ? 8 : 6);
      return {
        name: g.text || g.name || '', cols,
        rows: (g.athletes || []).filter(a => (a.stats || []).length).slice(0, 15).map(a => ({
          name: a.athlete?.displayName || a.athlete?.shortName || '', starter: Boolean(a.starter),
          pos: a.athlete?.position?.abbreviation || '', stats: (a.stats || []).slice(0, cols.length).map(String),
        })),
      };
    }).filter(g => g.rows.length),
  })).filter(t => t.groups.length && t.side >= 0).sort((a, b) => a.side - b.side);

  // Soccer line-ups.
  const lineups = (json.rosters || []).map(r => ({
    side: sideOf(r.team), formation: r.formation || '',
    starters: (r.roster || []).filter(p => p.starter).map(p => ({ no: p.jersey || '', name: p.athlete?.displayName || '', pos: p.position?.abbreviation || '', off: Boolean(p.subbedOut) })),
    subs: (r.roster || []).filter(p => !p.starter && p.subbedIn).map(p => ({ no: p.jersey || '', name: p.athlete?.displayName || '', pos: p.position?.abbreviation || '' })),
  })).filter(r => r.side >= 0 && r.starters.length).sort((a, b) => a.side - b.side);

  const gi = json.gameInfo || {};
  const info = {
    venue: [gi.venue?.fullName, [gi.venue?.address?.city, gi.venue?.address?.state || gi.venue?.address?.country].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
    attendance: gi.attendance ? Number(gi.attendance).toLocaleString('en-US') : '',
    officials: (gi.officials || []).map(o => o.displayName || o.fullName).filter(Boolean).slice(0, 4).join(', '),
  };

  return {
    sport: sportKey, teams, status: status.detail || status.shortDetail || '', state: status.state || '',
    lineScore, moments, leaders, teamStats, box: sportKey === 'soccer' ? [] : box, lineups: sportKey === 'soccer' ? lineups : [], info,
  };
}

const gameCache = {};
async function getGameDetails(sportKey, league, event) {
  const sp = SPORTS[sportKey];
  if (!sp || sportKey === 'cricket' || !/^[\w.-]+$/.test(league) || !/^\d+$/.test(event)) throw new Error('No details for this game');
  const key = `${sportKey}/${league}/${event}`;
  const hit = gameCache[key];
  if (hit && Date.now() - hit.at < 15 * 1000) return hit.game;
  try {
    const game = translateGame(await getJson(`${ESPN_URL}/${sp.path}/${league}/summary?event=${event}`, 8000), sportKey);
    gameCache[key] = { at: Date.now(), game };
    return game;
  } catch (err) {
    if (hit) return { ...hit.game, stale: true };
    throw err;
  }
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
  // Season label and phase, worked out at request time (see seasonPhase).
  const firstTable = tables[0]?.standings || {};
  const tableYear = Number(firstTable.season) || Number(String(firstTable.seasonDisplayName || '').slice(0, 4)) || 0;
  const seasonName = firstTable.seasonDisplayName || json.season?.displayName || json.seasons?.[0]?.displayName
    || (json.season?.year ? String(json.season.year) : '');
  const start = Date.parse(json.season?.startDate || '');
  const next = start > Date.now() ? { start: json.season.startDate, end: json.season.endDate || '', year: json.season.year || '' } : null;
  return {
    key: league, name: json.abbreviation && json.abbreviation.length > 3 ? json.name || json.abbreviation : json.name || league,
    season: seasonName, tableYear, currentYear: Number(json.season?.year) || 0,
    seasonEnd: json.season?.endDate || '', next,
    columns, notes, groups,
  };
}

// Is the league playing now, or is this table last season's final one?
function seasonPhase(sportKey, league, t) {
  const now = Date.now();
  const meta = leagueMeta[`${sportKey}/${league}`];
  const today = new Date().toISOString().slice(0, 10);
  const nextGames = meta?.day && meta.day > today ? meta.day : '';
  const days = nextGames ? (Date.parse(nextGames) - now) / 864e5 : 0;
  let phase = 'on';
  if (!t.groups.length) phase = t.next ? 'upcoming' : 'none';
  else if (t.fromSeason) phase = 'over';                                  // fell back to a past season
  else if (t.tableYear && t.currentYear && t.tableYear < t.currentYear && t.next) phase = 'over';
  else if (t.seasonEnd && Date.parse(t.seasonEnd) < now) phase = 'over';
  else if (/off ?season/i.test(meta?.type || '') || days > 4) phase = 'over';   // next games are days away
  return { ...t, phase, nextGames: phase === 'on' ? '' : nextGames };
}

async function fetchStandings(sp, league, season) {
  return getJson(`${STANDINGS_URL}/${sp.path}/${league}/standings${season ? `?season=${season}` : ''}`, 6000);
}

async function getLeagueStandings(sportKey, league) {
  const sp = SPORTS[sportKey];
  if (!sp || !/^[\w.-]+$/.test(league)) throw new Error('Unknown league');
  const key = `${sportKey}/${league}`;
  const hit = standingsCache[key];
  if (hit && Date.now() - hit.at < STANDINGS_SECONDS * 1000) return sportKey === 'tennis' ? { ...hit.table, phase: 'on', nextGames: '' } : seasonPhase(sportKey, league, hit.table);
  try {
    if (sportKey === 'tennis') {   // tennis has world rankings, not league tables
      const table = translateRankings(await getJson(`${ESPN_URL}/tennis/${league}/rankings`, 6000), league);
      standingsCache[key] = { at: Date.now(), table };
      return { ...table, phase: 'on', nextGames: '' };
    }
    const json = await fetchStandings(sp, league);
    let table = translateStandings(json, sportKey, league);
    // Between seasons some leagues return an empty table for the new season:
    // fall back to the most recent season that has one.
    if (!table.groups.length) {
      const past = (json.seasons || []).map(x => Number(x.year)).filter(y => y && y < (Number(json.season?.year) || 9999))
        .sort((a, b) => b - a).slice(0, 2);
      for (const y of past) {
        try {
          const old = translateStandings(await fetchStandings(sp, league, y), sportKey, league);
          if (old.groups.length) {
            table = { ...old, next: table.next, currentYear: table.currentYear, fromSeason: y, season: old.season || String(y) };
            break;
          }
        } catch {}
      }
    }
    // ESPN has no table at all (e.g. the IPL between seasons): try CricketData.org.
    if (!table.groups.length && sportKey === 'cricket') {
      const cd = await cricketDataTable(table.name).catch(() => null);
      if (cd) table = { ...cd, key: league, next: table.next, currentYear: table.currentYear };
    }
    // Make sure we know the league's next game day (from its scoreboard).
    if (sportKey !== 'cricket' && sportKey !== 'tennis' && !leagueMeta[key]) {
      await cached(`espn:${sp.path}/${league}`, 15, `${ESPN_URL}/${sp.path}/${league}/scoreboard`, j => translateEspnTeams(j, sportKey, league)).catch(() => {});
    }
    standingsCache[key] = { at: Date.now(), table };
    return seasonPhase(sportKey, league, table);
  } catch (err) {
    if (hit) return seasonPhase(sportKey, league, hit.table);
    throw err;
  }
}

// CricketData gives startDate as "2026-12-01" but endDate often as just "Jan 25":
// add the year (the start's, or the next one if the end month comes earlier).
function cdEndDate(ser) {
  const start = String(ser.startDate || '').slice(0, 10), raw = String(ser.endDate || '');
  if (/^\d{4}-\d\d-\d\d/.test(raw)) return raw.slice(0, 10);
  const y = Number(start.slice(0, 4)); if (!y || !raw) return '';
  const d = new Date(`${raw} ${y} 12:00 UTC`);
  if (isNaN(d)) return '';
  if (d.toISOString().slice(0, 10) < start) d.setUTCFullYear(y + 1);
  return d.toISOString().slice(0, 10);
}

// ── CricketData.org points tables (for cricket leagues ESPN has no table for) ──
// Two calls per league at most twice a day: find the latest season, then its table.
const CD_TABLE_SECONDS = 12 * 60 * 60;
const cdTableCache = {};
async function cricketDataTable(leagueName) {
  if (!CRICKETDATA_KEY || !leagueName) return null;
  const k = leagueName.toLowerCase();
  const hit = cdTableCache[k];
  if (hit && Date.now() - hit.at < CD_TABLE_SECONDS * 1000) return hit.table;
  const q = `${CRICKETDATA_URL}/series?apikey=${encodeURIComponent(CRICKETDATA_KEY)}&offset=0&search=${encodeURIComponent(leagueName)}`;
  const list = await getJson(q, 8000);
  if (list.status && list.status !== 'success') throw new Error(list.reason || 'refused');
  const today = new Date().toISOString().slice(0, 10);
  const words = k.split(/\s+/).filter(w => w.length > 2);
  const seasons = (list.data || [])
    .filter(x => words.every(w => (x.name || '').toLowerCase().includes(w)) && !/women/i.test(x.name || '') === !/women/i.test(leagueName))
    .filter(x => !x.startDate || x.startDate.slice(0, 10) <= today)
    .sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
  let table = null;
  for (const ser of seasons.slice(0, 2)) {   // newest started season first, else the one before
    const pts = await getJson(`${CRICKETDATA_URL}/series_points?apikey=${encodeURIComponent(CRICKETDATA_KEY)}&id=${encodeURIComponent(ser.id)}`, 8000);
    const rows = (pts.data || []).map(r => {
      const m = Number(r.matches ?? 0), w = Number(r.wins ?? 0), l = Number(r.loss ?? r.losses ?? 0);
      const t = Number(r.ties ?? 0), nr = Number(r.nr ?? r.no_result ?? 0);
      return {
        team: { id: '', name: r.teamname || r.name || '', abbr: r.shortname || r.short_name || '', logo: /icon512/.test(r.img || '') ? '' : (r.img || ''), national: false },
        note: null, pts: r.points !== undefined ? Number(r.points) : w * 2 + t + nr,
        cells: { M: String(m), W: String(w), L: String(l), T: String(t), 'N/R': String(nr) },
        nrr: r.nrr ?? r.net_run_rate ?? '',
      };
    }).filter(r => r.team.name);
    if (!rows.length) continue;
    const hasNrr = rows.some(r => r.nrr !== '' && r.nrr !== undefined);
    rows.sort((a, b) => b.pts - a.pts || (Number(b.nrr) || 0) - (Number(a.nrr) || 0));
    rows.forEach((r, i) => { r.pos = i + 1; r.cells.Pts = String(r.pts); if (hasNrr) r.cells.NRR = String(r.nrr); delete r.pts; delete r.nrr; });
    const end = cdEndDate(ser);
    table = {
      name: leagueName, season: (ser.name || '').match(/\b(20\d\d(?:[-/]\d\d)?)\b/)?.[1] || '',
      columns: ['M', 'W', 'L', 'T', 'N/R', 'Pts', ...(hasNrr ? ['NRR'] : [])], notes: [],
      groups: [{ name: '', short: '', rows }],
      seasonEnd: end, fromSeason: end && end < today ? 1 : 0,
      via: 'CricketData.org',
    };
    break;
  }
  cdTableCache[k] = { at: Date.now(), table };
  return table;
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
    leagues = [...new Set([...current, ...(sp.pinned || []).filter(p => p.league).map(p => p.league)])];
  }
  const parts = await Promise.allSettled(leagues.map(l => getLeagueStandings(sportKey, l)));
  // Keep tables with teams, plus off-season leagues we can show the next season for.
  const tables = parts.filter(p => p.status === 'fulfilled' && (p.value.groups.length || p.value.next)).map(p => p.value);
  // Leagues pinned by name only (no ESPN table): CricketData.org, if switched on.
  if (sportKey === 'cricket' && CRICKETDATA_KEY) {
    const norm2 = x => x.toLowerCase().replace(/[^a-z]/g, '');
    const have = tables.map(t => norm2(t.name));
    const extra = (sp.pinned || []).filter(p => !p.league && !have.some(h => h.includes(norm2(p.name))));
    const got = await Promise.allSettled(extra.map(p => cricketDataTable(p.name)));
    got.forEach((g, i) => {
      if (g.status === 'fulfilled' && g.value) tables.push(seasonPhase('cricket', `cd-${i}`, { ...g.value, key: `cd-${norm2(extra[i].name)}` }));
    });
  }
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
    if (table && table.phase === 'on') tables[`${r.sport}/${r.league}`] = table;   // never last season's positions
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
      const translate = l => (comp.sport === 'tennis' ? j => translateEspnTennis(j, l) : j => translateEspnTeams(j, comp.sport, l));
      const parts = await Promise.allSettled(comp.leagues.map(l =>
        cached(`espn:${sp.path}/${l}`, this.refreshSeconds, `${ESPN_URL}/${sp.path}/${l}/scoreboard`, translate(l))));
      const ok = parts.filter(p => p.status === 'fulfilled').map(p => p.value);
      if (!ok.length) throw parts[0].reason;
      return { at: Math.min(...ok.map(p => p.at)), stale: ok.some(p => p.stale), games: ok.flatMap(p => p.games) };
    },
  },
  cricketdata: {
    name: 'CricketData.org',
    site: 'https://cricketdata.org',
    // The free plan allows 100 calls a day: live scores at most every 20 minutes
    // (72 a day), leaving room for a few points tables.
    refreshSeconds: 20 * 60,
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
const geoCache = {};      // "City|Country" -> { tz, lat, lon } (places don't move)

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
  geoCache[key] = hit ? { tz: hit.timezone, lat: hit.latitude, lon: hit.longitude } : null;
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
    if (i) {
      g.venue.tz = i.tz;
      // Coordinates of the venue's city, for the globe view.
      if (Number.isFinite(i.lat) && Number.isFinite(i.lon)) { g.venue.lat = i.lat; g.venue.lon = i.lon; }
    }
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

module.exports = { LEAGUES, SPORTS, SOURCES, listSources, listSports, getScores, getScorecard, getStandings, getGameDetails };
