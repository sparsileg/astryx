/**
 * tutorial-settings.js
 * "Configuring Settings" tutorial definition.
 * Covers: DST Mode, Minimum Altitude, Date Format, Filter defaults, Auto-backup
 * and the Backup Folder.
 *
 * Modal — use when there's no specific element to point at (introductions,
 * transitions, instructions to navigate somewhere)
 * Callout — use when you can point at a specific element in the current DOM
 */

const TUTORIAL_SETTINGS = {
    id: 'settings',
    title: 'Configuring Settings',
    version: 1,
    nextTutorial: 'admin-tools',
    steps: [
        {
            id: 'welcome',
            type: 'modal',
            title: 'Configuring Settings',
            body: 'This tutorial walks you through the key settings that control how Astryx behaves. It takes about 3 minutes.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'open-system-menu',
            type: 'callout',
            title: 'Open System Menu',
            body: 'Open the system menu (≡) in the top right of the sidebar header.',
            target: '#system-menu-btn',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'open-settings',
            type: 'callout',
            title: 'Open Settings',
            body: 'Click <strong>Settings</strong>.',
            target: '[data-action="settings"]',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'dst-mode',
            type: 'callout',
            title: 'DST Mode',
            body: 'Controls how Astryx handles Daylight Saving Time. Leave this on <strong>Automatic</strong> to follow each location\'s own time zone. Choose <strong>Never Active</strong> if your region does not observe DST, or <strong>Always Active</strong> to apply it year-round.',
            target: '#dst-mode-dropdown',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'min-altitude',
            type: 'callout',
            title: 'Minimum Altitude',
            body: 'The global minimum altitude used across all analysis tools. Objects below this angle above the horizon are excluded from calculations. Can be overridden in some tools.',
            target: '#global-min-altitude-dropdown',
            position: 'left',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'date-format',
            type: 'callout',
            title: 'Date Format',
            body: 'How dates are shown and typed: <strong>mm/dd/yyyy</strong>, <strong>dd/mm/yyyy</strong>, or <strong>yyyy-mm-dd</strong>. It starts from your computer\'s region. Astryx always stores dates as yyyy-mm-dd, so this only changes what you see.',
            target: '#date-format-dropdown',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'filter-min-size',
            type: 'callout',
            title: 'Min Target Size',
            body: `The default minimum angular size in arcminutes applied when using the Target Filter. This value can be overwritten in the Target Selection filters. Valid range: ${APP_CONFIG.FILTER_MIN_SIZE_RANGE[0]} to ${APP_CONFIG.FILTER_MIN_SIZE_RANGE[1]}.`,
            target: '#filter-min-size',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'filter-max-mag',
            type: 'callout',
            title: 'Limiting Magnitude',
            body: `The default maximum magnitude applied when using the Target Filter. This value can be overwritten in the Target Selection filters. Valid range: ${APP_CONFIG.FILTER_MAX_MAG_RANGE[0]} to ${APP_CONFIG.FILTER_MAX_MAG_RANGE[1]}.`,
            target: '#filter-max-mag',
            position: 'left',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'auto-backup',
            type: 'callout',
            title: 'Automatic Backups',
            body: 'When enabled, Astryx automatically backs up your data a while after any change to settings, locations, equipment, targets, or imaging records.',
            target: '#auto-backup-enabled',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'backup-delay',
            type: 'callout',
            title: 'Backup Delay',
            body: 'The number of minutes Astryx waits after your last change before triggering an automatic backup. This prevents excessive backups during active use. The timer resets if there is another change before the backup is performed.',
            target: '#backup-delay-dropdown',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            // Desktop only: on the web the row is hidden and the step is centered (Issue #416)
            id: 'backup-folder',
            type: 'callout',
            title: 'Backup Folder',
            body: 'On the desktop app, the folder every backup is saved to. With none chosen, automatic backups go to your Downloads folder and a manual backup asks where to save it.<br><br>The web app always saves backups to your browser\'s Downloads folder, so it has no Backup Folder.',
            target: '#backup-folder-row',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'backup-reminder',
            type: 'callout',
            title: 'Backup Reminder',
            body: 'The number of days Astryx waits after your last backup before raising a toast reminding you to backup.',
            target: '#backup-reminder-dropdown',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'complete',
            type: 'modal',
            title: 'Settings Complete',
            body: 'You now know how to set DST Mode, the minimum altitude, the date format, the Target Filter defaults, and automatic backups. Click <strong>Save Settings</strong> at the top of the dialog to keep your changes.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        }
    ]
};
