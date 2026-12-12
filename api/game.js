// Match details for soccer, basketball, American football, baseball and ice hockey:
// /api/game?sport=basketball&league=nba&event=401937107
const { getGameDetails } = require('../lib/scores');

module.exports = async (req, res) => {
  const q = req.query || {};
  res.setHeader('Content-Type', 'application/json');
  try {
    const game = await getGameDetails(String(q.sport || ''), String(q.league || ''), String(q.event || ''));
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
    res.statusCode = 200;
    return res.end(JSON.stringify(game));
  } catch (err) {
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: `Couldn't load the match details: ${err.message}` }));
  }
};
