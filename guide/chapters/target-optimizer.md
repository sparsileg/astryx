# Target Optimizer

::: {.note title="At a glance"}
You have one clear night and a list of fifty targets you'd like to image.
Which ones suit tonight? The **Target Optimizer** takes a list of targets, your To Do List or the
results of a filter, and ranks them for one night: how long each is up, how
high it climbs, whether it's best in the middle of the night, and how much
the Moon gets in the way. It can also suggest two or three targets that
share the night well.
:::

## What You'll See

Open **Target Optimizer** in the sidebar. The **Optimizer Settings** card at
the top holds the controls. The results appear below it, in the
**Suggested Targets** card, and update whenever you change the Date, Start,
or Source; there's no button to press.

::: {.shot id="target-optimizer-overview"}
The Target Optimizer with results: the Optimizer Settings card, the
summary line, and the first three result cards.
:::

## The Settings

| Control | What it does |
|:------------|:--------------------------------------------------------|
| Date | The night to plan: the evening of this date and the morning after. It starts at tonight; before noon, that's the night you're in. |
| Start | **Dusk** starts the night at astronomical dusk. **Custom** shows a time field for your own start, for example if you can't be at the telescope until 23:00. It starts out at dusk; type the time as 24-hour HH:MM (2300 works too). |
| Source | The targets to rank: **To Do List**, or **Filter Targets**, the targets you sent from Target Selection. Minor planets and planets are left out: their positions change from night to night. |
| Filter | The filter you'll image through. **Broadband** (the default) covers luminance, R, G, B, light-pollution and UV/IR cut filters, and no filter. **Narrowband** covers Hα, [O III], [S II] and dual-band filters. See Broadband or Narrowband below. |

The night always ends at astronomical dawn. The Optimizer uses the location
chosen in the sidebar and the Min Altitude from Settings.

When you come back to the Optimizer, it shows the results as you left
them, with any cards you removed still gone. If something it ranked with
has changed since, it ranks the targets again (see Coming Back to the
Results below).

A Custom time is in your location's local time. It can be up to 60
minutes before dusk; Astryx uses it as you typed it and warns you it's
before dusk. Later times, such as 01:00, mean that time after midnight. A
time more than 60 minutes before dusk or after dawn can't be used, so
Astryx says so and starts at dusk. On the night the clocks change, a time is read
as the clock shows it then: 03:00 after the clocks go back is 03:00 on
the new time, a time in the repeated hour is its first reading, and a
time the clocks skip can't be used.

### Broadband or Narrowband

A narrowband filter blocks most of the moonlight and passes nearly all of
the light of a nebula that glows in its line. With **Filter** set to
**Narrowband**, the Moon takes less off these types of target, 40% of what
it takes off in broadband:

- emission nebulae,
- planetary nebulae,
- supernova remnants, and
- clusters with an emission nebula.

Every other type is scored as in broadband, whatever you choose. Galaxies,
star clusters, with or without a reflection nebula, and reflection nebulae
shine in all colors, so the filter dims them along with the moonlight.

The 40% is a rule of thumb, not a measurement. [O III] suffers more from the
Moon than Hα, so on a bright night choose Hα first.

Astryx remembers the choice, and [Yearly
Observability](yearly-observability.md) uses the same one.

### Sending Targets from a Filter

**Filter Targets** is grayed out and reads "Filter Targets (none loaded)"
until you send it a list. To send one:

1. In **Target Selection**, set the filters (see [Finding
   Targets](target-selection.md)).
2. In the Results card, click **Send to Optimizer**. Astryx sends every
   result, not just the ones on screen, and says how many it sent.
3. Open **Target Optimizer**.
4. Under **Source**, choose **Filter Targets**. It now shows the count, for
   example "Filter Targets (240 targets)".

The list stays until you send another one or close Astryx.

## The Results

A long list, such as a few thousand targets sent from a filter, takes a
moment to rank; a line shows how many have been checked so far. Changing
the date or a setting meanwhile starts again with the new one.

The line at the top of the **Suggested Targets** card says how many targets
are shown out of how many were checked, and why the rest were left out:

| Reason | What it means |
|:------------------------------------|:------------------------------------------|
| never rises above minimum altitude | The target stays below your Min Altitude all night. |
| window too short | The target is never above your Min Altitude and horizon for an hour at a stretch. |
| below top 37 | The target qualified, but only the 37 best are shown. |

Once you remove cards with **✕**, the line also says how many you removed,
for example "Scored the top 37 of 210 targets; 2 removed". When the
source holds planets or minor planets, it says how many were left out.

### A Result Card

The cards are ranked by **Composite Score**, best first. Each card has:

- The target's designation, common name, type, and **Min/Max Size**, in
  arcminutes.
- **Window**: when the target is above your Min Altitude and the horizon
  profile during the night, and for how many hours. If that comes in more
  than one part, it's the longest.
- **Peak**: the highest it gets during the window, and when.
- **Moon**: how close the Moon comes to the target, in degrees, during
  the window, whether the Moon is up or not. It isn't what's scored: the
  **Moon** score below also takes in whether the Moon is up and how bright
  it is.
- **Also up**, with the times of each other part, if the target dips below
  your Min Altitude or behind the horizon profile and comes back up during
  the night. Only the Window counts in the scores.
- Four scores from 0 to 100, **Window**, **Altitude**, **Centering**, and
  **Moon**, and the **Composite Score** that combines them.
- On the right, after a line, any Imaging Log project you already have for
  the target, one line each:
  `Existing Project (Completed) · 10/03/2026 – 11/28/2026 · Imaging: 7.0h`.
  The Optimizer still suggests targets you've imaged; this tells you so.
  A project counts if it names the target or one of the target's other
  designations (an NGC 1976 project shows on M 42), whatever its status;
  **(Completed)** appears only for a Completed project. The dates are the
  first and last session's, and **Imaging** is the sub length times the
  Used exposures, or the Original exposures for a session whose Used is 0
  or blank, over all the project's sessions and filters (the project's own
  card counts Used only, so it can show less). A project with no
  sessions says **No imaging yet**. Click **Existing Project** to open the
  project in the Imaging Log.

| Score | What scores high |
|:-----------|:----------------------------------------------------------|
| Window | A long window. One hour scores 0; eight hours or more scores 100. |
| Altitude | A high peak. Peaking at your Min Altitude scores 0; straight overhead scores 100. |
| Centering | Crossing the meridian, its highest point, in the middle of the night. |
| Moon | A dark sky behind the target during the window: the Moon down, faint, or far away. A bright Moon costs something wherever it is, but less for a nebula with **Filter** set to **Narrowband**. |

The Composite Score weighs Window and Moon at 30% each, Altitude at 25%,
and Centering at 15%. [Target Optimizer Scoring](appendix-optimizer.md) gives the
formulas.

::: note
The Optimizer uses your Min Altitude and the location's horizon profile, so
a target behind your trees ranks lower or is left out. To see how much the
horizon costs a target, open it in **Daily Visibility** and turn
**Horizon** off and on.
:::

### What You Can Do with a Card

| Button | What it does |
|:-----------------|:--------------------------------------------------------|
| Daily Visibility | Makes the target the Current Target and opens Daily Visibility for the Optimizer's date, with your horizon profile on. |
| Pin | Adds the target to Pinned Targets, ready for the Sequence Planner. |
| ✕ | Removes the card from the results. Use it to drop targets you don't want before looking at Best Combinations. |

At high latitudes near midsummer the Sun may never get 18° below the
horizon. On such a night the Optimizer works over the darkest window there is:
from nautical dusk to nautical dawn (the Sun 12° below), or from sunset to
sunrise when even that never comes. The results summary then says which, such as "No astronomical darkness: using nautical dusk to dawn". Where the Sun doesn't set at
all, there's no night, and the Optimizer says so in place of results.

## Best Combinations

The Sequence Planner schedules targets one after another, so a long night
can hold two or three of them. Click **Best Combinations** at the
top of the results to see which ones share the night well. Click
**Individual Targets** to go back to the cards.

The combinations are built from the targets in the results, so anything you
removed with ✕ is left out. The combinations come in three lists, of up to
five each:
**Solo Targets**, **Pairs**, and **Triplets**. Each combination shows:

- **Coverage**: the hours from the earliest window's start to the latest
  window's end, out of the hours in the night.
- **Combo score**: how good the combination is. It counts both the targets'
  Composite Scores and the hours each one is the best placed, so it isn't a
  0-to-100 score. Scores compare across all three lists: a pair that
  scores more than the best solo target makes better use of the night.
- Each target's **Window**, **Peak**, and **Score**, and on the right its
  existing Imaging Log projects, as on a result card.

Each part of the night goes to whichever of the combination's targets is
highest then. So a pair that follows one another across the night scores
better than one that's up at the same time, and a pair of targets up at the
same hours scores no more than the better one alone.

Click **Replace Pinned Targets** to unpin all your Pinned Targets and pin
the combination's targets instead. Astryx asks first.

::: {.shot id="target-optimizer-combinations"}
Best Combinations: the Solo Targets, Pairs, and Triplets lists, with
Coverage, Combo score, and Replace Pinned Targets on each card.
:::

::: why
You have one night and several favorite targets. The best single target isn't always part of the best night. A target that
is up from dusk to dawn uses the whole night by itself, while two targets
that rise and set at different times can each get a good run at their best.
Best Combinations looks at the night as a whole.
:::

## Coming Back to the Results

The results stay while Astryx is open, so you can look at a target in Daily
Visibility or the Viewfinder and come back to them. The **Date**,
**Start**, and **Source** come back too, as they were when you ran the
Optimizer, and the card's **Daily Visibility** button always opens the
night the results are for. Change any of them for new results. If the
results were for tonight, the Date moves on with tonight: choose another
location, or come back the next evening, and it shows tonight there. A
date you picked yourself stays.

The Optimizer ranks the targets again, at once if it's open or when you
come back, when anything it ranked with changes: the location chosen in the
sidebar, the Min Altitude, the location's coordinates, time zone or horizon
profile in Manage Locations, the To Do List when it's the source, or the
target database. Cards you removed with **✕** come back, since the
targets were ranked again.

If there's nothing to rank, for example when your To Do List is empty or no
target clears your Min Altitude that night, the results area says why.

## Tips

::: tip
Your best target tonight may rank low because of the Moon. Run the Optimizer on your To Do List for the next few nights in turn. A
target that ranks low tonight because of the Moon may top the list next
week.
:::

::: tip
If you can only stay up part of the night, set **Start** to **Custom** with
the time you'll be ready. Targets that set early drop down the list.
:::

## Related

- [Your First Night](first-night.md): the Optimizer as part of planning a
  night.
- [Finding Targets](target-selection.md): building a list to send.
- [To Do List](todo-list.md): keeping a shortlist to rank.
- [Daily Visibility](daily-visibility.md): checking a result in detail.
- [Target Optimizer Scoring](appendix-optimizer.md): the formulas.
