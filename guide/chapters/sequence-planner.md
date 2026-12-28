# Sequence Planner

::: {.note title="At a glance"}
Imaging two or three targets in one night means sharing the dark hours
between them and working around the interruptions. The **Sequence Planner**
turns your Pinned Targets into a plan for one night: which target to image when, how many exposures each gets, and when
autofocus, guide calibration, and meridian flips will interrupt. It builds
the best plan it can as soon as it opens; you can then adjust it.
:::

## What You'll See

Open **Sequence Planner** in the sidebar. It plans the targets under
**Pinned Targets** (see [Introduction](introduction.md)); with none pinned,
Astryx says "No pinned targets. Please pin targets first." A pinned planet
or minor planet is planned where it is at each time of the night, seen from
the plan's location. A minor planet needs its orbit for that. While it's
fetched, and with no orbit (and in the web app, for now), it's left out:
a message names it and says why, and the Imaging Plan lists it, for example
"⚠ MP 1 • Not in the plan • Fetching the orbit…". The plan is made again
with it when its orbit arrives. When no plan can
be made, because nothing is pinned, the Sun doesn't set that night,
or no pinned target is high enough for long enough, the planner clears the
old plan and Target Allocation reads "No plan".

At high latitudes near midsummer the Sun may never get 18° below the
horizon. On such a night the planner works over the darkest window there is:
from nautical dusk to nautical dawn (the Sun 12° below), or from sunset to
sunrise when even that never comes. The plan's summary then says which, such as "No astronomical darkness: using nautical dusk to dawn". Where the Sun doesn't set at
all, there's no night, and the planner says so in place of a plan.

From top to bottom, the view has five cards:

- **Session Settings**: the night, the place, and how long your rig takes
  for autofocus, meridian flips, guide calibration, and dithering. Click
  the card's title to fold it away once it's set.
- **Target Allocation**: one row for each target, with its exposure length
  and its share of the night.
- **Timeline**: the night as a bar, with each target's turn and every
  interruption.
- **Imaging Plan**: when to start and stop each target, and how many
  exposures you'll get.
- **Asteroids**: the asteroids that will cross each target's field (desktop
  app only).

::: {.shot id="sequence-planner-overview"}
The Sequence Planner with three pinned targets: Session Settings, Target
Allocation with three rows, the Timeline, and the Imaging Plan.
:::

## Session Settings

### The Night

| Setting | What it does |
|:--------------|:--------------------------------------------------------|
| Date | The night to plan: the evening of this date and the morning after. It starts at tonight; before noon, that's the night you're in. |
| Start | **Dusk** starts at astronomical dusk. **Custom** shows a field for your own start, filled in with dusk; type the time as 24-hour HH:MM (2300 works too), in the location's local time. |
| Location | Where you'll image. It starts at the location chosen in the sidebar, and can be set to any of your locations. |
| Min Alt | The lowest altitude you'll image at. It starts at the Min Altitude in Settings; a different value is highlighted. Targets must also be above the location's horizon profile. |

A Custom time can be up to 60 minutes before dusk; Astryx uses it as you
typed it and warns you it's before dusk. Later times, such as 01:30, mean
that time after midnight. A time more than 60 minutes before dusk or after
dawn can't be used, so Astryx says so and starts at dusk. On the night the clocks change, a time is read
as the clock shows it then: 03:00 after the clocks go back is 03:00 on
the new time, a time in the repeated hour is its first reading, and a
time the clocks skip can't be used.

The plan never starts before the first target is above your minimum
altitude, and ends when the last target sets or at astronomical dawn,
whichever comes first.

### Overheads

The note in the card's title, "Autofocus is assumed for new targets and
after meridian flip", sums up the autofocus rule. The rest of the card
describes your rig. Astryx remembers these settings, so you set them once.

| Setting | What it does |
|:------------------|:--------------------------------------------------------|
| Autofocus | Untick it if you don't autofocus. |
| AF Interval | Minutes between autofocus runs on the same target: 0, 30, 60, 90, or 120. With 0, autofocus runs only when a target starts and after a meridian flip. |
| AF Duration | How long an autofocus run takes, in minutes. |
| Flip Pause | How long imaging stops before the meridian flip, in minutes. |
| Flip Duration | How long the flip itself takes, in minutes. |
| Flip Offset | How many minutes after the target crosses the meridian the flip starts. Match your capture software. |
| Guide Calibration | How long a guide calibration takes, in minutes. It runs when each target starts and after each flip. |
| Frames per Dither | How many exposures between dithers. Choose 0 if you don't dither; the label then reads "no dither". |

::: why
The plan looks full on screen, but the night spends time on more than exposures. Overheads add up. With a calibration and an autofocus at the start of each
target, an autofocus every 30 minutes, and a meridian flip, a three-target
night can lose most of an hour. A plan that ignores them promises
exposures you won't get.
:::

::: note
Before the Flip Pause begins, your capture software checks whether there's
time for another complete exposure. If there isn't, it stops and waits.
So every meridian flip costs an extra, random amount of time, anywhere from
nothing to one exposure length. Because it's random, Astryx can't plan for
it, and a target that flips may end up an exposure or so short.
:::

### Time Between Exposures

Your camera also needs a few seconds between exposures to save each one,
and a dither takes time to settle. There's no setting for these: Astryx
starts with 5 seconds between exposures and 25 seconds for each dither, and
improves both figures each time you analyze a session log in [Log Analysis](log-analysis.md).
The more logs you analyze, the closer the plan's exposure counts get to what
your rig really does.

## Target Allocation

Each row has:

- the up and down arrows at the left, to move the target earlier or later
  in the night,
- the target's name,
- the exposure length in seconds: the length you last typed for that
  target, or 300 for a target you haven't typed one for,
- a slider for the target's share of the night, and
- the result, for example "40% 36 × 300s": the share and the number of
  exposures.

**Total images** below the rows adds up the exposures.

Moving a slider takes time from, or gives time to, the targets after it,
split evenly among them; the targets before it keep their share. A slider
can't go above what the targets before it leave, so the shares never add up
to more than the night. Time no target has, for example after you lower the
last target's slider, is used first when another slider goes up. You can
also move a slider with the arrow keys once it has the focus.

**Reset & Optimize** throws away your changes to the order and the sliders
and builds the best plan again. Your exposure lengths stay.

::: note
Leaving the Sequence Planner and coming back shows the plan as you left
it, until Astryx is closed. Changing your Pinned Targets, or editing the
plan's location, builds a new plan. Astryx remembers the exposure length
you last typed for each target, so a new plan starts with those.
:::

### When the Plan Changes

| You change | What happens |
|:----------------------------------------------|:------------------------------------|
| Date, Start, Location, Min Alt, or the Pinned Targets | A new plan is built from the start. |
| Any other session setting | The exposure counts are worked out again; the order and shares stay. |
| An exposure length or a slider | The same. |
| The order, with the arrows | The same, and the night's start and end move to suit the new first and last targets. |

The plan updates a second after your last change.

## The Timeline

The timeline runs from the start of the plan to its end, with the hours
labeled below it. Each target's turn is a blue block with its name;
neighboring targets are in two shades of blue so you can tell where one
ends and the next begins. Inside each block:

- The white line is the target's altitude, from 0° at the bottom of the
  block to 90° at the top.
- Yellow ticks at the top mark autofocus runs.
- An orange mark with a small circle on top marks the target crossing the
  meridian.
- **Cal** above the block marks a guide calibration, and **Flip** above
  **Cal** marks a meridian flip.
- Red crosshatching marks time when the target is below your minimum
  altitude.
- Orange hatching marks time when the target is behind your horizon
  profile.

The legend below the timeline names each of these. These are the
default colors; the Night theme draws them all in shades of red.

::: {.shot id="sequence-planner-timeline"}
The Timeline for a two-target night: two shades of blue, the altitude
lines, autofocus ticks, a transit mark, and Cal and Flip labels.
:::

## The Imaging Plan

The first line gives the **Date**, the **Location**, and the **Session**:
the start and end times and the hours between them.

**Target Sequence** lists the targets in order. Each line gives the start
and end times, the minutes left for imaging once the overheads are taken
out, and the number and length of the exposures, for example "28 × 300s".
"Includes meridian flip" marks a target that flips during its turn.

Red lines under a target warn about time it can't be imaged:

- **Altitude constraint**: the target is below your minimum altitude. That
  can be in the middle of its turn too: a target near the celestial pole can
  sink low, pass under the pole, and climb again in one long night.
- **Horizon constraint**: the target is behind your horizon profile.

No exposures are planned or counted during that time.

Each comes with its start and end times and its length. Move the handover
with the sliders, or change the order, to shrink or remove them.

A target that can't get enough time for an exposure is left out and listed
at the bottom: "Not planned, not above the minimum altitude long enough
tonight for a sub".

### Session Detail

Click a target's name in the Target Sequence to see its turn event by
event: each **Calibration**, **Autofocus**, **Imaging**, and **Meridian
Flip**, with its start, end, and length. Click **Download PDF** to save the
list for the night.

## Asteroids

A point of light that moves from one sub to the next is usually an
asteroid. The **Asteroids** card lists the ones that will be in the field
while each target is imaged, so you can look for them, or tell what you
found. It's in the desktop app only; the web app shows a note.

1. Choose your telescope and sensor in the [Viewfinder](viewfinder.md). The
   card names the ones it uses.
2. Click **Check for asteroids**. The first time, it asks to download the
   orbits (see The Orbits below): click **Download orbits**.
3. Read each target's list: the asteroids in the frame first, then those
   just outside it, each brightest first. A plan near the ecliptic, the
   path the planets follow, often has several; far from it there are
   usually none.

| Column | What it says |
|:---------------|:--------------------------------------------|
| Asteroid | Its number and name, or its designation if it has none. A ⚠ marks one whose position is doubtful: so close to the Earth that it's approximate, or with an old orbit (see The Orbits below). Hold the pointer over it for why. |
| Magnitude | How bright it is that night. |
| Speed | How fast it moves against the stars, in arcseconds an hour. |
| In frame | "Yes", "Part of the time", or how far outside the frame it stays, e.g. "Outside by 4′". |
| From center | The closest it comes to the center of the field, in arcminutes. |
| In the field | "All the time", or the times it enters and leaves. |

The field is a circle that reaches the corners of the frame, so the list
holds however the camera is turned. **In frame** is for the frame itself, at
the camera angle last set in the Viewfinder; the line above the lists names
the angle. Turn the camera there, come back, and the column is worked out
again without a new check. It takes the frame to be centered on the
target's catalog position, so for a shot you center elsewhere it can differ.

Click an asteroid's name to open the Viewfinder on the target with the
asteroid's track over the frame (see [An Asteroid's
Track](viewfinder.md#an-asteroids-track)). Click **Make current target**
beside it to make the asteroid itself the current target and follow it
through the nights (see [Following an
Asteroid](viewfinder.md#following-an-asteroid)).

The list stays until you change the plan, the telescope or the sensor. If
one of them changes while a check runs, the card says so: check again. To
check a night you've already imaged, use the
[Imaging Log](imaging-log.md#asteroids-in-a-session).

### Finding One in Your Subs

Most asteroids move very roughly 20″ to 40″ an hour, so in a long stack
each is in a different place in every sub, and pixel rejection usually
removes it. Look in the subs instead, by blinking them:

1. Register the subs, so the stars stay still. Use subs from one filter.
2. Take two about an hour apart, or the first and the last, and give both
   the same stretch.
3. Switch back and forth between them at the two places the Viewfinder
   marks. The stars stay; the asteroid jumps.

If it's too faint for one sub, stack the first few subs and the last few,
and blink the two short stacks. The high rejection map of the full stack,
if your software saves one, can show the whole trail.

### The Magnitude Limit

The list goes down to the faintest asteroid a single sub is likely to show.
With **Magnitude limit** empty, **Auto**, Astryx works that out for each
target from the telescope's aperture and focal length, the sensor's pixels, the exposure
length, the location's Bortle scale, and the Moon's light on the target's
part of the sky that night. It's an estimate: seeing, haze, and a narrowband filter all
make the real limit brighter.

To use your own, find the faintest star you can make out in one of your
subs, look up its magnitude in a star catalog, and type that number. It
applies to every target. Clear the box to go back to Auto. The downloaded
orbits hold nearly every known asteroid that gets brighter than about
magnitude 19.5; past that, a list misses more and more of them.

### The Orbits

The check needs the orbits of about 700,000 asteroids. They come from JPL,
NASA's Jet Propulsion Laboratory, as one download of about 115 MB that takes
a few minutes. After that the check works offline.

Under the list are the orbits' **epoch**, the date nearly all of them
describe exactly, and the day you downloaded them. The planets keep pulling on every asteroid,
so the further a night is from the epoch, the further off the positions
drift. More than 6 months from it, a warning says how far off they're
likely to be: typically about 25″ after a year and 2′ after two, and several
times that for a few asteroids.

A few orbits, about 6 in 1,000, have a much older epoch, some from the
1920s. Nearly all are of asteroids seen for only a few days or weeks and
never found again, so their orbits are too poor to bring up to date. If one
is in a list, the ⚠ beside it says, for example, "Seen only briefly in 1927:
it probably isn't here". Pluto is in the file too, with a good orbit from
2016: its ⚠ says that its position is approximate.

JPL moves its orbits to a new epoch about twice a year, 200 days after the
last one. When you check for asteroids, Astryx asks JPL whether that has
happened, if JPL last answered 14 days ago or more. From 14 days before the
new epoch is expected until you've downloaded it, Astryx asks up to once a
day. If newer orbits are out, it says "Newer asteroid orbits are available",
with an **Update** button. Until you click it, the saved orbits are used.

A session in the Imaging Log that's more than a year from the saved orbits'
epoch is checked with JPL's own orbits for that night instead (see [An Old
Session](imaging-log.md#an-old-session)).

## How the Plan Is Built

The planner tries to give every target at least two hours of usable
imaging, since that's about what you need for dithering to pay off. Then it
gets as much imaging as possible out of the night, and then shares it as
evenly as it can. Usable imaging is time spent exposing while the target is
above your minimum altitude and horizon.

With two or three targets, it tries every order, and for each one, where to
put the handovers and whether to avoid a meridian flip by handing over just
before it. With four or more, up to a Messier marathon, it images whichever
target will be lost soonest next. [Sequence Planner Rules](appendix-seqplan.md)
has the details.

The order you pinned the targets in doesn't matter. The planner doesn't
take the Moon into account; check that with the Target Optimizer or Daily
Visibility before you pin.

## Tips

::: tip
Start from the Target Optimizer. Its **Best Combinations** suggests targets
that share a night well, and **Replace Pinned Targets** hands them straight
to the Sequence Planner.
:::

::: tip
If a target only gets a sliver of the night, unpin it. Two targets with
three hours each usually give a better result than three with two.
:::

::: tip
Copy the Imaging Plan into your capture software's sequence: the start
times, the exposure lengths, and the counts. Astryx doesn't control your
equipment.
:::

## Related

- [Your First Night](first-night.md): planning a night from start to
  finish.
- [Target Optimizer](target-optimizer.md): choosing targets that share a
  night well.
- [Getting Started](getting-started.md): locations, horizon profiles, and
  the Min Altitude setting.
- [Sequence Planner Rules](appendix-seqplan.md): how the plan is built, in
  detail.
