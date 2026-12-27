/**
 * guide-manager.js
 * The in-app User Guide's data (Issue #496): the guide, read once from
 * APP_CONFIG.USER_GUIDE_JSON and kept, and which section is help for each
 * view and dialog (F1).
 */

const GuideManager = {
    /** undefined until read; null when it couldn't be */
    guide: undefined,
    /** Why it couldn't be read */
    error: null,
    _loading: null,

    /** The guide, read the first time; null when it can't be read. */
    load() {
        if (this.guide !== undefined) return Promise.resolve(this.guide);
        this._loading ??= fetch(APP_CONFIG.USER_GUIDE_JSON)
            .then(response => {
                if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
                return response.json();
            })
            .then(guide => {
                this.guide = guide;
                this.error = null;
                return guide;
            }, error => {
                // Not kept: the next try reads it again
                this.error = error.message ?? String(error);
                this._loading = null;
                return null;
            });
        return this._loading;
    },

    /** The views (App.loadView's names) and the sections that are their help */
    VIEW_SECTIONS: {
        'target-select': 'target-selection',
        'todo': 'todo-list',
        'yearly-observability': 'yearly-observability',
        'daily-visibility': 'daily-visibility',
        'fov': 'viewfinder',
        'optimizer': 'target-optimizer',
        'seqplan': 'sequence-planner',
        'imaging-log': 'imaging-log',
        'log-analysis': 'log-analysis',
        'utilities': 'utilities',
    },

    /** The dialogs (UIManager.openModal's templates) and theirs */
    DIALOG_SECTIONS: {
        'about-template': 'admin-tools/what-youll-see',
        'new-version-template': 'introduction/new-versions',
        'settings-template': 'getting-started/settings',
        'manage-locations-template': 'getting-started/add-your-location',
        'manage-equipment-template': 'getting-started/add-your-equipment',
        'best-months-template': 'admin-tools/recalculate-best-months',
        'backup-modal-template': 'backup-restore/making-a-backup',
        'backup-success-template': 'backup-restore/making-a-backup',
        'backup-reminder-modal-template': 'backup-restore/the-backup-reminder',
        'restore-picker-template': 'backup-restore/restoring-a-backup',
        'restore-confirm-template': 'backup-restore/the-restore-backup-dialog',
        'newer-backup-template': 'backup-restore/restoring-a-backup',
        'target-detail-template': 'target-selection/target-details',
        'filter-results-too-many-template': 'target-selection/filter-the-database',
        'manage-project-template': 'imaging-log/creating-a-project',
        'manage-session-template': 'imaging-log/adding-a-session',
        'session-asteroids-template': 'imaging-log/asteroids-in-a-session',
        'create-program-from-filter-template': 'imaging-log/creating-a-program',
        'import-program-template': 'imaging-log/creating-a-program',
    },

    /** Where help opens when nothing else fits */
    INTRODUCTION: 'introduction',
    /** What the web preview lacks, from ? → Web Preview (Issue #509) */
    WEB_PREVIEW: 'introduction/the-web-preview',
    /** Everything that uses the internet, from About */
    INTERNET_USE: 'introduction/what-astryx-sends-and-receives',
    /** Help in the guide itself: how to get help */
    HELP_ON_HELP: 'introduction/getting-help-as-you-go',

    /** The help section for where the reader is: the dialog open, else the view */
    helpSection(viewName, dialogTemplate) {
        if (dialogTemplate && this.DIALOG_SECTIONS[dialogTemplate]) return this.DIALOG_SECTIONS[dialogTemplate];
        if (viewName === 'guide') return this.HELP_ON_HELP;
        return this.VIEW_SECTIONS[viewName] ?? this.INTRODUCTION;
    },
};
