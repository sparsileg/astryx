/**
 * guide-json.test.js
 * The in-app User Guide's file (Issue #496): src/help/astryx-guide.json is
 * built from the guide's chapters, so it must be rebuilt when they change;
 * its links, pictures, and the sections F1 opens must all be there.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const ROOT = path.join(__dirname, '..');
const GUIDE_DIR = path.join(ROOT, 'guide');
const IMAGES_DIR = path.join(ROOT, 'src', 'help', 'images');
const guide = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'help', 'astryx-guide.json'), 'utf8'));

const context = loadApp(['js/config.js', 'js/guide-search.js', 'js/guide-manager.js']);
const GuideManager = get(context, 'GuideManager');
const GuideSearch = get(context, 'GuideSearch');

const sectionIds = guide.chapters.flatMap(c => c.sections.map(s => s.id));
const html = guide.chapters.map(c => c.html).join('\n');

test('The guide\'s file is built from the chapters as they are now: run just guide-html', () => {
    // As build-guide.sh works it out
    const chapters = fs.readFileSync(path.join(GUIDE_DIR, 'chapters.txt'), 'utf8').split('\n').filter(Boolean);
    const images = fs.readdirSync(IMAGES_DIR).filter(f => f.endsWith('.png')).sort();
    const hash = crypto.createHash('sha256');
    for (const file of [...chapters, 'chapter-links.lua', 'guide-json.lua']) hash.update(fs.readFileSync(path.join(GUIDE_DIR, file)));
    hash.update(images.map(f => `${f}\n`).join(''));
    assert.strictEqual(guide.source, hash.digest('hex'));
    assert.strictEqual(guide.chapters.length, chapters.length);
});

test('Every section has its own id, and every link in the guide goes somewhere', () => {
    assert.strictEqual(new Set(sectionIds).size, sectionIds.length);
    const anchors = new Set(sectionIds.concat([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1])));
    const links = [...html.matchAll(/ href="([^"]+)"/g)].map(m => m[1]);
    assert.ok(links.length > 100, `${links.length} links`);
    assert.deepStrictEqual(links.filter(l => l.startsWith('#') && !anchors.has(l.slice(1))), [], 'links to nothing');
    assert.deepStrictEqual(links.filter(l => !l.startsWith('#') && !/^https:\/\//.test(l)), [], 'links neither in the guide nor https');
});

test('Every picture is in src/help/images, and every one there is used', () => {
    const used = [...html.matchAll(/<img [^>]*src="help\/images\/([^"]+)"/g)].map(m => m[1]);
    const there = fs.readdirSync(IMAGES_DIR).filter(f => f.endsWith('.png'));
    assert.deepStrictEqual(used.filter(f => !there.includes(f)), [], 'pictures missing');
    assert.deepStrictEqual(there.filter(f => !used.includes(f)), [], 'pictures nothing shows');
    assert.ok([...html.matchAll(/<img [^>]*>/g)].every(m => / alt="[^"]+"/.test(m[0]) && / width="\d+"/.test(m[0])), 'each has alt text and a size');
});

test('Every section F1 opens is in the guide', () => {
    const wanted = [
        ...Object.values(GuideManager.VIEW_SECTIONS),
        ...Object.values(GuideManager.DIALOG_SECTIONS),
        GuideManager.INTERNET_USE,
        GuideManager.INTRODUCTION,
        GuideManager.HELP_ON_HELP,
    ];
    assert.deepStrictEqual(wanted.filter(id => !GuideSearch.findSection(guide, id)), []);
});

test('Help is the dialog\'s when one is open, else the view\'s, else the Introduction', () => {
    assert.strictEqual(GuideManager.helpSection('todo', null), 'todo-list');
    assert.strictEqual(GuideManager.helpSection('todo', 'settings-template'), 'getting-started/settings');
    assert.strictEqual(GuideManager.helpSection('todo', 'some-new-template'), 'todo-list');
    assert.strictEqual(GuideManager.helpSection('guide', null), GuideManager.HELP_ON_HELP);
    assert.strictEqual(GuideManager.helpSection('nowhere', null), GuideManager.INTRODUCTION);
});

test('Every view has help, and every dialog with help is one index.html has', () => {
    const index = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
    assert.deepStrictEqual(Object.keys(GuideManager.DIALOG_SECTIONS).filter(t => !index.includes(`<template id="${t}"`)), []);
    const app = fs.readFileSync(path.join(ROOT, 'src', 'js', 'app.js'), 'utf8');
    const views = [...app.matchAll(/case '([\w-]+)':/g)].map(m => m[1]).filter(v => v !== 'guide');
    assert.ok(views.length >= 10, `${views.length} views`);
    assert.deepStrictEqual(views.filter(v => !(v in GuideManager.VIEW_SECTIONS)), [], 'views F1 knows nothing of');
    assert.deepStrictEqual(Object.keys(GuideManager.VIEW_SECTIONS).filter(v => !views.includes(v)), [], 'no such view');
});
