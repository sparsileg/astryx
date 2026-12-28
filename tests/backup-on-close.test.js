/**
 * backup-on-close.test.js
 * The desktop app's backup on closing (Issue #555): when one is due, that a
 * backup already being written is waited for, and that a change made while
 * a backup is written still counts as not backed up. The dialog is checked
 * in tests/ui/checks.mjs.
 */

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/utils-time.js', 'js/settings-manager.js', 'js/backup-manager-web.js', 'js/backup-manager-tauri.js']);
const { SettingsManager, BackupManagerTauri } = get(context, '({ SettingsManager, BackupManagerTauri })');

let written;
let write;
let time;

beforeEach(() => {
    written = 0;
    write = async () => {};
    time = 1000;
    SettingsManager.settings = { autoBackupEnabled: true };
    SettingsManager.saveSetting = async (key, value) => { SettingsManager.settings[key] = value; };
    context.Date = class extends Date { static now() { return time; } };
    context.clearTimeout = clearTimeout;
    context.JSZip = class { file() {} async generateAsync() { return []; } };
    context.BackupReminder = { onBackupComplete() {} };
    context.UIManager = { showToast() {} };
    context.DBManager = { databaseInfo: () => ({ letter: 's', schemaVersion: 8 }) };
    Object.assign(BackupManagerTauri, {
        _autoBackupRunning: null,
        _autoBackupFolder: async () => '/backups',
        _pruneAutoBackups: async () => {},
        generateBackupData: async () => ({}),
        _writeBackupFile: async () => { written++; await write(); },
    });
});

const changed = at => { SettingsManager.settings.lastChangeTimestamp = at; };
const backedUp = at => { SettingsManager.settings.lastBackupTimestamp = at; };

test('A backup is due on closing only after a change since the last one, with automatic backups on', () => {
    assert.strictEqual(BackupManagerTauri.backupDueOnClose(), false, 'nothing ever changed');
    changed(500);
    assert.strictEqual(BackupManagerTauri.backupDueOnClose(), true, 'never backed up');
    backedUp(400);
    assert.strictEqual(BackupManagerTauri.backupDueOnClose(), true);
    backedUp(600);
    assert.strictEqual(BackupManagerTauri.backupDueOnClose(), false);
    backedUp(400);
    SettingsManager.settings.autoBackupEnabled = false;
    assert.strictEqual(BackupManagerTauri.backupDueOnClose(), false, 'turned off');
});

test('A change made while a backup is written is still due', async () => {
    changed(500);
    write = async () => { time = 1500; changed(1200); };
    await BackupManagerTauri.executeAutoBackup();
    assert.strictEqual(BackupManagerTauri.backupDueOnClose(), true);
    write = async () => {};
    await BackupManagerTauri.backupBeforeClosing();
    assert.strictEqual(written, 2);
    assert.strictEqual(BackupManagerTauri.backupDueOnClose(), false);
});

test('Closing waits for a backup already being written, and makes no second one', async () => {
    changed(500);
    let finish;
    const writing = new Promise(started => {
        write = () => new Promise(resolve => { finish = resolve; started(); });
    });
    const running = BackupManagerTauri.executeAutoBackup();
    await writing;
    let closed = false;
    const closing = BackupManagerTauri.backupBeforeClosing().then(() => { closed = true; });
    await new Promise(setImmediate);
    assert.strictEqual(closed, false);
    finish();
    await Promise.all([running, closing]);
    assert.strictEqual(written, 1);
});

test('A failed backup is tried again on closing, and a second failure is thrown', async () => {
    changed(500);
    write = async () => { throw new Error('no folder'); };
    const running = BackupManagerTauri.executeAutoBackup();
    await assert.rejects(BackupManagerTauri.backupBeforeClosing(), /no folder/);
    await running;
    assert.strictEqual(written, 2);
    assert.strictEqual(BackupManagerTauri.backupDueOnClose(), true);
});
