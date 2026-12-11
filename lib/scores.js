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
        start: ev.date || comp.date || '',
        venue: comp.venue ? {
          name: comp.venue.fullName || '',
          city: comp.venue.address?.city || (comp.venue.fullName || '').split(',').pop().trim(),
          country: comp.venue.address?.country || '',
        } : null,
        detail: st.detail || st.shortDetail || '',
        series, format: cls.generalClassCard || '', international, scoreIsText: true, teams,
      };
    });
  });
}

// ── Weather and local time zone for each venue (Open-Meteo: free, no key) ──
const GEO_URL = process.env.GEO_URL || 'https://geocoding-api.open-meteo.com/v1/search';
const WX_URL = process.env.WX_URL || 'https://api.open-meteo.com/v1/forecast';
const WEATHER_MINUTES = 15;
const geoCache = {};      // "City|Country" -> { lat, lon, tz } (places don't move)
const wxCache = {};       // "City|Country" -> { at, weather }

const WMO = [[0,'Clear'],[1,'Mainly clear'],[2,'Partly cloudy'],[3,'Overcast'],[48,'Fog'],[57,'Drizzle'],
  [67,'Rain'],[77,'Snow'],[82,'Rain showers'],[86,'Snow showers'],[99,'Thunderstorm']];
const describe = code => (WMO.find(([max]) => code <= max) || [0, ''])[1];

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return res.json();
}

async function placeFor(city, country) {
  const key = `${city}|${country}`;
  if (key in geoCache) return geoCache[key];
  const q = `${GEO_URL}?name=${encodeURIComponent(city)}&count=10&language=en&format=json`;
  const results = (await getJson(q)).results || [];
  const hit = results.find(r => r.country === country) || results[0];
  geoCache[key] = hit ? { lat: hit.latitude, lon: hit.longitude, tz: hit.timezone } : null;
  return geoCache[key];
}

async function weatherFor(place, key) {
  const hit = wxCache[key];
  if (hit && Date.now() - hit.at < WEATHER_MINUTES * 60 * 1000) return hit.weather;
  const q = `${WX_URL}?latitude=${place.lat}&longitude=${place.lon}` +
    '&current=temperature_2m,weather_code,wind_speed_10m,precipitation&timezone=auto';
  const c = (await getJson(q)).current || {};
  const weather = {
    tempC: Math.round(c.temperature_2m),
    text: describe(c.weather_code),
    windKmh: Math.round(c.wind_speed_10m),
    rainMm: c.precipitation,
  };
  wxCache[key] = { at: Date.now(), weather };
  return weather;
}

// Adds venue time zone and current weather. If the weather service fails,
// matches still show; they just go without weather.
async function addVenueDetails(games) {
  const keys = [...new Set(games.filter(g => g.venue?.city).map(g => `${g.venue.city}|${g.venue.country}`))];
  const info = {};
  await Promise.all(keys.map(async key => {
    try {
      const [city, country] = key.split('|');
      const place = await placeFor(city, country);
      if (!place) return;
      info[key] = { tz: place.tz, weather: await weatherFor(place, key) };
    } catch (err) {
      console.error(`weather ${key}: ${err.message}`);
    }
  }));
  for (const g of games) {
    const i = g.venue && info[`${g.venue.city}|${g.venue.country}`];
    if (i) { g.venue.tz = i.tz; g.weather = i.weather; }
  }
  return games;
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
      let games = translateEspnCricket(json);
      if (key === 'cricket-intl') games = games.filter(g => g.international);
      // Only live and upcoming matches are shown, so only those need weather.
      return addVenueDetails(games.filter(g => g.state !== 'post'));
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
