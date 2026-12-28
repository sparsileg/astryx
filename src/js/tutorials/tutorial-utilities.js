/**
 * tutorial-utilities.js
 * "Utilities" tutorial definition.
 * Covers: Sky Conditions, Guide Settings, Close Planetary Passes,
 * Visibility Limit and the Dust Mote Estimator. Each step inside a card
 * opens it first (Issue #558). Session Log Analysis has its own view and tutorial
 * (tutorial-log-analysis.js).
 *
 * Modal  — use when there's no specific element to point at (introductions,
 *           transitions, instructions to navigate somewhere)
 * Callout — use when you can point at a specific element in the current DOM
 */

const TUTORIAL_UTILITIES = {
    id: 'utilities',
    title: 'Utilities',
    nextTutorial: 'log-analysis',
    steps: [

        // --- Introduction ---
        {
            id: 'welcome',
            type: 'modal',
            title: 'Utilities',
            body: 'This tutorial walks you through the Utilities view — a collection of tools that support your planning and post-session analysis. It covers the Sky Conditions links, Guide Settings, Close Planetary Passes, Visibility Limit and the Dust Mote Estimator. It takes about 8 minutes.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'open-utilities',
            type: 'callout',
            title: 'Open Utilities',
            body: 'Click <strong>Utilities</strong> in the left navigation panel to open the view.',
            target: '#sidebar-utilities',
            position: 'right',
            waitFor: 'click',
            highlight: true
        },

        {
            id: 'open-close-cards',
            type: 'callout',
            title: 'Open and Close a Tool',
            body: 'The page lists the tools by title, all closed to start with. Click a title to open the tool, and again to close it. Have as many open as you like: Astryx remembers which. This tutorial opens each one as it comes to it.',
            target: '#utilities-sky-conditions .utility-header',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },

        // --- Sky Conditions ---
        {
            id: 'sky-conditions',
            type: 'callout',
            title: 'Sky Conditions',
            before: () => UtilitiesView.openCard('utilities-sky-conditions'),
            body: 'Choose one of your saved locations; it starts on your current location. Each link opens in a new browser tab at that location\'s coordinates:<br><br><strong>Astrospheric</strong> and <strong>Clear Outside</strong>: forecasts to supplement the one in the Daily Visibility timeline. Check them the day of a planned session.<br><strong>Clouds</strong>: near-real-time satellite cloud imagery.<br><strong>Light Pollution</strong>: the Light Pollution Map, the recommended way to find a location\'s Bortle value. Once you know it, update it in ⚙ → Locations.',
            target: '#utilities-sky-conditions',
            position: 'bottom',
            width: '420px',
            waitFor: 'next',
            highlight: 'flash'
        },

        // --- Guide Settings (Issue #507) ---
        {
            id: 'guide-settings',
            type: 'callout',
            title: 'Guide Settings',
            before: () => UtilitiesView.openCard('utilities-guide-settings'),
            body: 'Guide Settings works out starting points for the ASIAIR\'s guide settings for one night, from your rig, the wind and Jet Stream forecast, and your pinned targets, at the sidebar\'s location.<br><br>Choose the imaging <strong>Telescope</strong> and <strong>Camera</strong>, the guide scope and guide camera, the <strong>Guide Binning</strong>, <strong>Guide Rate</strong> and <strong>Mount</strong>, and the <strong>Night</strong>. The table lists each setting, its starting point and why.',
            target: '#utilities-guide-settings',
            scrollTo: true,
            position: 'top',
            width: '440px',
            waitFor: 'next',
            highlight: 'flash'
        },

        // --- Close Planetary Passes (Issue #473) ---
        {
            id: 'close-passes-intro',
            type: 'callout',
            title: 'Close Planetary Passes',
            before: () => UtilitiesView.openCard('utilities-close-passes'),
            body: 'Close Planetary Passes finds the nights a planet or minor planet passes close to another, or to a target in the database: a chance to image them together. It searches from tonight, at your current location.',
            target: '#utilities-close-passes',
            scrollTo: true,
            position: 'top',
            width: '420px',
            waitFor: 'next',
            highlight: 'flash'
        },
        {
            id: 'close-passes-choices',
            type: 'callout',
            title: 'What to Look For',
            before: () => UtilitiesView.openCard('utilities-close-passes'),
            body: 'The search uses the sidebar\'s <strong>Location</strong>; change it there to search from another.<br><strong>Visible only</strong>: only passes at a time both objects are above your Min Altitude and horizon profile, in darkness. Untick it to see every pass, day or night.<br><strong>Separation</strong>: how close the two objects must come, from 1′ to 2°.<br><strong>Look ahead</strong>: how far ahead to search, from a week to three years. A year or more takes a while; Stop ends a search.',
            target: '.close-pass-choices',
            position: 'bottom',
            width: '440px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'close-passes-find',
            type: 'callout',
            title: 'Find Close Passes',
            before: () => UtilitiesView.openCard('utilities-close-passes'),
            body: 'Click <strong>Find close passes</strong>. Each row is one pass: the night the objects are closest, how close, the time, the nights it lasts, the altitude and the Moon. A ⚠ marks a minor planet whose position is approximate; hover over it for why.<br><br>Click a row to see the pass in the Viewfinder, on that night at its closest moment. <strong>Save PDF</strong>, by the report\'s summary, saves the report.<br><br>In the web app, minor planets are left out: it can\'t fetch their orbits. The desktop app fetches them as it searches.',
            target: '#close-pass-find-btn',
            position: 'bottom',
            width: '440px',
            waitFor: 'next',
            highlight: true
        },

        // --- Visibility Limit (Issue #559) ---
        {
            id: 'visibility-limit',
            type: 'callout',
            title: 'Visibility Limit',
            before: () => UtilitiesView.openCard('utilities-visibility-limit'),
            body: 'Visibility Limit estimates the faintest star or asteroid your subs should show. It starts on the Viewfinder\'s telescope and sensor and your current location\'s Bortle class; change any of them, or the <strong>Exposure</strong>, <strong>Subs stacked</strong>, <strong>Moon</strong> and <strong>Filter</strong>, to see what it does to the limit.<br><br><strong>Found by eye</strong> is what you can expect to pick out yourself; <strong>Just measurable by software</strong> is half a magnitude fainter.<br><br>It\'s for points of light. A galaxy or nebula spreads its light out, so the magnitudes don\'t say whether you\'d see one.',
            target: '#utilities-visibility-limit',
            scrollTo: true,
            position: 'top',
            width: '440px',
            waitFor: 'next',
            highlight: 'flash'
        },

        // --- Dust Mote ---
        {
            id: 'dust-mote-intro',
            type: 'callout',
            title: 'Dust Mote Estimator',
            before: () => UtilitiesView.openCard('utilities-dust-mote'),
            body: 'The Dust Mote Estimator helps you determine how far a dust particle is from your sensor based on how it appears in your images — the larger the dust spot, the further away it is from the sensor surface.<br><br>This is useful when trying to decide whether to clean the sensor window or a filter or lens further up the train.',
            target: '#utilities-dust-mote',
            scrollTo: true,
            position: 'top',
            width: '420px',
            waitFor: 'next',
            highlight: 'flash'
        },
        {
            id: 'dust-telescope-telescope',
            type: 'callout',
            title: 'Auto-Fill from Equipment',
            before: () => UtilitiesView.openCard('utilities-dust-mote'),
            body: 'Select a telescope from your saved equipment to automatically populate the Focal Ratio field. You can also enter this value manually if you prefer. Click Next when done.',
            target: '#dust-telescope-dropdown',
            position: 'top',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'dust-telescope-sensor',
            type: 'callout',
            title: 'Auto-Fill from Equipment',
            before: () => UtilitiesView.openCard('utilities-dust-mote'),
            body: 'Select a sensor from your saved equipment to automatically populate the Pixel Size field. You can also enter this value manually if you prefer. Click Next when done.',
            target: '#dust-sensor-dropdown',
            position: 'top',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'dust-spot-pixels',
            type: 'callout',
            title: 'Spot Diameter',
            before: () => UtilitiesView.openCard('utilities-dust-mote'),
            body: 'Measure the diameter of the dust spot in your image, in pixels, using your image processing software. Its edge is soft: measure across the spot where the edge has faded halfway. If you imaged with binning, enter the binned pixel size above, or measure on an unbinned frame. Enter the spot diameter now.',
            target: '#dust-spot-pixels',
            position: 'top',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'dust-results',
            type: 'callout',
            title: 'Distance Results',
            before: () => UtilitiesView.openCard('utilities-dust-mote'),
            body: 'The result is the estimated distance from the sensor, in millimeters: the spot\'s diameter times the focal ratio. The line below it shows the spot diameter in millimeters.<br><br>A small distance (a few mm) suggests the dust is on the sensor window. A larger one points to a filter or the rear lens of a flattener or reducer. Dust further up the train is too far out of focus to show as a spot.',
            target: '#dust-mote-results',
            position: 'top',
            width: '450px',
            waitFor: 'next',
            highlight: 'flash'
        },

        // --- Complete ---
        {
            id: 'complete',
            type: 'modal',
            title: 'Utilities Complete',
            body: 'You now know how to use the tools in the Utilities view. Use the forecast links before every session, the light pollution map to verify your Bortle rating, Guide Settings before a night of guiding, Close Planetary Passes to find nights when two objects share a field, Visibility Limit to see how faint a star or asteroid your subs reach, and the Dust Mote Estimator when cleaning your optical train.<br><br>Next, the Log Analysis tutorial covers reviewing your imaging and guiding sessions.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        }
    ]
};
