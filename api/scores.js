// Vercel version of the backend: Vercel runs this file whenever someone visits
// /api/scores?league=cricket-intl&sources=espn,cricketdata
const { LEAGUES, getScores } = require('../lib/scores');

module.exports = async (req, res) => {
  const q = req.query || {};
  const league = q.league || 'cricket-intl';
  const sources = String(q.sources || 'espn').split(',').filter(Boolean);
  res.setHeader('Content-Type', 'application/json');
  if (!LEAGUES[league]) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'Unknown competition' }));
  }
  try {
    const data = await getScores(league, sources);
    // Vercel's edge network keeps this answer for 15 s and shares it with everyone.
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
    res.statusCode = 200;
    return res.end(JSON.stringify(data));
  } catch (err) {
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: `Couldn't reach the score source: ${err.message}` }));
  }
};
