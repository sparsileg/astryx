/**
 * settings-save.test.js
 * Save Settings checks every typed number before saving anything
 * (Issues #329, #365): a number out of range, or a fraction where a whole
 * number is wanted, is named in a toast, its group is shown and its field
 * focused, and no setting is saved.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp([
    'js/config.js',
    'js/utils-time.js',
    'js/settings-manager.js',
    'js/ui-manager.js',
], [], { globals: { document: { getElementById: () => null } } });
const { APP_CONFIG, SettingsManager, UIManager } =
    get(context, '({ APP_CONFIG, SettingsManager, UIManager })');

let saves;
SettingsManager.saveSettings = async () => { saves++; };
let toasts;
UIManager.showToast = (message, type) => toasts.push({ message, type });
let shownGroup;
UIManager.showSettingsGroup = group => { shownGroup = group; };

/** The Settings dialog with these typed values; every field is in its group */
function dialog(values) {
    const focused = [];
    const groupOf = { 'filter-min-size': 'targets', 'filter-max-mag': 'targets' };
    const body = {
        focused,
        querySelector(selector) {
            const id = selector.slice(1);
            if (!(id in values)) return null;
            return {
                value: values[id],
                focus: () => focused.push(id),
                closest: () => ({ dataset: { group: groupOf[id] ?? 'backups' } }),
            };
        },
    };
    return body;
}

const VALID = {
    'filter-min-size': '4',
    'filter-max-mag': '14.5',
    'backup-keep-last': String(APP_CONFIG.DEFAULT_BACKUP_KEEP_LAST),
    'backup-keep-months': String(APP_CONFIG.DEFAULT_BACKUP_KEEP_MONTHS),
};

for (const [id, value, words] of [
    ['backup-keep-last', String(APP_CONFIG.BACKUP_KEEP_LAST_RANGE[0] - 1), 'Keep the newest automatic backups'],
    ['backup-keep-last', String(APP_CONFIG.BACKUP_KEEP_LAST_RANGE[1] + 1), 'Keep the newest automatic backups'],
    ['backup-keep-last', '2.5', 'whole number'],
    ['backup-keep-months', String(APP_CONFIG.BACKUP_KEEP_MONTHS_RANGE[1] + 1), 'Months of monthly backups'],
    ['backup-keep-months', '-1', 'Months of monthly backups'],
    ['backup-keep-months', 'twelve', 'Months of monthly backups'],
    ['filter-max-mag', String(APP_CONFIG.FILTER_MAX_MAG_RANGE[1] + 1), 'Limiting Magnitude'],
]) {
    test(`Save refuses ${id} = ${value} and saves nothing (Issue #365)`, async () => {
        saves = 0;
        toasts = [];
        shownGroup = null;
        const body = dialog({ ...VALID, [id]: value });
        assert.strictEqual(await UIManager.saveSettingsFromModal(body), false);
        assert.strictEqual(saves, 0, 'no setting saved');
        assert.strictEqual(toasts.length, 1);
        assert.strictEqual(toasts[0].type, 'error');
        assert.match(toasts[0].message, new RegExp(words));
        assert.deepStrictEqual(body.focused, [id], 'the bad field is focused');
        assert.strictEqual(shownGroup, id.startsWith('backup') ? 'backups' : 'targets', 'its group is shown');
    });
}

test('Whole numbers at the ends of their ranges pass the check (Issue #365)', () => {
    const body = dialog({
        'backup-keep-last': String(APP_CONFIG.BACKUP_KEEP_LAST_RANGE[0]),
        'backup-keep-months': String(APP_CONFIG.BACKUP_KEEP_MONTHS_RANGE[0]),
    });
    toasts = [];
    assert.strictEqual(UIManager._settingsNumber(body, 'backup-keep-last', 'Keep', APP_CONFIG.BACKUP_KEEP_LAST_RANGE, true),
        APP_CONFIG.BACKUP_KEEP_LAST_RANGE[0]);
    assert.strictEqual(UIManager._settingsNumber(body, 'backup-keep-months', 'Months', APP_CONFIG.BACKUP_KEEP_MONTHS_RANGE, true),
        APP_CONFIG.BACKUP_KEEP_MONTHS_RANGE[0]);
    // Hidden on the web: no field, nothing to save
    assert.strictEqual(UIManager._settingsNumber(dialog({}), 'backup-keep-last', 'Keep', APP_CONFIG.BACKUP_KEEP_LAST_RANGE, true), null);
    assert.strictEqual(toasts.length, 0);
});
