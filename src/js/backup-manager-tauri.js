/**
 * backup-manager-tauri.js
 * Tauri/desktop implementation of backup and restore operations.
 * Uses native file dialogs and SQLite via Tauri commands.
 * Selected automatically by backup-manager.js shim when running in Tauri.
 *
 * File I/O uses tauri-plugin-dialog and tauri-plugin-fs; backups are written
 * by the write_backup_file command.
 * All modal, counting, store mapping, and restore logic is shared with
 * BackupManagerWeb — only file selection and file save differ.
 */

const BackupManagerTauri = {
    restoreFile: null,      // { name, path, size } — set when user picks a file
    _restoreData: null,     // Parsed JSON backup data
    _autoBackupRunning: null, // the automatic backup being written, a promise

    // ── Counts, selection and size: BackupManagerWeb's (Issue #354) ─────────

    formatBytes(bytes) {
        return BackupManagerWeb.formatBytes(bytes);
    },

    async countDataStoreItems() {
        return BackupManagerWeb.countDataStoreItems();
    },

    updateBackupCounts(counts) {
        BackupManagerWeb.updateBackupCounts(counts);
    },

    getSelectedBackupStores() {
        return BackupManagerWeb.getSelectedBackupStores();
    },

    async updateBackupSizeEstimates() {
        return BackupManagerWeb.updateBackupSizeEstimates();
    },

    // ── Generate backup data (identical to BackupManagerWeb) ─────────────────

    async generateBackupData(selectedStores) {
        return BackupManagerWeb.generateBackupData.call(this, selectedStores);
    },

    // ── Backup — native save dialog ───────────────────────────────────────────

    async handleNewBackup(modalBody) {
        const selectedStores = this.getSelectedBackupStores();
        if (selectedStores.length === 0) {
            UIManager.showToast('Please select at least one data store to backup', 'warning');
            return;
        }

        try {
            // When the data is read: a change made while the backup is written
            // isn't in it (Issue #555)
            const startedAt = Date.now();
            const backupData = await this.generateBackupData(selectedStores);
            // The name shown in the modal, which reflects the ticked stores
            const baseName = document.getElementById('backup-filename').value;
            const defaultFilename = `${baseName}.zip`;

            const backupFolder = SettingsManager.getBackupFolder();
            let savePath;
            if (backupFolder) {
                savePath = `${backupFolder}/${defaultFilename}`;
            } else {
                savePath = await window.__TAURI__.dialog.save({
                    defaultPath: defaultFilename,
                    filters: [{ name: 'Astryx Backup', extensions: ['zip'] }]
                });

                if (!savePath) return; // User cancelled
            }

            const jsonString = JSON.stringify(backupData, null, 2);
            const zip = new JSZip();
            zip.file(`${baseName}.json`, jsonString);
            const zipBlob = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
            await this._writeBackupFile(savePath, zipBlob);

            // Epoch ms, which a change of time zone can't shift (Issue #346)
            await SettingsManager.saveSetting('lastBackupTimestamp', startedAt);
            BackupReminder.onBackupComplete();

            const fileSize = this.formatBytes(zipBlob.length);
            this.showBackupSuccessModal(savePath.split(/[/\\]/).pop(), fileSize, selectedStores, backupData);

        } catch (error) {
            console.error('Backup failed:', error);
            UIManager.showToast('Backup failed: ' + (error.message ?? error), 'error');
        }
    },

    showBackupSuccessModal(filename, fileSize, stores, backupData) {
        BackupManagerWeb.showBackupSuccessModal.call(this, filename, fileSize, stores, backupData);
    },

    // ── Auto-backup ───────────────────────────────────────────────────────────

    scheduleAutoBackup() {
        // Clear any existing timer
        if (this._autoBackupTimer) {
            clearTimeout(this._autoBackupTimer);
        }

        // Schedule backup after the configured delay
        const delayMs = SettingsManager.getBackupDelayMinutes() * 60000;
        this._autoBackupTimer = setTimeout(() => {
            this.executeAutoBackup();
        }, delayMs);
    },

    /**
     * Called on app init — check if a backup was pending when app last closed
     */
    async initAutoBackup() {
        if (!SettingsManager.getAutoBackupEnabled()) return;

        if (!BackupManagerWeb.changedSinceBackup()) return;

        const delayMs = SettingsManager.getBackupDelayMinutes() * 60000;
        const elapsed = Date.now() - Number(SettingsManager.getLastChangeTimestamp());
        const remaining = delayMs - elapsed;

        if (remaining <= 0) {
            // The wait ran out while Astryx was closed, so those changes
            // were never backed up: back them up now
            await this.executeAutoBackup(true);
        } else {
            // Resume the countdown from where it left off
            this._autoBackupTimer = setTimeout(() => {
                this.executeAutoBackup();
            }, remaining);
        }
    },

    // Written by Rust, so a Backup Folder outside the fs plugin's scope works.
    // bytes: a Uint8Array, sent as a plain array (see cli_write_stdout)
    _writeBackupFile(path, bytes) {
        return invoke('write_backup_file', { path, bytes: Array.from(bytes) });
    },

    // The Backup Folder from Settings, or the system Downloads folder
    async _autoBackupFolder() {
        const backupFolder = SettingsManager.getBackupFolder();
        return backupFolder !== '' ? backupFolder : await window.__TAURI__.path.downloadDir();
    },

    /**
     * Delete automatic backups beyond Settings' Keep newest and one per
     * month. Rust finds the folder itself. A failed prune is logged and
     * never fails the backup (Issue #365)
     */
    async _pruneAutoBackups() {
        try {
            // Not invoke(): its failure toast would read as a failed backup
            const deleted = await window.__TAURI__.core.invoke('prune_backups', {
                thisMonth: TimeUtils.nowDTG().slice(0, 6),
                keepLast: SettingsManager.getBackupKeepLast(),
                keepMonths: SettingsManager.getBackupKeepMonths()
            });
            Log.debug(`Auto-backup: pruned ${deleted.length} old automatic backup(s)`, deleted);
        } catch (error) {
            console.error('Pruning old automatic backups failed:', error);
        }
    },

    async executeAutoBackup(fromLastSession = false) {
        if (!SettingsManager.getAutoBackupEnabled()) return;

        try {
            await this._saveAutoBackup();
            UIManager.showToast(fromLastSession ? 'Auto-backup saved: changes from your last session' : 'Auto-backup saved', 'success');
        } catch (error) {
            console.error('Auto-backup failed:', error);
            UIManager.showToast('Auto-backup failed: ' + (error.message ?? error), 'error');
        }
    },

    /** Whether closing Astryx now needs a backup, or has one to wait for (Issue #555) */
    backupDueOnClose() {
        return SettingsManager.getAutoBackupEnabled() &&
            (this._autoBackupRunning !== null || BackupManagerWeb.changedSinceBackup());
    },

    /** The backup made on closing; throws when it can't be saved (Issue #555) */
    async backupBeforeClosing() {
        clearTimeout(this._autoBackupTimer);
        try {
            await this._autoBackupRunning;
        } catch {
            // Reported by its own caller; its changes are still due below
        }
        if (BackupManagerWeb.changedSinceBackup()) await this._saveAutoBackup();
    },

    /** Save an automatic backup, throwing when it fails */
    async _saveAutoBackup() {
        const run = this._writeAutoBackup();
        this._autoBackupRunning = run;
        try {
            await run;
        } finally {
            if (this._autoBackupRunning === run) this._autoBackupRunning = null;
        }
    },

    async _writeAutoBackup() {
        const backupFolder = await this._autoBackupFolder();
        const selectedStores = [
            'settings', 'tutorialBookmark', 'locations', 'telescopes', 'sensors', 'filters',
            'pinnedTargets', 'toDoTargets', 'targetNotes', 'imagingProjects', 'imagingSessions', 'imagingPrograms'
        ];

        // When the data is read: a change made while the backup is written
        // isn't in it (Issue #555)
        const startedAt = Date.now();
        const backupData = await this.generateBackupData(selectedStores);
        const dtg = TimeUtils.nowDTG();
        // -auto- marks an automatic backup: prune_backups deletes only these (Issue #365)
        const baseName = `${BackupManagerWeb.fileNameBase()}-userdata-auto-${dtg}`;
        const savePath = `${backupFolder}/${baseName}.zip`;

        const jsonString = JSON.stringify(backupData, null, 2);
        const zip = new JSZip();
        zip.file(`${baseName}.json`, jsonString);
        const zipBlob = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
        await this._writeBackupFile(savePath, zipBlob);

        // Epoch ms, which a change of time zone can't shift (Issue #346)
        await SettingsManager.saveSetting('lastBackupTimestamp', startedAt);
        BackupReminder.onBackupComplete();
        await this._pruneAutoBackups();
    },

    // ── Restore — native open dialog ──────────────────────────────────────────

    async handleRestoreFileSelected(modalBody) {
        try {
            const selectedPath = await window.__TAURI__.dialog.open({
                multiple: false,
                filters: [
                    { name: 'Astryx Backup', extensions: ['json', 'zip'] }
                ]
            });

            if (!selectedPath) return; // User cancelled

            const path = Array.isArray(selectedPath) ? selectedPath[0] : selectedPath;
            const filename = path.split(/[/\\]/).pop();

            // Parse — handle both zip and json
            let backupData;
            if (filename.toLowerCase().endsWith('.zip')) {
                const jsonString = await invoke('read_zip_backup', { path });
                backupData = JSON.parse(jsonString);
            } else {
                const contents = await window.__TAURI__.fs.readTextFile(path);
                backupData = JSON.parse(contents);
            }

            // Store file metadata for display
            this.restoreFile = {
                name: filename,
                path: path,
                size: (await window.__TAURI__.fs.stat(path)).size
            };
            this._restoreData = backupData;

            // Key types are checked by the Rust restore command, which rolls the
            // whole restore back on a bad id (commands/backup.rs)
            const problem = BackupManagerWeb.backupFileProblem(backupData, false);
            if (problem) throw new Error(problem);

            if (BackupManagerWeb.isFromNewerAstryx(backupData)) {
                this.showNewerBackupModal(backupData);
                return;
            }

            // Show confirmation modal
            this.showRestoreConfirmModal(backupData);

        } catch (error) {
            console.error('Failed to read backup file:', error);
            UIManager.showToast('Failed to read backup file: ' + (error.message ?? error), 'error');
        }
    },

    showNewerBackupModal(backupData) {
        BackupManagerWeb.showNewerBackupModal.call(this, backupData);
    },

    showRestoreConfirmModal(backupData) {
        BackupManagerWeb.showRestoreConfirmModal.call(this, backupData);
    },

    populateRestoreFileInfo(backupData, comparison) {
        BackupManagerWeb.populateRestoreFileInfo.call(this, backupData, comparison);
    },

    async populateRestoreStoresList(backupData, comparison) {
        return BackupManagerWeb.populateRestoreStoresList.call(this, backupData, comparison);
    },

    restoreSelectAll(checked) {
        BackupManagerWeb.restoreSelectAll.call(this, checked);
    },

    getSelectedRestoreStores() {
        return BackupManagerWeb.getSelectedRestoreStores.call(this);
    },

    async handleRestoreExecute(modalBody, backupData) {
        return BackupManagerWeb.handleRestoreExecute.call(this, modalBody, backupData);
    },

    /**
     * Replace the ticked stores in one SQLite transaction, so a restore that
     * fails leaves every store as it was (Issue #299). Projects and sessions
     * go together; programs only when ticked (Issue #298).
     */
    async restoreStores(selectedStores, backupData) {
        const restore = {};
        for (const key of selectedStores) {
            const store = BackupManagerWeb.RESTORE_STORES.find(s => s.key === key);
            const data = backupData[store.backupKey];
            if (!data) {
                console.warn(`No data found for store: ${key}`);
                continue;
            }
            restore[key] = key === 'settings'
                ? JSON.stringify(BackupManagerWeb.restoredSettingsData(data))
                : data;
        }
        // Restored targets bring back their own target version
        if (restore.targets && backupData.targetVersion) {
            restore.targetVersion = String(backupData.targetVersion);
        }
        await invoke('restore_stores', { restore });
    },
};
