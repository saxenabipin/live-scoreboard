// Vercel version of the backend: Vercel runs this file whenever someone
// visits /api/scores. Same logic as server.js, shared through lib/scores.js.
const { LEAGUES, getScores } = require('../lib/scores');

module.exports = async (req, res) => {
  const key = (req.query && req.query.league) || 'cricket-intl';
  res.setHeader('Content-Type', 'application/json');
  if (!LEAGUES[key]) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'Unknown league' }));
  }
  try {
    const data = await getScores(key);
    // Vercel's edge network keeps this answer for 15 s and shares it with
    // everyone, so the sports source is asked at most every 15 s.
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
    res.statusCode = 200;
    return res.end(JSON.stringify(data));
  } catch (err) {
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: `Couldn't reach the score source: ${err.message}` }));
  }
};
