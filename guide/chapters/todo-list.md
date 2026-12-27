# To Do List

::: {.note title="At a glance"}
Every imager collects targets for someday: the galaxy from someone else's
image, the nebula that's behind the house all spring. The **To Do List** is
that shortlist. It shows which of them you can image on a night and when each one is up,
sorts them by type or by the month they're best placed, or charts each
one's year month by month. It charts the planets' and minor planets' year
too. Click a target to make it the Current Target.
:::

## What You'll See

Open **To Do List** in the sidebar. At the top of the view are three
controls:

- **Date:** the night the list is worked out for. It starts at tonight
  each time you open the view. Every sort uses it: Rise Time and the charts
  show this night, and Best Month, Year's Best and Planets' Year start at
  the month before this date.
  Type a date, click the calendar icon to pick one from a calendar, or use the arrows:
  ◀ and ▶ move one day, ◀◀ and ▶▶ move a week. Hold an arrow down to
  keep moving. The ← and → keys move a day too, and with Shift a week,
  unless you're typing in a box.
- **Sort by:** chooses how the list is arranged: **Rise Time**, **Type**,
  **Best Month**, **Year's Best**, or **Planets' Year**. It starts at Rise
  Time.
- The button next to it switches between a chart and a plain list. It's
  labeled with the view it switches *to*: **List** while you're looking at
  the chart, **Chart** while you're looking at the list. The view starts as
  a chart.

If the list is empty, Astryx says so and points you to Target Selection.

::: {.shot id="todo-list-chart"}
To Do List sorted by Rise Time, chart view: the header with
the night's date, Minimum altitude, and dusk and dawn times, and a dozen bars,
one of them gold, with a pin before its name, for a pinned target. A red line
marks midnight in every row, and thin lines every 2 hours.
:::

## Adding and Removing Targets

You add targets from their Target Details window, which opens when you
click a target: a result in Target Selection, a name under **Pinned
Targets**, or the **Current Target** button (see [Finding
Targets](target-selection.md)). Click **Add to To Do List**.

Once the target is on the list, the button reads **Remove from To Do
List**. In the To Do List itself, the list view has a **Remove**
button on every row. In the chart, click a target's bar to open its
Target Details, then click **Remove from To Do List**.

## Rise Time

With **Rise Time**, Astryx works out the darkness on the night in the
**Date** box, at the location chosen in the sidebar, and splits your list
in two:

- **Observable** holds the targets that spend at least two unbroken
  hours above your minimum altitude, and clear of the location's horizon
  profile, between astronomical dusk and dawn.
  That applies to targets that never drop below your minimum altitude
  (circumpolar targets) too: on a night with under two hours of
  darkness, nothing is Observable.
- **Not Observable** holds the rest. A planet or a minor planet is timed
  where it is through the night, like any other target. A minor planet
  without its orbit (in the web app, or before the desktop app has fetched
  it) is listed here, with the reason in place of its times.

The minimum altitude here is the **Min Altitude** in Settings.

::: note
This is not the same test as the Visibility filter in Target Selection,
which looks at a whole month. A target can be in season by the Visibility
filter and still be Not Observable, or the reverse, on a night when
it's poorly placed.
:::

### The List

In the list view, each card shows its count, for example "Observable
(12)". Circumpolar targets come first, then the rest in the order
they rise. Each row shows:

- the imaging status circle (empty, half filled, or filled, as in Target
  Selection),
- a pin and a gold background behind the name if the target is pinned,
- the designation, type, and up to two common names, with a small page after
  the designation if the target has an imaging note: filled for yours,
  outlined when only Astryx has one. Click it to open the target's details,
- **Rise** and **Set**: the times the target climbs above and sinks below
  your minimum altitude, or the location's horizon profile where that's
  higher, in the location's local time. They match Daily Visibility with
  **Horizon** ticked. Circumpolar targets
  show "Circumpolar" for both. If the target is already above your minimum
  altitude at dusk, Rise is when it climbed above it that afternoon. If the
  target dips and comes back up during the night, Rise and Set are the
  longest part's, as in Daily Visibility and the Target Optimizer. "N/A"
  means the target never climbs above your minimum altitude that day.

### The Chart

The chart shows only the Observable targets. Its header gives
the night's date and your **Minimum altitude**, and stays in view when you
scroll down the rows, as it does for the Type and Best Month charts. The left edge of the chart is
astronomical dusk and the right edge is astronomical dawn, with their times
under **Dusk** and **Dawn** at the top. The red line down every row, labeled
**Midnight** at the top, is 00:00 on the clock at your location. Thin lines mark every 2 hours either side of it,
each with its time at the top. On some short summer nights at high latitudes
midnight isn't between dusk and dawn, and there's no red line.

At high latitudes near midsummer the Sun may never get 18° below the
horizon. On such a night the list works over the darkest window there is:
from nautical dusk to nautical dawn (the Sun 12° below), or from sunset to
sunrise when even that never comes. The times under **Dusk** and **Dawn** are then that window's, and the chart's header says which it is, such as "No astronomical darkness: using nautical dusk to dawn". Where the Sun doesn't set at
all, there's no night, and the list says so.

Each target gets a bar that runs from when it rises above your minimum
altitude to when it sets below it, cut off at dusk and dawn:

- A rise time at the left end of the bar means the target rises after dusk.
  A set time at the right end means it sets before dawn. No time means the
  bar runs to the edge of the night.
- The curve inside the bar is the target's altitude, from the horizon at
  the bottom of the bar to straight overhead at the top. It keeps the
  chart's time scale, so its peak is when the target is highest: before
  midnight if it's left of the red line, after midnight if it's right of it.
  A curve still climbing at the end of the bar peaks after dawn.
- A gold bar with 📌 before the name is a pinned target. In the Night
  theme the bars are dark red, a pinned one a browner red.
- The circle before the name is the imaging status.
- A small page by the name marks a target with an imaging note.

Click a bar to make that target the Current Target.

::: tip
Read the chart from left to right to plan a night: a bar ending early in
the evening is a target to start with, and one starting after midnight is a
target to finish with. The [Sequence Planner](sequence-planner.md) does
this ordering for your pinned targets.
:::

## Type and Best Month

The other two sorts group the whole list:

- **Type** makes one group per object type, such as Emission nebula or
  Galaxy, in alphabetical order. Within a group, targets are in order of
  their Best Month.
- **Best Month** makes one group per month, starting with the month before
  the one in the **Date** box, so the targets whose season is ending come
  first, then that month's, then the months ahead. Targets with no Best Month for your location are in
  **No Best Month Data** at the end. Typically that's because the target
  never rises high enough from that location to image, and often never
  rises above the horizon at all: a far-southern target seen from the
  north, for example. The Best Month is the one shown in a target's details
  in Target Selection.

The list view shows every target in your To Do List, with the number of
targets in each month. The chart view shows the same groups, but only the
targets that are Observable on the night in the Date box, so it can leave
out whole groups.

::: {.shot id="todo-list-month"}
To Do List sorted by Best Month, list view: cards for last month, this
month, and the next two months, with Remove buttons.
:::

## Year's Best

**Year's Best** shows the whole year for every target on your list, at the
location chosen in the sidebar. It needs a location: with none chosen, it
asks you to choose one.

### The Chart

The chart has a row for each target and a column for each month, starting
with the month before the one in the **Date** box. That month's name is in
bold. The month names stay in view when you scroll down the rows. Each month is shaded by the target's best night in it: the fuller the
color, the better placed the target is that night. The outlined month is
the target's Best Month. A blank month is one in which the target is
poorly placed, or never above its type's altitude in darkness at all.

The nights are scored as the Best Month is (see [Best Month
Calculation](appendix-best-months.md)): how close to the middle of the
night the target crosses the meridian, and how long it's high in
darkness. Your horizon profile and the Moon aren't taken into account.

Targets are in the order of their best night, from the month before the
**Date** onward. Read down the chart and the outlined months step through
the year: what's ending, what's best now, and what's coming into season.

Two cards under the chart list the targets it can't place:

- **Planets and minor planets** move against the stars, so they have no
  Best Month. Sort by Planets' Year to see theirs.
- **Never high enough** at your location: targets that never climb above
  their type's altitude in darkness, the same targets that have no Best
  Month.

Click a row to make that target the Current Target.

::: {.shot id="todo-list-year"}
To Do List sorted by Year's Best, chart view: a row for each target and a
column for each month, each month shaded by the target's best night in it,
the Best Month outlined, the outlines stepping down through the year.
:::

### The List

The list has a row for every target on your To Do List, in the same order:

- **Best Month:** the month of the target's best night.
- **Observable:** the run of months the target is observable, as in
  Target Selection and Yearly Observability.
- **Peak Alt:** the highest the target gets from the location.
- **In Season:** a ✓ when the month in the **Date** box falls in the
  Observable months.
- **Remove** takes the target off the To Do List.

Unlike the Best Month sort, the chart and the list both show every target,
whether it's Observable on the night in the **Date** box or not.

## Planets' Year

**Planets' Year** shows the next twelve months for every planet and minor
planet in the target database, whether it's on your To Do List or not. A
line at the top gives the months and the location, for example "Every
planet and minor planet, on your To Do List or not, Nov 2026 – Oct 2027, at
Home." It needs a location chosen in the sidebar.

Planets and minor planets move, so their best time isn't the same every
year. Planets' Year works out where each one is on every third night,
on the real dates, from the 1st of the month before the one in the
**Date** box.

The objects are in two groups, **Planets** and **Minor planets**, each in
the order of its best night.

### How Each Night Is Scored

- **Mars and the planets beyond it, and the minor planets,** are scored as
  a target's Best Month is, where the object is that night: how close to
  the middle of the night it crosses the meridian, and how long it's above
  the altitude in darkness, 20° for a planet and 30° for a minor planet. To
  that is added how close it comes to the Earth: a planet is bigger and a
  minor planet brighter when it's closer. Closeness counts for most with
  Mars and the minor planets, and hardly at all with Uranus and Neptune.
  Their best nights fall near opposition, when they're opposite the Sun in
  the sky.
- **Mercury and Venus** never get far from the Sun, so they're never up in
  a dark sky. They're scored by how high they are in twilight, when the Sun
  is 6° below the horizon, in the evening or the morning, whichever is
  higher. A night when they're under 5° up scores nothing. Their best
  nights fall near their greatest elongations, when they're farthest from
  the Sun.

See [Best Month Calculation](appendix-best-months.md) for the numbers.

### The Chart

The chart has a row for each object and a column for each month, as Year's
Best has. Each month is shaded by the object's best night in it, and the
outlined month holds its best night of the twelve months. The month names
stay in view here too. Click a row to
make that object the Current Target.

An object that's never placed well enough says so in place of its months:
"Never above 30° in the dark in these months" (Pluto from a mid-northern
location, for example), or for Mercury and Venus "Never 5° up at dusk or
dawn in these months."

::: {.shot id="todo-list-planets"}
To Do List sorted by Planets' Year, chart view: the line naming the months
and the location, then the Planets group, each planet's months shaded and
its best month outlined, and the Minor planets group, which in the web app
is one line naming the minor planets with no orbit.
:::

### The List

The list gives each object's:

- **Best Night:** its best night in the twelve months.
- **Seen:** for Mars outward and the minor planets, the hours it's above
  the altitude in darkness that night, such as "6.4 h up in the dark". For
  Mercury and Venus, whether it's an evening or a morning object and how
  high it is, such as "Evening, 13° up at dusk".
- **Distance:** how far it is from the Earth that night, in astronomical
  units (AU). One AU is the distance from the Earth to the Sun.

### Minor Planets Without an Orbit

A minor planet's position comes from its orbit, from the Minor Planet
Center. The desktop app fetches an orbit when it has none or the one it has
is a week old, then works the year out again with it. Minor planets with
no orbit yet are listed in one line under their group, with the reason and
their names, such as "Fetching the orbit…" while the app fetches them. The
web app can't fetch orbits yet, so it lists every minor planet that way and
charts only the planets.

::: tip
Planets' Year doesn't need the planets on your To Do List. Use it to see
when Mars, Jupiter, or a bright minor planet is worth planning for, then
click its row and open Yearly Observability or Daily Visibility for the
nights around it.
:::

## Clicking a Target

Click a target's name in the list, or its bar or row in a chart, and
Astryx:

- makes it the Current Target, so Daily Visibility, Yearly Observability,
  and the Viewfinder show it, and
- opens its Target Details window, with the target's designations, size,
  coordinates, and observability.

Close the details window and open **Daily Visibility** to check the night
for that target.

## Tips

::: tip
Use the To Do List as the [Target Optimizer](target-optimizer.md)'s source. Choose **To Do List**
in the Target Optimizer's source list: it ranks
everything on your list for the night you choose, without filtering the
whole database again.
:::

::: tip
In Target Selection, set **Data to search** to **To Do List** to search or
filter only your To Do List, for example to see which of your saved targets
are galaxies over 10′.
:::

::: why
Your To Do List keeps growing. The To Do List is for someday; Pinned Targets are for tonight. Keep the To
Do List long and the pinned list short. The Sequence Planner builds its plan
from your pinned targets only.
:::

## Related

- [Finding Targets](target-selection.md): searching, filtering, and adding
  targets.
- [Your First Night](first-night.md): from a list of targets to a plan for
  tonight.
- [Target Optimizer](target-optimizer.md): ranking your list for a night.
- [Getting Started](getting-started.md): the Min Altitude setting.
- [Best Month Calculation](appendix-best-months.md): how each target's Best Month is
  worked out, and how Planets' Year scores the planets.
