/**
 * tutorial-admin-tools.js
 * "Admin Tools" tutorial definition.
 * Covers: Calculate Best Months, Manage Equipment (telescopes as example),
 * Manage Observer Locations, Reload Target Database, Check for Target Updates.
 *
 * Modal — use when there's no specific element to point at (introductions,
 * transitions, instructions to navigate somewhere)
 * Callout — use when you can point at a specific element in the current DOM
 */

const TUTORIAL_ADMIN_TOOLS = {
    id: 'admin-tools',
    title: 'Admin Tools',
    nextTutorial: 'backup-restore',
    steps: [
        {
            id: 'welcome',
            type: 'modal',
            title: 'Admin Tools',
            body: 'This tutorial covers the Admin Tools menu — the utilities for managing your equipment, locations, target database, and best month calculations. It takes about 5 minutes.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'open-system-menu',
            type: 'callout',
            title: 'Open the System Menu',
            body: 'Open the system menu (≡) in the top right.',
            target: '#system-menu-btn',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'admin-submenu',
            type: 'callout',
            title: 'Admin Tools Menu',
            body: 'Click <strong>Admin Tools</strong>. Its submenu contains several utilities for managing your data and equipment. We will walk through each one.',
            target: '[data-action="admin-tools"]',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },

        // --- Calculate Best Months ---
        {
            id: 'best-months-intro',
            type: 'callout',
            title: 'Calculate Best Months',
            body: 'The <strong>Calculate Best Months</strong> operation is normally executed when you select a location for the first time. The option is kept in Admin Tools "just in case" or if you just want to calculate for all your current locations.<br><br>Click <strong>Calculate Best Months</strong>.',
            target: '[data-action="calculate-best-months"]',
            position: 'left',
            width: '250px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'best-months-location',
            type: 'callout',
            title: 'Select Location',
            body: 'Choose the observing location for which you want to compute best months. Astryx will calculate, for each target, which calendar months offer the most favorable visibility from that location.<br><br>Best Months analysis scores every target across the year based on visibility windows, darkness hours, and minimum altitude. Results are stored per location so you can run this for each site you image from.',
            target: '#best-months-location-dropdown',
            position: 'right',
            width: '500px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'best-months-execute',
            type: 'callout',
            title: 'Calculate for One Location',
            body: 'Once a location is selected, click the <strong>Calculate</strong> button to find the best month and visible months for every target in the database from this location.',
            target: '#best-months-calculate',
            position: 'left',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'best-months-results',
            type: 'callout',
            title: 'Calculating ...',
            body: 'The calculation usually takes less than a minute. When it is completed, click <strong>Next</strong>.',
            target: '#best-months-location-dropdown',
            position: 'top',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'best-months-close',
            type: 'callout',
            title: 'Close Best Months Dialog',
            body: 'Once the calculation is done, close the <strong>Calculate Best Observing Months</strong> dialog.',
            target: '#modal-close',
            position: 'left',
            waitFor: 'click',
            highlight: true
        },

        // --- Manage Equipment ---
        {
            id: 'manage-equipment-menu',
            type: 'callout',
            title: 'Open the System Menu',
            body: 'Open the system menu (≡) in the top right.',
            target: '#system-menu-btn',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'manage-equipment-admin',
            type: 'callout',
            title: 'Open Admin Tools',
            body: 'Click <strong>Admin Tools</strong>.',
            target: '[data-action="admin-tools"]',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'manage-equipment-intro',
            type: 'callout',
            title: 'Manage Equipment',
            body: 'Click <strong>Manage Equipment</strong>.',
            target: '[data-action="manage-equipment"]',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'manage-equipment-tabs',
            type: 'modal',
            title: 'Equipment Tabs',
            body: 'Equipment is organized into three tabs: <strong>Telescopes</strong>, <strong>Sensors</strong>, and <strong>Filters</strong>. Click the <strong>Telescopes</strong> tab at the top of the dialog to follow along. Click Next when you are on the Telescopes tab.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'telescope-name',
            type: 'callout',
            title: 'Telescope Name',
            body: 'Give the telescope a recognizable name — this is how it will appear throughout Astryx in equipment selectors and the field of view planner.',
            target: '#telescope-name',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'telescope-fl',
            type: 'callout',
            title: 'Focal Length',
            body: 'Enter the native focal length in millimeters. This is the optical focal length of the telescope before any reducer or barlow.',
            target: '#telescope-focal-length',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'telescope-aperture',
            type: 'callout',
            title: 'Aperture',
            body: 'Enter the aperture in millimeters. Aperture determines light gathering ability and is used in imaging calculations.',
            target: '#telescope-aperture',
            position: 'left',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'telescope-multiplier',
            type: 'callout',
            title: 'Focal Multiplier',
            body: 'The power of any flattener, reducer, or barlow in the optical train. Use <strong>1.0</strong> if none. A 0.8× reducer would be entered as <strong>0.8</strong>; a 2× barlow as <strong>2.0</strong>.',
            target: '#telescope-multiplier',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'telescope-save',
            type: 'callout',
            title: 'Save Telescope',
            body: 'Click <strong>Save Telescope</strong> to save your entry. The telescope will appear in the Saved Telescopes list below.',
            target: '#equipment-save-telescope-btn',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'telescope-list',
            type: 'callout',
            title: 'Saved Telescopes',
            body: 'Your saved telescopes appear here. You can delete any entry.',
            target: '#telescope-list',
            position: 'top',
            waitFor: 'next',
            highlight: 'flash'
        },
        {
            id: 'do-the-rest',
            type: 'callout',
            title: 'Sensors and Filters',
            body: 'Switch to the <strong>Sensors</strong> and <strong>Filters</strong> tabs to manage those equipment types — no need to close and reopen the dialog. Adding and deleting sensors and filters works the same way. If you need to change any of the information, simply delete the equipment and add a new item with the updated information.',
            target: '#telescope-list',
            position: 'top',
            waitFor: 'next',
            highlight: 'flash'
        },
        {
            id: 'equipment-close',
            type: 'callout',
            title: 'Close Manage Equipment',
            body: 'Close the <strong>Manage Equipment</strong> dialog.',
            target: '#modal-close',
            position: 'left',
            waitFor: 'click',
            highlight: true
        },

        // --- Manage Observer Locations ---
        {
            id: 'manage-locations-menu',
            type: 'callout',
            title: 'Open the System Menu',
            body: 'Open the system menu (≡) in the top right.',
            target: '#system-menu-btn',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'manage-locations-admin',
            type: 'callout',
            title: 'Open Admin Tools',
            body: 'Click <strong>Admin Tools</strong>.',
            target: '[data-action="admin-tools"]',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'manage-locations-intro',
            type: 'callout',
            title: 'Manage Observer Locations',
            body: 'Click <strong>Manage Observer Locations</strong>.',
            target: '[data-action="manage-locations"]',
            position: 'left',
            width: '175px',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'location-pick',
            type: 'callout',
            title: 'Choose a Location',
            body: 'The dialog opens on the location selected in the sidebar, ready to edit. Pick another saved location here to edit it, or <strong>+ New location</strong> to add one.',
            target: '#manage-location-pick-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'location-name',
            type: 'callout',
            title: 'Location Name',
            body: 'Give each observing site a descriptive name — for example <em>Backyard</em> or <em>Dark Sky Park</em>. A saved location\'s name can\'t be changed.',
            target: '#manage-location-name',
            position: 'right',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'location-overview',
            type: 'modal',
            title: 'Important Parameters',
            body: 'The remaining values drive all rise/set and visibility calculations so it is very important that these are as accurate as possible.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'location-timezone',
            type: 'callout',
            title: 'Time Zone',
            body: 'Enter the location\'s time zone, such as America/New_York or Europe/Madrid; start typing to pick it from the list. Astryx works out the UTC offset and daylight saving dates from it.',
            target: '#manage-time-zone',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'location-bortle',
            type: 'callout',
            title: 'Bortle Scale',
            body: 'The Bortle scale rates sky darkness from 1 (darkest) to 9 (inner city). This value is used in daily visibility and target scoring.<br><br>If you do not know the Bortle value for your location, create your location and use the <strong>Light Pollution</strong> link in <strong>Utilities >> Sky Conditions</strong> to identify your Bortle value. You can then edit your location to update it. ',
            target: '#manage-bortle-dropdown',
            position: 'left',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'location-coords',
            type: 'callout',
            title: 'Coordinates & Elevation',
            body: 'Enter the latitude and longitude in decimal degrees (south and west are negative), and the elevation in meters.',
            target: '#manage-longitude',
            position: 'bottom',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'location-horizon',
            type: 'callout',
            title: 'Horizon Profile',
            body: 'Optionally enter a custom horizon profile — one point per line as <em>Azimuth Elevation</em> in integer degrees. This lets Astryx account for obstructions like trees or buildings when computing visibility windows.',
            target: '#manage-horizon',
            position: 'top',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'location-actions',
            type: 'callout',
            title: 'Save, Clear and Delete',
            body: '<strong>Save Location</strong> saves the form and clears it, ready for another location. <strong>Clear</strong> empties the form to start a new location. <strong>Delete</strong> removes the location you picked; one used by imaging sessions can\'t be deleted.',
            target: '.location-actions',
            position: 'top',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'location-close',
            type: 'callout',
            title: 'Close Observer Locations',
            body: 'Close the <strong>Manage Locations</strong> dialog.',
            target: '#modal-close',
            position: 'left',
            waitFor: 'click',
            highlight: true
        },

        // --- Database Operations ---
        {
            id: 'database-ops-intro',
            type: 'modal',
            title: 'Target Database Operations',
            body: 'The remaining three Admin Tools manage the target database itself: importing new data, checking for updates, and clearing targets when needed.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'admin-submenu-2',
            type: 'callout',
            title: 'Database Operations',
            body: 'Open the system menu (≡) and expand <strong>Admin Tools</strong> again. The bottom two items — <strong>Reload Target Database</strong> and <strong>Check for Target Updates</strong> — manage the target database.',
            target: null,
            position: 'center',
            width: '450px',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'reload-target-database',
            type: 'modal',
            title: 'Reload Target Database',
            body: '<strong>Reload Target Database</strong> replaces every target with a fresh copy of the newest target database, then restarts Astryx and recalculates Best Months for your locations. Use it if the targets ever look wrong. Your locations, equipment, Pinned Targets, To Do List and Imaging Log are kept. You will be asked to confirm first.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'check-updates',
            type: 'modal',
            title: 'Check for Target Updates',
            body: '<strong>Check for Target Updates</strong> compares your current database version against the latest available update. Use this periodically to see if a newer database is available. If it is available, it will be automagically installed.<br><br>The desktop app also checks <em>astryx.tools</em> when it starts, and asks before updating.<br><br>Note that database updates will be very rare.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        // --- Complete ---
        {
            id: 'complete',
            type: 'modal',
            title: 'Admin Tools Complete',
            body: 'You now know how to configure your equipment and locations, compute best months for your observing sites, and keep your target database up to date. Next comes Backup & Restore, so none of it is lost.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        }
    ]
};
