// Lists the data sources and whether each one is switched on (has its key).
const { listSources } = require('../lib/scores');

module.exports = (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, s-maxage=300');
  res.statusCode = 200;
  res.end(JSON.stringify({ sources: listSources() }));
};
