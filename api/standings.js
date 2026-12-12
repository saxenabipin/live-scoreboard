// League tables for one sport: /api/standings?sport=soccer
const { getStandings } = require('../lib/scores');

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    const data = await getStandings(String((req.query && req.query.sport) || ''));
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
    res.statusCode = 200;
    return res.end(JSON.stringify(data));
  } catch (err) {
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: `Couldn't load standings: ${err.message}` }));
  }
};
