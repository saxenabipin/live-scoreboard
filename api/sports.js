// Lists the sports, their competitions, and which data sources each sport can use.
const { listSports, listSources } = require('../lib/scores');

module.exports = (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, s-maxage=300');
  res.statusCode = 200;
  res.end(JSON.stringify({ sports: listSports(), sources: listSources() }));
};
