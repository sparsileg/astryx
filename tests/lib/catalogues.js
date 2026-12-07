/**
 * The bundled target database's catalogue table, from its targets-meta.json
 * (Issue #477), for tests that stand in for DataManager.
 */

const fs = require('fs');
const path = require('path');

const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'data', 'targets-meta.json'), 'utf8'));
const catalogues = meta.catalogues;
const byPrefix = new Map(catalogues.flatMap(c => c.prefixes.map(prefix => [prefix, c.name])));

module.exports = {
    catalogues,
    catalogueForPrefix: prefix => byPrefix.get(prefix) ?? '',
};
