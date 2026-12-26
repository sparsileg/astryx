/**
 * tutorial-sequence-planner.js
 * "Sequence Planner" tutorial definition.
 * Covers: navigating to the view, session settings (date, start time,
 * location, min altitude, horizon), overhead settings (autofocus, flip,
 * calibration, between subs), collapsible sections, target allocation
 * (exposure time, sliders, arrows to reorder), Reset & Optimize, the
 * timeline visualization, the Imaging Plan results, and warnings.
 *
 * Modal  — use when there's no specific element to point at
 * Callout — use when pointing at a specific element in the current DOM
 */

const TUTORIAL_SEQUENCE_PLANNER = {
    id: 'sequence-planner',
    title: 'Sequence Planner',
    nextTutorial: 'imaging-projects',
    steps: [

        // --- Introduction ---
        {
            id: 'welcome',
            type: 'modal',
            title: 'Sequence Planner',
            body: 'The plan looks full on screen, but the night spends time on more than exposures. This tutorial walks you through the Sequence Planner — the tool that turns your list of pinned targets into a concrete imaging schedule for a specific night.<br><br>It calculates when each target is visible, divides the available imaging time among them, accounts for autofocus runs and meridian flips, and produces a timeline and written plan you can take to the telescope. It takes about 10 minutes.<br><br>To more fully understand the benefits of Sequence Planner, we encourage you to Pin two or three targets that are visible at the same time before you start the tutorial.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'open-seqplan',
            type: 'callout',
            title: 'Open Sequence Planner',
            body: 'Click <strong>Sequence Planner</strong> in the left navigation panel to open the view.',
            target: '#sidebar-sequence-planner',
            position: 'right',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'overview',
            type: 'modal',
            title: 'How the Sequence Planner Works',
            body: 'The Sequence Planner works in three steps:<br><br>1. You configure the <strong>Session Settings</strong> — date, location, start time, and visibility constraints.<br><br>2. You set the <strong>Overhead Settings</strong> — autofocus intervals, meridian flip parameters, calibration time, and frames per dither.<br><br>3. The planner calculates each target\'s available imaging window, divides time among them using the <strong>Target Allocation</strong> controls, and produces a <strong>Timeline</strong> and <strong>Imaging Plan</strong> you can follow at the telescope.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'session-settings-card',
            type: 'callout',
            title: 'Session Settings',
            body: 'The Session Settings card contains everything that defines the boundaries of your imaging session — when it starts, where you are observing from, and how high a target must be before you will image it.<br><br>Click the header to collapse or expand this card once you have your settings configured.',
            target: '#seqplan-session-settings',
            position: 'bottom',
            scrollTo: true,
            width: '400px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'date',
            type: 'callout',
            title: 'Observation Date',
            body: 'Set the date of your imaging session. The planner uses this to calculate dusk and dawn times, meridian transit times, and target rise and set times for your location.',
            target: '#seq-plan-date',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'start-time',
            type: 'callout',
            title: 'Session Start Time',
            body: '<strong>Dusk</strong> starts the session at the end of astronomical twilight — the earliest time imaging is practical. <strong>Custom</strong> lets you enter your own start time, for example if you cannot be at your site until midnight. It can be up to an hour before dusk; Astryx warns you when it is.',
            target: '#seq-plan-start-time-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'location',
            type: 'callout',
            title: 'Location',
            body: 'Select the observation site you will be imaging from. The planner uses your location\'s latitude, longitude, elevation, and horizon profile for all calculations. Locations are managed under ⚙ → Locations.',
            target: '#seq-plan-location-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'min-altitude',
            type: 'callout',
            title: 'Minimum Altitude',
            body: 'The minimum elevation above the horizon a target must reach before the planner will schedule imaging time for it. Targets below this threshold are still tracked but excluded from the active imaging window.<br><br>Higher values restrict imaging to times when targets are through less atmosphere, improving image quality but shortening available windows.',
            target: '#seq-plan-min-altitude-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },

        // --- Overhead Settings ---
        {
            id: 'overhead-intro',
            type: 'callout',
            title: 'Overhead Settings',
            body: 'Below the session settings is the overhead configuration — the time costs that reduce your net imaging time each night. These include autofocus runs, meridian flips, calibration for guiding, and dithering. The planner subtracts these from the available window when calculating how many exposures you can collect.',
            target: '#seqplan-overhead-settings',
            position: 'bottom',
            width: '420px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'autofocus',
            type: 'callout',
            title: 'Autofocus',
            body: 'When enabled, the planner schedules periodic autofocus runs throughout the session. If enabled, autofocus is always assumed at the start of each new target and after a meridian flip, as well as the scheduled intervals.<br><br><strong>AF Interval</strong> — the interval between autofocus events in minutes<br><br><strong>AF Duration</strong> — how many minutes each autofocus routine takes. This time is subtracted from imaging time.',
            target: '.seq-plan-overhead-row-1',
            position: 'bottom',
            width: '420px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'meridian-flip',
            type: 'callout',
            title: 'Meridian Flip',
            body: 'When a target crosses the meridian on an equatorial mount, the mount must flip to keep tracking. The planner models this automatically.<br><br><strong>Flip Pause</strong> — how long imaging stops before the flip.<br><br><strong>Flip Duration</strong> — time the flip and re-centering takes.<br><br><strong>Flip Offset</strong> — how many minutes after the target crosses the meridian the flip starts. Match your capture software. Combined, these define the total time lost around a meridian crossing.',
            target: '.seq-plan-overhead-row-2',
            position: 'bottom',
            width: '440px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'calibration',
            type: 'callout',
            title: 'Guide Calibration and Frames per Dither',
            body: '<strong>Guide Calibration</strong> — The duration in minutes for guide calibration. Guide Calibration is assumed to run after moving to a new target (including the first) and after each meridian flip.<br><br><strong>Frames per Dither</strong> — How many exposures to take between dither events. Set to 0 to disable dithering entirely. The sub gap and dither duration used for timing calculations are learned automatically each time you analyze a session log.',
            target: '.seq-plan-overhead-row-3',
            position: 'bottom',
            width: '420px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'target-allocation-intro',
            type: 'callout',
            title: 'Target Allocation',
            body: 'The planner builds the best plan it can as soon as it opens, and the Target Allocation card shows it. It has one row per pinned target and lets you control how imaging time is divided among all the targets.',
            target: '#seqplan-target-allocation',
            position: 'top',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'exposure-time',
            type: 'callout',
            title: 'Exposure Time',
            body: 'Each target row has an exposure time field in seconds. This is the length of a single sub-frame for that target.<br><br>Changing the exposure time recalculates how many exposures fit within the allocated window — a longer exposure means fewer frames but more signal per frame. The planner updates the timeline and results as you type.',
            target: '#seqplan-target-allocation',
            position: 'top',
            width: '400px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'sliders',
            type: 'callout',
            title: 'Time Allocation Sliders',
            body: 'Each target has a slider that controls what percentage of the total session time is allocated to it. Moving a slider takes time from, or gives time to, the targets after it, split evenly among them; the targets before it keep their share.<br><br>The last target\'s slider can take whatever time the targets before it leave, and no more, because the session ends when that target sets, or at dawn.<br><br>The allocation display shows the percentage, the number of exposures, and the exposure length for each target. The total image count across all targets is shown at the bottom of the card. Adjust sliders to prioritise targets you most want to image, or to account for targets with shorter available windows.',
            target: '#seqplan-target-allocation',
            position: 'top',
            width: '400px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'drag-reorder',
            type: 'callout',
            title: 'Reordering Targets',
            body: `Use the <strong>up</strong> and <strong>down</strong> arrow buttons on the left of each row to change the imaging order. With up to ${APP_CONFIG.SEQ_PLAN_MAX_REORDER_TARGETS} targets the planner tries every order; with more it images whichever target will be lost soonest next.<br><br>You can override the order with the arrows. The timeline and Imaging Plan update to reflect the new sequence, and the night's start and end move to suit the new first and last targets.`,
            target: '.seq-plan-move-buttons',
            position: 'right',
            width: '400px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'reset-optimize',
            type: 'callout',
            title: 'Reset & Optimize',
            body: `Click <strong>Reset & Optimize</strong> to generate or regenerate the plan. The planner tries different target orders and time splits, and keeps the plan that ranks best on:<br><br>1. <strong>Minimum integration</strong> — as many targets as possible get at least ${APP_CONFIG.SEQ_PLAN_MIN_INTEGRATION_MINUTES} minutes of usable integration, about what dithering needs to pay off<br>2. <strong>Least wasted time</strong> — the most total integration while each target is above the minimum altitude and horizon, with the least lost to meridian flips and handovers<br>3. <strong>Balance</strong> — integration spread as evenly as possible across targets<br><br>A new plan is built the first time the planner opens and when you change the Date, Start, Location, Min Alt, or Pinned Targets; coming back from another view keeps the plan as you left it. Other settings only recalculate the exposure counts, so your slider and order adjustments stay until you press this button. Your exposure times are kept when you press it.`,
            target: '#seq-plan-reset-btn',
            position: 'left',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'timeline',
            type: 'callout',
            title: 'Timeline',
            body: 'The Timeline shows the night as a horizontal bar from the start of the plan to its end, which is when the last target sets or dawn arrives. Each target is represented by a colored band showing its allocated imaging window. Gaps between bands represent overhead time — autofocus, meridian flips, and target transitions.<br><br>The timeline updates in real time as you adjust sliders, change exposure times, or reorder targets, giving you immediate visual feedback on how the night is structured.<br><br>Scroll down to see the Imaging Plan before clicking Next.',
            target: '#seq-plan-timeline',
            position: 'top',
            scrollTo: true,
            width: '450px',
            waitFor: 'next',
            highlight: 'flash'
        },
        {
            id: 'warnings',
            type: 'callout',
            title: 'Warnings',
            body: 'The Imaging Plan flags two types of constraint violations with a ⚠ warning, and the Timeline hatches the same time:<br><br><strong>Altitude constraint</strong> — part of a target\'s allocated window falls outside the time it is above the minimum altitude. This can happen when a target rises late or sets early relative to its allocated slot, or when a target near the celestial pole dips low in the middle of a long night.<br><br><strong>Horizon constraint</strong> — part of the window is blocked by the custom horizon profile at your location.<br><br>No exposures are planned while a target can\'t be seen. Both warnings show the affected time period so you can decide whether to adjust the allocation, reorder targets, or accept the constraint. Short violations of a few minutes are often ignorable; longer ones may warrant adjusting the plan.',
            target: '#seq-plan-timeline',
            position: 'top',
            width: '500px',
            waitFor: 'next',
            highlight: 'flash'
        },
        {
            id: 'imaging-plan',
            type: 'callout',
            title: 'Imaging Plan',
            body: 'The Imaging Plan summarises the full session. For each target it shows the start and end time, total imaging duration, and the number of exposures at the selected duration.<br><br>Click a target designator to open its detail view with full sequencing information for the night.',
            target: '#seq-plan-results',
            position: 'top',
            scrollTo: true,
            width: '420px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'asteroids',
            type: 'callout',
            title: 'Asteroids',
            body: 'In the desktop app, <strong>Check for asteroids</strong> lists the asteroids that will be in the field while each target is imaged, with the telescope, sensor and camera angle set in the Viewfinder. Click one to see its track there, and where to look when you blink your first and last subs. <strong>Make current target</strong>, beside it, lets you follow it through the nights in the Viewfinder.<br><br>The first check downloads the orbits from JPL, about 115 MB; after that it works offline. The web app shows a note here instead.',
            target: '#seq-plan-asteroids',
            position: 'top',
            scrollTo: true,
            width: '420px',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'workflow',
            type: 'modal',
            title: 'Typical Planning Workflow',
            body: 'A typical Sequence Planner session before an imaging night:<br><br>1. Pin your targets for the night using Target Selection or the Target Optimizer<br>2. Open Sequence Planner and set the date, location, and start time<br>3. Confirm overhead settings match your equipment setup<br>4. Look over the plan the planner built; click <strong>Reset & Optimize</strong> to start over<br>5. Review the Timeline — check that all targets have reasonable windows<br>6. Adjust exposure times and sliders to prioritise your most important targets<br>7. Check the Imaging Plan for any warnings and adjust if needed<br>8. Note the start time and sequence for each target<br><br>The plan gives you a clear, tested schedule so you arrive at your session knowing exactly what to image and when.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'complete',
            type: 'modal',
            title: 'Sequence Planner Complete',
            body: 'You can now configure a session, set overhead parameters, generate and adjust a plan, read the timeline, and interpret the Imaging Plan and its warnings.<br><br>Use it together with the <strong>Target Optimizer</strong> to choose the best targets for the night, and <strong>Daily Visibility</strong> to verify conditions before committing to your plan.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        }
    ]
};
