/**
 * guide-search.test.js
 * The in-app User Guide's search (Issue #496): which sections match, in
 * what order, typos read as guide words, and the snippet each result shows.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/guide-search.js']);
const GuideSearch = get(context, 'GuideSearch');

// Values from the app's context, as this one's, to compare
const plain = value => JSON.parse(JSON.stringify(value));

const section = (id, title, text) => ({ id, title, level: 2, text });
const GUIDE = {
    chapters: [
        {
            id: 'one', title: 'One', sections: [
                section('one', 'One', 'Choosing a target for the night.'),
                section('one/filters', 'Filters', 'The filter list narrows the targets. A filter can be saved.'),
                section('one/far', 'Far apart', 'The moon rises early. Much later, after many other words that keep the two apart for a long while, the horizon is reached.'),
            ],
        },
        {
            id: 'two', title: 'Two', sections: [
                section('two/near', 'Near together', 'Watch the moon horizon line as it rises.'),
                section('two/horizon', 'Horizon profile', 'Trees and roofs.'),
                section('two/north', 'North', 'Point north and rotate.'),
            ],
        },
    ],
};
const ids = query => GuideSearch.search(GUIDE, query).map(h => h.section.id);
const same = (actual, expected, message) => assert.deepStrictEqual(plain(actual), expected, message);

test('A query\'s words and "quoted phrases" are its terms, in lower case, once each', () => {
    same(GuideSearch.parse('Moon  "Horizon   Profile" moon'),
        [{ text: 'moon', quoted: false }, { text: 'horizon profile', quoted: true }]);
    same(GuideSearch.parse('"unclosed quote').map(t => t.text), ['unclosed quote']);
    same(GuideSearch.parse('  '), []);
});

test('A word matches at the start of a word, not inside one', () => {
    assert.strictEqual(GuideSearch.wordAt('north and south', 'rth'), -1);
    assert.strictEqual(GuideSearch.wordAt('the filters', 'filter'), 4);
    assert.strictEqual(GuideSearch.wordAt('a#tags', '#tags'), 1, 'a term that starts with a mark may follow a letter');
    same(ids('rth'), []);
});

test('Every term must be in a section, and heading matches come first', () => {
    same(ids('horizon'), ['two/horizon', 'one/far', 'two/near']);
    same(ids('moon north'), []);
});

test('Sections where the words sit close rank above those where they are far apart', () => {
    same(ids('moon horizon'), ['two/near', 'one/far']);
});

test('More matches rank higher, and ties keep the guide\'s order', () => {
    same(ids('filter'), ['one/filters']);
    // "the": 3 times in one/far, 2 in one/filters, once in one and two/near
    same(ids('the'), ['one/far', 'one/filters', 'one', 'two/near']);
});

test('A quoted phrase matches whole', () => {
    same(ids('"horizon line"'), ['two/near']);
    same(ids('"line horizon"'), []);
});

test('A word the guide doesn\'t hold is read as the nearest guide word, and the query says so', () => {
    same(GuideSearch.terms(GUIDE, 'horizn'), ['horizon']);
    same(ids('horizn'), plain(ids('horizon')));
    assert.strictEqual(GuideSearch.correctedQuery(GUIDE, 'moon horizn'), 'moon horizon');
    assert.strictEqual(GuideSearch.correctedQuery(GUIDE, 'moon horizon'), null, 'nothing to correct');
    same(GuideSearch.terms(GUIDE, 'mo'), ['mo'], 'short words stay');
    same(GuideSearch.terms(GUIDE, '"horizn"'), ['horizn'], 'quoted phrases stay');
    same(GuideSearch.terms(GUIDE, 'zzzzz'), ['zzzzz'], 'nothing near enough');
});

test('Edit distance counts edits, and stops past the most allowed', () => {
    assert.strictEqual(GuideSearch.editDistance('horizn', 'horizon', 2), 1);
    assert.strictEqual(GuideSearch.editDistance('kitten', 'sitting', 3), 3);
    assert.strictEqual(GuideSearch.editDistance('abc', 'xyzxyz', 1), 2);
});

test('A result\'s snippet holds the match apart, where the words sit closest', () => {
    const [near] = GuideSearch.search(GUIDE, 'moon horizon');
    same({ before: near.before, match: near.match, after: near.after },
        { before: 'Watch the ', match: 'moon horizon', after: ' line as it rises.' });
    const [plain] = GuideSearch.search(GUIDE, 'filters');
    assert.strictEqual(plain.match, '', 'a heading match with no match in the text');
    assert.match(plain.after, /^The filter list/);
});

test('The terms to mark are longest first, and findSection finds a section\'s chapter', () => {
    same(GuideSearch.markTerms(GUIDE, 'moon "horizon line"'), ['horizon line', 'moon']);
    assert.strictEqual(GuideSearch.findSection(GUIDE, 'two/north').chapter.id, 'two');
    assert.strictEqual(GuideSearch.findSection(GUIDE, 'nowhere'), null);
});
