// Full scorecard for one match: /api/match?source=espn&league=8048&event=1234567
const { getScorecard } = require('../lib/scores');

module.exports = async (req, res) => {
  const q = req.query || {};
  res.setHeader('Content-Type', 'application/json');
  try {
    const card = await getScorecard(String(q.source || ''), String(q.league || ''), String(q.event || ''));
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
    res.statusCode = 200;
    return res.end(JSON.stringify(card));
  } catch (err) {
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: `Couldn't load the scorecard: ${err.message}` }));
  }
};
