/**
 * tutorial-sidebar.js
 * "The Sidebar" tutorial definition.
 * Covers: the system menus (⚙ and ?), location, theme, current target, and all nav items.
 *
 * Modal — use when there's no specific element to point at (introductions,
 * transitions, instructions to navigate somewhere)
 * Callout — use when you can point at a specific element in the current DOM
 */

const TUTORIAL_SIDEBAR = {
    id: 'sidebar',
    title: 'The Sidebar',
    nextTutorial: 'target-search',
    steps: [
        {
            id: 'welcome',
            type: 'modal',
            title: 'Controls and Navigation',
            body: 'This tutorial walks you through each control and navigation item accessible from the left hand side sidebar. The sidebar includes menus for setting preferences and administrative tasks, dropdowns to set your preferred color theme and imaging location, and buttons that navigate to analysis and display tools to help you define and plan your imaging sessions.<br><br>Note that by clicking the left-facing arrow at the top of the sidebar, you can collapse it so the main viewing area becomes larger. To widen or narrow the sidebar, drag its right edge; double-click the edge to return to the default width. This tutorial takes about 8 minutes.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'sidebar',
            type: 'callout',
            title: 'The Sidebar',
            body: 'You access almost all the settings and navigation controls from the sidebar. It is divided into two primary sections, the header panel and the navigation panel.',
            target: '.sidebar',
            position: 'right',
            waitFor: 'next',
            highlight: 'flash'
        },
        {
            id: 'header',
            type: 'callout',
            title: 'Sidebar Header',
            body: 'The sidebar header contains controls that determine the settings Astryx will use as you plan your imaging sessions. ',
            target: '.sidebar-header',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'system',
            type: 'callout',
            title: 'Setup and Data',
            body: 'The <strong>⚙</strong> menu holds Settings, your locations and equipment, Backup and Restore, and maintenance tools.',
            target: '#setup-menu-btn',
            position: 'right',
            width: '170px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'help-menu',
            type: 'callout',
            title: 'Tutorials and Help',
            body: 'The <strong>?</strong> menu holds the tutorials, the User Guide, and About Astryx. The desktop app also has <strong>Check for a New Version…</strong>, and the web <strong>Web Preview…</strong>, which lists what the desktop app adds. A tutorial you left part way through can be resumed from here.<br><br>Press <strong>F1</strong> anywhere for help on the view or dialog you\'re in.',
            target: '#help-menu-btn',
            position: 'right',
            width: '170px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'theme',
            type: 'callout',
            title: 'Theme',
            body: `Select the style and color theme of the interface. Astryx includes Dark, Light, Matrix, Flat, and Night themes. The Night theme is designed to preserve your dark adaptation at the telescope. Try different options and select your favorite. It can be changed at any time.<br><br>The list beside it sets the text size for the whole app, from ${APP_CONFIG.FONT_SIZE_MIN_PX} to ${APP_CONFIG.FONT_SIZE_MAX_PX} pixels; ${APP_CONFIG.FONT_SIZE_DEFAULT_PX} is the default.${globalThis.__TAURI__ ? '<br><br>The Window Size list below them sets the window to a preset size, from Small for a laptop to Largest for a 4K screen, with a text size to suit it. Once the window has been resized, or after a couple of minutes, it shows the window\'s current width and height.' : ''}`,
            target: '#theme-dropdown',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'location',
            type: 'callout',
            title: 'Observer Location',
            body: 'Select the location from which your imaging will take place. All visibility and observability calculations use this location. You can manage locations from <strong>Manage locations…</strong> at the foot of this dropdown, or from ⚙ → Locations.<br><br>If you add a new location, the first time you select it here, the <em>Best Month</em> calculation will automagically execute.',
            target: '#location-dropdown',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'current-target',
            type: 'callout',
            title: 'Current Target',
            body: 'Shows the name of the currently selected target. Once the <strong>Current Target</strong> is set, all analysis tools operate on the target. You set the <strong>Current Target</strong> by selecting a result in <strong>Target Selection</strong> a target in the <strong>To Do List</strong> or the <strong>Pinned Targets</strong> list, or by clicking <strong>Daily Visibility</strong> on a <strong>Target Optimizer</strong> card.<br><br>Click the button to open the Detail panel for that target.',
            target: '#sidebar-current-target',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'target-selection',
            type: 'callout',
            title: 'Target Selection',
            body: 'Search by name or filter the target database of thousands of deep-sky objects. Select a result to see its details, then pin it for quick access and imaging session planning or add it to your To Do list from its Target Details.<br><br>Once you create a <strong>To Do List</strong>, you can use it for searches and filters instead of the entire target database.',
            target: '#sidebar-target-selection',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'todo-list',
            type: 'callout',
            title: 'To Do List',
            body: 'Display and manage the personal queue of targets you plan to image. View and sort the list in various formats.',
            target: '#sidebar-to-do-list',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'yearly-observability',
            type: 'callout',
            title: 'Yearly Observability',
            body: 'Compute and view the observability of the current target for the next 12 months to identify the best times for imaging.',
            target: '#sidebar-yearly-observability',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'daily-visibility',
            type: 'callout',
            title: 'Daily Visibility',
            body: 'The visibility chart analyzes the entire night based on a combination of sky darkness, target altitude, and moon proximity. The graphical view gives you an immediate understanding of the best imaging windows.',
            target: '#sidebar-daily-visibility',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'viewfinder',
            type: 'callout',
            title: 'Viewfinder',
            body: 'View a DSS2/color sky survey image of the current target overlaid with your field of view based on the selected telescope and sensor. Rotation tools help you frame your target.',
            target: '#sidebar-viewfinder',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'target-optimizer',
            type: 'callout',
            title: 'Target Optimizer',
            body: 'Based on your location and equipment, <strong>Target Optimizer</strong> generates a ranked set of individual targets and target combinations best suited for imaging on a specified night. You can use your <strong>To Do List</strong> as the source or use the results of a <strong>Target Selection</strong> filter.<br><br>Use the <strong>Send to Optimizer</strong> button in the <strong>Target Selection</strong> results to copy the results for use in the optimizer.',
            target: '#sidebar-target-optimizer',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'sequence-planner',
            type: 'callout',
            title: 'Sequence Planner',
            body: 'Using your <strong>Pinned Targets</strong>, the <strong>Sequence Planner</strong> generates an optimal imaging sequence for a specified night, including timing, duration, and ordering recommendations.<br><br>It takes into account overhead times associated with autofocusing, calibration, and meridian flips, as well as target set times. It tries different target orders and time splits, and keeps the best plan.',
            target: '#sidebar-sequence-planner',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'imaging-log',
            type: 'callout',
            title: 'Imaging Log',
            body: 'Track and report on your imaging projects, sessions, and target lists. Keep a record of what you have imaged and when.',
            target: '#sidebar-imaging-log',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'log-analysis',
            type: 'callout',
            title: 'Log Analysis',
            body: 'Analyze your ASIAir session and PHD2 guide logs after an imaging night, with reports on time usage, guiding quality, frames to inspect, and recommended settings.',
            target: '#sidebar-log-analysis',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'utilities',
            type: 'callout',
            title: 'Utilities',
            body: 'Access supplementary tools: the Sky Conditions forecast and light pollution links, Guide Settings, Close Planetary Passes, Visibility Limit, and the Dust Mote Estimator.',
            target: '#sidebar-utilities',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'complete',
            type: 'modal',
            title: 'Sidebar Complete',
            body: 'You now know your way around the Astryx sidebar. Click <em>Next</em> to continue.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        }
    ]
};
