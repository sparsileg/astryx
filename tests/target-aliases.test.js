/**
 * target-aliases.test.js
 * A target known by several names (Issue #424): the To Do-scope search
 * matches as the catalogue search does, and Object Detail's Pin and To Do
 * buttons see a pin or To Do entry made under any of the target's names,
 * as the result badges do. A search lists the matches that pass the
 * filters and counts the rest (Issue #478), one row per object, naming
 * the unticked catalogs and types that leave matches out (Issue #491),
 * and finds a designation held only in other fields, heading the row with
 * it (Issue #490).
 * Result rows show a target's other designations, the searched one
 * highlighted (Issue #488). The imaging status counts a project made under
 * any of the names (Issue #517).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { catalogues } = require('./lib/catalogues');

const context = loadApp([
    'js/config.js',
    'js/utils-html.js',
    'js/data-manager.js',
    'js/todo-manager.js',
    'js/astro-target.js',
    'js/minor-planet-orbits.js',
    'js/target-search.js',
    'js/target-filter.js',
    'js/ui-manager.js',
    'js/imaging-log-manager.js',
    'js/todo-view.js',
]);
const { DataManager, ToDoManager, VisibilityTargets, TargetFilter, UIManager } =
    get(context, '({ DataManager, ToDoManager, VisibilityTargets, TargetFilter, UIManager })');

const M31 = { object: 'M 31', common: 'Andromeda Galaxy', other: 'NGC 224', catalogue: 'Messier', type: 'GALXY', size_max: 178, mag: 3.4 };
const M33 = { object: 'M 33', common: 'Triangulum Galaxy', other: 'NGC 598', catalogue: 'Messier', type: 'GALXY', size_max: 62, mag: 5.7 };
const C9 = { object: 'C 9', common: 'Cave Nebula', other: 'Sh 2-155', catalogue: 'Caldwell', type: 'BRTNB', ra: 22.95, dec: 62.6 };
const C60 = { object: 'C 60', common: 'The Antennae', other: 'NGC 4038, ESO 572-47', catalogue: 'Caldwell', type: 'GALXY' };
const NGC4038 = { object: 'NGC 4038', common: 'Antennae Galaxies', other: 'ESO 572-47, C 60', catalogue: 'NGC', type: 'GALXY' };
DataManager.targetDatabase = [M31, M33, C9, C60, NGC4038];
DataManager.setTargetMeta({ catalogues, renames: {} });

// Every write the buttons make, in place of the database
const writes = [];
DataManager.pinnedTargets = [];
Object.assign(DataManager, {
    pinTarget: async record => { writes.push(['pin', record.name]); DataManager.pinnedTargets.push(record); },
    unpinTarget: async name => { writes.push(['unpin', name]); DataManager.pinnedTargets = DataManager.pinnedTargets.filter(p => p.name !== name); },
});
Object.assign(ToDoManager, {
    addToToDoList: async id => { writes.push(['add', id]); ToDoManager.toDoList.push({ targetId: id }); },
    removeFromToDoList: async id => { writes.push(['remove', id]); ToDoManager.toDoList = ToDoManager.toDoList.filter(e => e.targetId !== id); },
});
Object.assign(UIManager, { showToast: () => {}, markDataChanged: () => {} });
Object.assign(VisibilityTargets, { updatePinnedDisplay: () => {} });
Object.assign(TargetFilter, { refreshResultBadges: () => {} });

// Filters that let every target through: every catalogue and type, no limits
function openFilters() {
    const filters = TargetFilter.filters;
    filters.catalog.values = new Set(DataManager.targetDatabase.map(t => t.catalogue));
    filters.type.values = new Set(DataManager.targetDatabase.map(t => t.type));
    filters.month.value = null;
    filters.size.value = null;
    filters.magnitude.value = null;
}

test('With To Do scope, a search matches as the catalogue search does, kept to the list (Issue #424)', () => {
    let shown;
    openFilters();
    context.document = { querySelector: () => ({ value: 'todo' }) };
    TargetFilter.displayFilterResults = results => { shown = [...results].map(t => t.object); };
    ToDoManager.toDoList = [{ targetId: 'M 31' }];
    for (const query of ['m31', 'M 31', 'andromeda', 'galaxy']) {
        VisibilityTargets.search(query);
        assert.deepStrictEqual(shown, ['M 31'], query);
    }
});

test('With To Do scope, a target listed under one name is found under its others (Issue #424)', () => {
    let shown;
    openFilters();
    context.document = { querySelector: () => ({ value: 'todo' }) };
    TargetFilter.displayFilterResults = results => { shown = [...results].map(t => t.object).sort(); };
    ToDoManager.toDoList = [{ targetId: 'C 60' }];
    VisibilityTargets.search('C 60');
    assert.deepStrictEqual(shown, ['C 60']);
    VisibilityTargets.search('NGC 4038');
    assert.deepStrictEqual(shown, ['NGC 4038']);
    VisibilityTargets.search('antennae');
    assert.deepStrictEqual(shown, ['C 60', 'NGC 4038']);
});

test('A search lists the matches that pass the filters and counts those the limits leave out (Issue #478)', () => {
    let shown, hidden;
    openFilters();
    context.document = { querySelector: () => ({ value: 'all' }) };
    TargetFilter.displayFilterResults = (results, preserveOrder, hiddenMatches) => {
        shown = [...results].map(t => t.object).sort();
        hidden = hiddenMatches.outsideLimits;
    };
    VisibilityTargets.search('galax');
    assert.deepStrictEqual([shown, hidden], [['M 31', 'M 33', 'NGC 4038'], 0]);

    TargetFilter.filters.catalog.values = new Set(['Messier']);
    VisibilityTargets.search('galax');
    assert.deepStrictEqual([shown, hidden], [['M 31', 'M 33'], 0], 'NGC 4038 is outside the catalogs, not counted');

    TargetFilter.filters.magnitude.value = 5;
    VisibilityTargets.search('galax');
    assert.deepStrictEqual([shown, hidden], [['M 31'], 1], 'M 33 is fainter than the limit');

    TargetFilter.filters.magnitude.value = null;
    TargetFilter.filters.size.value = 100;
    VisibilityTargets.search('galax');
    assert.deepStrictEqual([shown, hidden], [['M 31'], 1], 'M 33 is smaller than the limit');

    TargetFilter.filters.type.values = new Set(['BRTNB']);
    VisibilityTargets.search('galax');
    assert.deepStrictEqual([shown, hidden], [[], 0], 'outside the types, not counted');
    openFilters();
});

test('A search lists one row per object and names the unticked catalogs and types that leave matches out (Issue #491)', () => {
    const cluster = { catalogue: 'Messier', type: 'OPNCL', group: 'NGC 2422', mag: 4.4 };
    const M47 = { ...cluster, object: 'M 47', other: 'NGC 2422, NGC 2478', size_max: 19.8 };
    const NGC2422 = { ...cluster, object: 'NGC 2422', other: 'M 47, NGC 2478', catalogue: 'NGC', size_max: 19.8 };
    const NGC2478 = { ...cluster, object: 'NGC 2478', other: 'NGC 2422, M 47', catalogue: 'NGC', size_max: 30 };
    const SH2240 = { object: 'Sh 2-240', common: 'Spaghetti Nebula', catalogue: 'Sharpless', type: 'SNREM', size_max: 180 };
    const saved = DataManager.targetDatabase;
    DataManager.targetDatabase = [M47, NGC2422, NGC2478, SH2240];
    let shown, hidden;
    openFilters();
    context.document = { querySelector: () => ({ value: 'all' }) };
    TargetFilter.displayFilterResults = (results, preserveOrder, hiddenMatches) => {
        shown = [...results].map(t => t.object);
        hidden = hiddenMatches;
    };
    const search = query => { VisibilityTargets.search(query); return [shown, hidden.outsideLimits, hidden.unticked]; };
    try {
        assert.deepStrictEqual(search('M 47'), [['M 47'], 0, ''], 'the twins as one row, the best-ranked catalog\'s');
        assert.deepStrictEqual(search('ngc2422'), [['NGC 2422'], 0, ''], 'the twin named as typed');
        assert.deepStrictEqual(search('NGC 2478'), [['NGC 2478'], 0, '']);

        TargetFilter.filters.catalog.values = new Set(['NGC', 'Sharpless']);
        assert.deepStrictEqual(search('M 47'), [['NGC 2422'], 0, ''], 'a twin in a ticked catalog stands in');

        TargetFilter.filters.catalog.values = new Set(['IC']);
        assert.deepStrictEqual(search('M 47'), [[], 0, 'M 47 is in Messier and NGC, which aren\'t ticked']);
        assert.deepStrictEqual(search('NGC 2422'), [[], 0, 'NGC 2422 is in Messier and NGC, which aren\'t ticked']);
        assert.deepStrictEqual(search('Sh 2-240'), [[], 0, 'Sh 2-240 is in Sharpless, which isn\'t ticked']);

        openFilters();
        TargetFilter.filters.type.values = new Set(['OPNCL']);
        assert.deepStrictEqual(search('n'), [['M 47'], 0, 'Sh 2-240 is in Supernova remnant, which isn\'t ticked'], 'a type left out');

        openFilters();
        TargetFilter.filters.catalog.values = new Set(['IC']);
        assert.deepStrictEqual(search('n'), [[], 0, '2 more matches in Messier, NGC and Sharpless, which aren\'t ticked'], 'objects counted, not rows');

        openFilters();
        TargetFilter.filters.size.value = 25;
        assert.deepStrictEqual(search('M 47'), [['NGC 2478'], 0, ''], 'one twin within the limits shows the object');
        TargetFilter.filters.size.value = 200;
        assert.deepStrictEqual(search('M 47'), [[], 1, ''], 'the limits leave out one object, not three rows');
    } finally {
        DataManager.targetDatabase = saved;
        openFilters();
    }
});

test('A designation held only in other fields finds its target, and heads the row (Issue #490)', () => {
    const C7 = { object: 'C 7', other: 'NGC 2403, UGC 3918', catalogue: 'Caldwell', type: 'GALXY', group: 'NGC 2403' };
    const NGC2403 = { object: 'NGC 2403', other: 'C 7', catalogue: 'NGC', type: 'GALXY', group: 'NGC 2403' };
    const NGC2404 = { object: 'NGC 2404', other: 'UGC 39180', catalogue: 'NGC', type: 'GALXY' };
    const M1 = { object: 'M 1', other: 'NGC 1952', catalogue: 'Messier', type: 'SNREM', group: 'M 1' };
    const NGC1952 = { object: 'NGC 1952', other: 'M 1', catalogue: 'NGC', type: 'SNREM', group: 'M 1' };
    const nearby = { object: 'NGC 1', other: 'M 1, UGC 57', catalogue: 'NGC', type: 'GALXY' };
    const saved = DataManager.targetDatabase;
    DataManager.targetDatabase = [C7, NGC2403, NGC2404, M1, NGC1952, nearby];
    let shown, hidden;
    openFilters();
    context.document = { querySelector: () => ({ value: 'all' }) };
    TargetFilter.displayFilterResults = (results, preserveOrder, hiddenMatches) => {
        shown = [...results].map(t => [DataManager.otherOnlyName(t, query) ?? t.object, t.object]);
        hidden = hiddenMatches;
    };
    let query;
    const search = q => { query = q; VisibilityTargets.search(q); return shown; };
    try {
        for (const q of ['UGC 3918', 'ugc3918']) {
            assert.deepStrictEqual(search(q), [['UGC 3918', 'C 7']], `${q}: the row headed by the name, for the twin holding it`);
        }
        assert.deepStrictEqual([...DataManager.searchTargets('UGC 3918').map(t => t.object)], ['C 7', 'NGC 2403'], 'with its twins');
        assert.deepStrictEqual(search('UGC 391'), [], 'whole names only');
        assert.deepStrictEqual(search('M 1'), [['M 1', 'M 1']], 'a name with a target of its own: not the targets that mention it');
        assert.deepStrictEqual(search('ugc'), [['C 7', 'C 7'], ['NGC 2404', 'NGC 2404'], ['NGC 1', 'NGC 1']], 'a word lists targets under their own names');

        TargetFilter.filters.catalog.values = new Set(['IC']);
        search('UGC 3918');
        assert.strictEqual(hidden.unticked, 'UGC 3918 is in Caldwell and NGC, which aren\'t ticked');

        TargetFilter._searchQuery = 'UGC 3918';
        assert.strictEqual(TargetFilter.resultNamesHtml(C7, '', 'UGC 3918'), 'C 7, NGC 2403', 'its own name in the brackets, the heading not repeated');
    } finally {
        TargetFilter._searchQuery = '';
        DataManager.targetDatabase = saved;
        openFilters();
    }
});

test('Object Detail\'s Pin and To Do buttons find an entry made under another of the target\'s names (Issue #424)', async () => {
    // A page holding just the header the buttons go in
    const buttons = {};
    const element = () => ({ listeners: [], addEventListener(type, fn) { this.listeners.push(fn); } });
    context.document = {
        getElementById: id => (id === 'modal-header-buttons' ? { appendChild: b => { buttons[b.id] = b; } } : null),
        createElement: element,
    };
    DataManager.pinnedTargets = [{ name: 'Sh 2-155' }];
    ToDoManager.toDoList = [{ targetId: 'Sh 2-155' }];
    writes.length = 0;

    UIManager.addTargetActionButtons(C9);
    const pin = buttons['modal-pin-btn'];
    const todo = buttons['modal-todo-btn'];
    assert.strictEqual(pin.textContent, 'Unpin', 'the badge says pinned, and so does the button');
    assert.strictEqual(todo.textContent, 'Remove from To Do List');

    await pin.listeners[0]();
    await todo.listeners[0]();
    assert.deepStrictEqual(writes, [['unpin', 'Sh 2-155'], ['remove', 'Sh 2-155']], 'the entries under the alias are removed');
    assert.deepStrictEqual([pin.textContent, todo.textContent], ['Pin', 'Add to To Do List']);

    await pin.listeners[0]();
    assert.deepStrictEqual(writes.at(-1), ['pin', 'C 9'], 'pinned again under its own name');
    assert.strictEqual(TargetFilter.pinnedDesignator(C9), 'C 9');
});

test('Min Size and Limiting Mag keep planets and minor planets, whatever their size and magnitude (Issue #464)', () => {
    const saturn = { object: 'Saturn', catalogue: 'Planet', type: 'PLNET', size_max: 0.8, mag: -0.5 };
    const pluto = { object: 'Pluto', catalogue: 'Minor Planet', type: 'MPLAN', size_max: 0.002, mag: 14.4 };
    const small = { object: 'NGC 1', catalogue: 'NGC', type: 'GALXY', size_max: 1.5, mag: 13.6 };
    const faint = { object: 'NGC 2', catalogue: 'NGC', type: 'GALXY', size_max: 5, mag: 14.5 };
    const kept = { object: 'NGC 3', catalogue: 'NGC', type: 'GALXY', size_max: 5, mag: 11 };
    const filters = TargetFilter.filters;
    const saved = { catalog: filters.catalog.values, type: filters.type.values, month: filters.month.value,
        size: filters.size.value, magnitude: filters.magnitude.value };
    filters.catalog.values = new Set(['Planet', 'Minor Planet', 'NGC']);
    filters.type.values = new Set(['PLNET', 'MPLAN', 'GALXY']);
    filters.month.value = null;
    filters.size.value = 4;
    filters.magnitude.value = 12;
    try {
        const names = TargetFilter.applyFilters([saturn, pluto, small, faint, kept]).map(t => t.object);
        assert.deepStrictEqual(names, ['Saturn', 'Pluto', 'NGC 3']);
    } finally {
        filters.catalog.values = saved.catalog;
        filters.type.values = saved.type;
        filters.month.value = saved.month;
        filters.size.value = saved.size;
        filters.magnitude.value = saved.magnitude;
    }
});

test('A result row shows the other designations, highlighting those the search matched (Issue #488)', () => {
    const crab = { object: 'M 1', common: 'Crab Nebula, Taurus A', other: 'NGC 1952, Sh 2-244, SN 1054' };
    const dark = { object: 'B 33', other: 'LBN 953, LDN 1630' };
    const lone = { object: 'NGC 7', common: 'A galaxy' };
    const names = (target, query) => {
        TargetFilter._searchQuery = query;
        return TargetFilter.resultNamesHtml(target, (target.common ?? '').split(',')[0].trim());
    };
    const hit = name => `<span class="target-result-match">${name}</span>`;

    assert.strictEqual(names(crab, ''), 'Crab Nebula (NGC 1952, Sh 2-244, SN 1054)', 'no search, no highlight');
    assert.strictEqual(names(dark, 'lbn'), `${hit('LBN 953')}, LDN 1630`, 'part of a name for a word, no parentheses without a common name');
    assert.strictEqual(names(crab, 'ngc1952'), `Crab Nebula (${hit('NGC 1952')}, Sh 2-244, SN 1054)`, 'a designation, spaced or not');
    assert.strictEqual(names({ object: 'NGC 5457', other: 'M 101' }, 'M 1'), 'M 101', 'a designation matches whole names only');
    assert.strictEqual(names(lone, 'galaxy'), 'A galaxy');
    TargetFilter._searchQuery = '';
});

test('A target\'s imaging status counts a project under any of its names, Completed first (Issue #517)', async () => {
    const { ToDoView, ImagingLogManager } = get(context, '({ ToDoView, ImagingLogManager })');
    const IC410 = { object: 'IC 410', other: 'Sh 2-236', catalogue: 'IC', type: 'BRTNB' };
    const SH236 = { object: 'Sh 2-236', other: 'IC 410', catalogue: 'Sharpless', type: 'BRTNB' };
    const before = DataManager.targetDatabase;
    DataManager.targetDatabase = [...before, IC410, SH236];
    try {
        const project = (status, ...targetDesignations) => ({ id: targetDesignations.join(), status, targetDesignations });
        const status = async (projects, target) => {
            ImagingLogManager.getAllProjects = async () => projects;
            await ToDoView.loadImagingProjects();
            return ToDoView.getImagingStatus(target);
        };
        assert.strictEqual(await status([project('Completed', 'Sh 2-236')], 'IC 410'), 'complete');
        assert.strictEqual(await status([project('Acquiring Data', 'IC 410'), project('Completed', 'Sh 2-236')], 'IC 410'), 'complete');
        assert.strictEqual(await status([project('Acquiring Data', 'NGC 224')], 'M 31'), 'active');
        assert.strictEqual(await status([project('Completed', 'M 31')], 'M 31'), 'complete');
        assert.strictEqual(await status([project('Completed', 'M 31')], 'M 33'), 'none');
        assert.strictEqual(await status([], 'M 31'), 'none');
    } finally {
        DataManager.targetDatabase = before;
    }
});
