/**
 * backup-on-close.js
 * Desktop: closing the window makes an automatic backup first when anything
 * has changed since the last one (Issue #555).
 *
 * Tauri keeps the window open while a page listens for its close, and closes
 * it once onCloseRequested allows it. A page that doesn't answer is closed
 * by Rust (closing.rs). A computer that's shutting down may not wait, so
 * BackupManager.initAutoBackup still catches up at the next start.
 */

const BackupOnClose = {
    _closing: false,   // a close is being handled; more clicks on ✕ are ignored

    async init() {
        if (!window.__TAURI__) return;
        await window.__TAURI__.window.getCurrentWindow().onCloseRequested(event => this.onCloseRequested(event));
    },

    async onCloseRequested(event) {
        const alreadyClosing = this._closing;
        this._closing = true;
        // An edit saved when its box loses the focus is saved now. Rust answers
        // in order, so that save is done and counted by the time this returns
        if (!alreadyClosing) document.activeElement?.blur();
        try {
            await window.__TAURI__.core.invoke('close_heard');
            if (alreadyClosing || !await this._mayClose()) event.preventDefault();
        } catch (error) {
            // Never a reason to keep the window open
            console.error('Backup on closing failed:', error);
        }
        if (!alreadyClosing) this._closing = false;
    },

    /** Back up if there's anything to; false when the user stays instead */
    async _mayClose() {
        if (!BackupManager.backupDueOnClose()) return true;

        const dialog = document.getElementById('backup-on-close');
        this._show(dialog, 'Saving a backup before closing…', false);
        try {
            await this._withinTimeLimit(BackupManager.backupBeforeClosing());
            return true;
        } catch (error) {
            console.error('Backup before closing failed:', error);
            const closes = await this._ask(dialog, `The backup couldn't be saved: ${error.message ?? error}`);
            // Staying: the change is backed up after the usual wait
            if (!closes) BackupManager.scheduleAutoBackup();
            return closes;
        }
    },

    async _withinTimeLimit(backup) {
        let timer;
        const limit = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('the Backup Folder isn\'t answering.')), APP_CONFIG.BACKUP_ON_CLOSE_TIMEOUT_MS);
        });
        try {
            await Promise.race([backup, limit]);
        } finally {
            clearTimeout(timer);
        }
    },

    _show(dialog, message, failed) {
        document.getElementById('backup-on-close-message').textContent = message;
        document.getElementById('backup-on-close-failed').hidden = !failed;
        // Escape means Stay Open once there's a choice, and nothing before
        dialog.oncancel = event => { if (!failed) event.preventDefault(); };
        if (!dialog.open) dialog.showModal();
    },

    /** Close Anyway or Stay Open; resolves true to close */
    _ask(dialog, message) {
        dialog.returnValue = '';
        this._show(dialog, message, true);
        document.getElementById('backup-on-close-stay').focus();
        return new Promise(resolve => {
            dialog.onclose = () => resolve(dialog.returnValue === 'close');
            document.getElementById('backup-on-close-anyway').onclick = () => dialog.close('close');
            document.getElementById('backup-on-close-stay').onclick = () => dialog.close('stay');
        });
    },
};
