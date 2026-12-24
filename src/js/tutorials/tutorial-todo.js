/**
 * tutorial-todo.js
 * "To Do List" tutorial definition.
 * Covers: adding targets, the five sort views (Rise Time, Type, Best Month, Year's Best, Planets' Year),
 * the Rise Time chart, and removing targets.
 *
 * Modal — use when there's no specific element to point at (introductions,
 * transitions, instructions to navigate somewhere)
 * Callout — use when you can point at a specific element in the current DOM
 */

const TUTORIAL_TODO = {
    id: 'todo',
    title: 'To Do List',
    nextTutorial: 'yearly-observability',
    steps: [
        {
            id: 'welcome',
            type: 'modal',
            title: 'The To Do List',
            body: 'Your To Do List keeps growing. The To Do List is your personal queue of targets you intend to image. This tutorial walks you through adding targets, the five sort views, and how each one can help you plan your imaging sessions. It takes about 4 minutes.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'open-todo',
            type: 'callout',
            title: 'Open the To Do List',
            body: 'Click <strong>To Do List</strong> in the left navigation panel.',
            target: '#sidebar-to-do-list',
            position: 'right',
            waitFor: 'click',
            highlight: true
        },
        {
            id: 'adding-targets',
            type: 'modal',
            title: 'Adding Targets',
            body: 'Targets are added to the To Do List from the Target Details window, which opens when you click a target: a result in <strong>Target Selection</strong>, a pinned target, or the Current Target. Click <strong>Add to To Do List</strong> there. The button toggles — click it again to remove the target from the list.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        },

        // --- Sort control ---
        {
            id: 'date-control',
            type: 'callout',
            title: 'Date',
            body: 'The <strong>Date</strong> box sets the night the To Do List is worked out for. It starts at tonight each time you open the view. Rise times, the Observable groups, and the charts are for this night, and <strong>Best Month</strong> starts its list at the month before this date. Type a date, click 📅 to pick one, or use the arrows: ◀ and ▶ move one day, ◀◀ and ▶▶ move a week.',
            target: '.todo-date-stepper',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'sort-control',
            type: 'callout',
            title: 'Sort Options',
            body: 'The <strong>Sort by</strong> dropdown controls how your targets are grouped and ordered. There are five views: <strong>Rise Time</strong>, <strong>Type</strong>, <strong>Best Month</strong>, <strong>Year\'s Best</strong>, and <strong>Planets\' Year</strong>. Each serves a different planning purpose. <strong>Year\'s Best</strong> charts every target\'s year month by month, and <strong>Planets\' Year</strong> does the same for every planet and minor planet, whether it is on your list or not.',
            target: '#todo-sort-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },

        // --- By Type ---
        {
            id: 'sort-by-type-intro',
            type: 'callout',
            title: 'Sort by Type',
            body: 'Select <strong>Type</strong> from the Sort by dropdown. Click Next when the view has updated.',
            target: '#todo-sort-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'sort-by-type',
            type: 'callout',
            title: 'Grouped by Object Type',
            body: 'In this view, targets are grouped by object type — Galaxies, Nebulae, Clusters, and so on — and sorted within each group by best imaging month. This is useful when you want to focus a session on a particular category of object, or when you are building a themed imaging program.<br><br>Each target displays a small circle icon indicating its imaging status: an empty circle means no sessions exist, a half-filled circle means an active project exists in the Imaging Log, and a filled circle means the project is complete.<br><br>When you click on the target designator or common name, you will jump to the Detail view for that object and it becomes the <strong>Current Target</strong> so you can run various analysis tools on it.',
            target: '#todo-sort-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: false
        },

        // --- By Best Month ---
        {
            id: 'sort-by-month-intro',
            type: 'callout',
            title: 'Sort by Best Month',
            body: 'Select <strong>Best Month</strong> from the Sort by dropdown. Click Next when the view has updated.',
            target: '#todo-sort-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: false
        },
        {
            id: 'sort-by-month',
            type: 'callout',
            title: 'Grouped by Best Month',
            body: 'Here targets are grouped by their best calendar month for imaging from your current location, starting with the month before the one in the Date box.<br><br>Use this view for long-range planning — for example, identifying which targets you should prioritize over the next few months before they become less favorable.<br><br>Targets without Best Month data appear in a <em>No Best Month Data</em> group at the bottom.',
            target: '#todo-container',
            position: 'right',
            waitFor: 'next',
            highlight: 'flash'
        },

        // --- By Rise Time ---
        {
            id: 'sort-by-rise-intro',
            type: 'callout',
            title: 'Sort by Rise Time',
            body: 'Select <strong>Rise Time</strong> from the Sort by dropdown. Click Next when the view has updated.',
            target: '#todo-sort-dropdown',
            position: 'bottom',
            waitFor: 'next',
            highlight: true
        },
        {
            id: 'sort-by-rise',
            type: 'callout',
            title: 'Observable Targets',
            body: 'Rise Time view splits your list into <strong>Observable</strong> and <strong>Not Observable</strong>, ordered by rise time for the night in the Date box and your selected location. This is your go-to view on an imaging night — it shows exactly which targets are accessible and in what order they become available.<br><br>Note that pinned targets on the <strong>To Do List</strong> are marked with 📌 and shaded a different color, and that a small page beside a name marks a target with an imaging note.',
            target: '#todo-container',
            position: 'right',
            waitFor: 'next',
            highlight: 'flash'
        },
        {
            id: 'rise-time-toggle',
            type: 'callout',
            title: 'List and Chart Views',
            body: 'The button at the top switches between <strong>Chart</strong> and <strong>List</strong> in all five sort views. For Rise Time, Type, and Best Month, the chart is a Gantt-style visibility timeline of observable targets across the night, grouped by your sort selection. For Year\'s Best and Planets\' Year, it has a column for each month.<br><br>Each bar also shows an <strong>altitude curve</strong> — a graph of the target\'s altitude across the night on a fixed 0–90° scale, so the curves are comparable across targets. The higher the curve sits within the bar, the higher the target is in the sky at that moment. The red line down every row is <strong>midnight</strong>, so you can see whether a target peaks before or after it. The thin lines mark every 2 hours either side of midnight, with their times at the top.<br><br>Click any bar to select that target and open its detail view.<br><br>If the button says <strong>List</strong>, click it to show the list, then click Next.',
            target: '#toggle-rise-chart',
            position: 'bottom',
            scrollTo: true,
            waitFor: 'next',
            highlight: true
        },

        // --- Removing targets ---
        {
            id: 'removing-targets',
            type: 'callout',
            title: 'Removing Targets',
            body: 'In the <strong>List</strong> view, each target has a <strong>Remove</strong> button to remove it from the list. In the <strong>Chart</strong> view, click a target\'s bar to open its Target Details and click <strong>Remove from To Do List</strong> there.',
            target: '.btn-remove-todo',
            position: 'right',
            waitFor: 'next',
            highlight: 'flash'
        },

        // --- Complete ---
        {
            id: 'complete',
            type: 'modal',
            title: 'To Do List Complete',
            body: 'You now know how to build and manage your imaging queue, and how to use each sort view for planning. Use <strong>Type</strong> to browse by category, <strong>Best Month</strong> for long-range planning, <strong>Rise Time</strong> on the night you image, <strong>Year\'s Best</strong> to see each target\'s whole year, and <strong>Planets\' Year</strong> for the planets and minor planets.',
            target: null,
            position: 'center',
            waitFor: 'next',
            highlight: false
        }
    ]
};
