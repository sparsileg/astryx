/**
 * guide-facts.test.js
 * Facts the Guide and the tutorials both state, checked against the app
 * itself (Issue #520): view and dialog names, the Imaging Log's tabs, the
 * To Do List's sorts, the Utilities cards, default settings, and the target
 * database's figures.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const CHAPTERS = path.join(ROOT, 'guide', 'chapters');
const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const tutorialFiles = fs.readdirSync(path.join(SRC, 'js', 'tutorials')).map(f => `js/tutorials/${f}`);
const context = loadApp(['js/config.js', ...tutorialFiles, 'js/tutorial-registry.js']);
const APP_CONFIG = JSON.parse(get(context, 'JSON.stringify(APP_CONFIG)'));
const tutorials = JSON.parse(get(context, 'JSON.stringify(TUTORIAL_REGISTRY.tutorials)'));

const plain = text => text.replace(/<[^>]*>|\*\*/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const chapter = name => plain(fs.readFileSync(path.join(CHAPTERS, `${name}.md`), 'utf8'));
const tutorial = id => plain(tutorials[id].steps.map(s => `${s.title} ${s.body}`).join(' '));
const everywhere = [
    ...fs.readdirSync(CHAPTERS).filter(f => f.endsWith('.md')).map(f => [f, chapter(f.slice(0, -3))]),
    ...Object.keys(tutorials).map(id => [`${id} tutorial`, tutorial(id)])
];
const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const missingFrom = (names, text) => names.filter(name => !text.includes(name));

test('The Imaging Log\'s tabs are all named in its tutorial and chapter, and counted right (Issue #520)', () => {
    const template = html.slice(html.indexOf('data-tab="projects"') - 200);
    const tabs = [...template.matchAll(/data-tab="\w+">([^<]+)<\/button>/g)].map(m => m[1]);
    assert.ok(tabs.includes('Activity'), tabs.join());
    assert.deepStrictEqual(missingFrom(tabs, tutorial('imaging-projects')), []);
    assert.deepStrictEqual(missingFrom(tabs, chapter('imaging-log')), []);
    assert.ok(tutorial('imaging-projects').includes(`divided into ${NUMBER_WORDS[tabs.length]} tabs`));
});

test('The To Do List\'s sorts are all named in its tutorial and chapter, and counted right (Issue #520)', () => {
    const menu = html.slice(html.indexOf('id="todo-sort-menu"'), html.indexOf('id="toggle-rise-chart"'));
    const sorts = [...menu.matchAll(/data-value="\w+">([^<]+)</g)].map(m => m[1]);
    assert.ok(sorts.includes('Rise Time') && sorts.includes('Planets\' Year'), sorts.join());
    assert.deepStrictEqual(missingFrom(sorts, tutorial('todo')), []);
    assert.deepStrictEqual(missingFrom(sorts, chapter('todo-list')), []);
    assert.ok(tutorial('todo').includes(`There are ${NUMBER_WORDS[sorts.length]} views`));
});

test('Every Utilities card has a tutorial step and is in the chapter (Issue #520)', () => {
    const cards = [...html.matchAll(/<div class="card" id="(utilities-[\w-]+)">/g)].map(m => m[1]);
    assert.ok(cards.length >= 5, cards.join());
    const targets = tutorials.utilities.steps.map(s => s.target);
    assert.deepStrictEqual(cards.filter(id => !targets.includes(`#${id}`)), []);
    assert.deepStrictEqual(missingFrom(['Sky Conditions', 'Guide Settings', 'Close Planetary Passes', 'Visibility Limit', 'Dust Mote Estimator'], chapter('utilities')), []);
});

test('The app\'s own names are used, not old ones (Issue #520)', () => {
    const old = ['Manage Observer Locations', 'To-Do List', 'Focal Multiplier', 'Moon–Target Separation', '⚙ → Manage'];
    const found = everywhere.flatMap(([where, text]) => old.filter(name => text.includes(name)).map(name => `${where}: ${name}`));
    assert.deepStrictEqual(found, []);
    for (const name of ['Target-Moon Separation', 'Reducer/Barlow Multiplier']) assert.ok(html.includes(name), `the app says ${name}`);
});

test('How old an orbit gets before it is fetched again is the configured time (Issue #520)', () => {
    const days = APP_CONFIG.MINOR_PLANET_ORBIT_CACHE_MS / (24 * 60 * 60 * 1000);
    assert.strictEqual(days, 7, 'the Guide says a week');
    assert.ok(chapter('target-selection').includes('fetched again once a week'));
    assert.ok(chapter('utilities').includes('or has had for a week'));
    assert.ok(chapter('todo-list').includes('is a week old'));
});

test('The Guide\'s target database figures are the database\'s (Issue #520)', () => {
    const file = fs.readdirSync(path.join(SRC, 'data')).find(f => /^astryx-targets-\d+\.csv$/.test(f));
    const [header, ...rows] = fs.readFileSync(path.join(SRC, 'data', file), 'utf8').trim().split(/\r?\n/)
        .map(line => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map(m => m[1]));
    const count = (column, matches) => {
        const index = header.indexOf(column);
        assert.ok(index >= 0, column);
        return rows.filter(row => matches(row[index])).length;
    };
    const say = n => n.toLocaleString('en-US');
    const hundreds = n => `bout ${say(Math.round(n / 100) * 100)}`;
    const noMagnitude = count('Mag', v => v === '');
    const galaxies = count('Type', v => v === 'GALXY');
    const angles = count('Pos_angle', v => v !== '');
    const appendix = chapter('appendix-target-database');
    assert.ok(appendix.includes(`${say(noMagnitude)} targets have no magnitude`), `no magnitude: ${say(noMagnitude)}`);
    assert.ok(appendix.includes(`${say(angles)} targets`), `position angles: ${say(angles)}`);
    assert.ok(appendix.includes(`| Galaxy | ${say(galaxies)} |`), `galaxies: ${say(galaxies)}`);
    const finding = chapter('target-selection');
    assert.ok(finding.includes(`A${hundreds(noMagnitude)} targets have no magnitude`), hundreds(noMagnitude));
    assert.ok(finding.includes(`a${hundreds(galaxies)} of its`), hundreds(galaxies));
});

test('Every server the app asks is in the Guide\'s What Astryx Sends and Receives', () => {
    const services = {
        'app.astryx.tools': 'astryx.tools',
        'api.open-meteo.com': 'Open-Meteo',
        'skies.esac.esa.int': 'ESA',
        'stpubdata.s3.us-east-1.amazonaws.com': 'MAST',
        'casda.csiro.au': 'CSIRO',
        'alasky.cds.unistra.fr': 'CDS',
        'hips.china-vo.org': 'China-VO',
        'data.minorplanetcenter.net': 'Minor Planet Center',
        'ssd-api.jpl.nasa.gov': 'JPL',
        'ssd.jpl.nasa.gov': 'JPL',
        'api.github.com': 'GitHub',
    };
    // The page may ask only what its Content-Security-Policy lists; the
    // desktop app's Rust commands name theirs in constants
    const csp = html.match(/connect-src ([^;]+);/)[1];
    const commands = path.join(SRC, '../src-tauri/src/commands');
    const rust = fs.readdirSync(commands).filter(f => f.endsWith('.rs'))
        .flatMap(f => [...fs.readFileSync(path.join(commands, f), 'utf8').matchAll(/const (\w+_URL): &str = "([^"]+)"/g)])
        .filter(m => m[1] !== 'DOWNLOADS_URL').map(m => m[2]);
    const hosts = new Set([...csp.match(/https:\/\/\S+/g), ...rust].map(url => new URL(url).hostname));
    assert.deepStrictEqual([...hosts].sort(), Object.keys(services).sort(), 'a server the Guide\'s table must name, or no longer needs to');
    const section = chapter('introduction').split('## What Astryx Sends and Receives')[1].split('\n## ')[0];
    assert.deepStrictEqual(missingFrom(Object.values(services), section), []);
});
