# Daily Visibility

::: {.note title="At a glance"}
Is tonight worth setting up for? **Daily Visibility** shows one night for one
target, from noon to noon: when it's dark, when the target is high enough
and clear of your horizon, where the Moon is, and the cloud, wind, and dew
forecast. Look at it before you carry the gear outside.
:::

## What You'll See

Open **Daily Visibility** in the sidebar. It shows the Current Target (see
[Introduction](introduction.md)) from the location chosen in the sidebar,
and the target's name is next to the view's title. To check a different
target, change the Current Target, for example by clicking **Daily
Visibility** on a Target Optimizer result card. Changing the location in the
sidebar redraws the view.

From top to bottom, the view has:

- the controls: **Date**, **Min Alt**, and **Horizon**,
- the forecast strips: **Clouds**, **Wind**, **Dew**, and **Jet Stream**,
- the timeline, with the times of the night's events and the target's
  altitude, and
- three cards: **Moon Details**, **Target Details**, and **Target-Moon
  Separation**.

::: {.shot id="daily-visibility-overview"}
Daily Visibility for NGC 1333: the controls, the four forecast strips,
the timeline with its markers and the target's altitude line, and the
three cards below.
:::

## The Controls

| Control | What it does |
|:------------|:--------------------------------------|
| Date | The night to show: the evening of this date and the morning after. Type a date in your Date Format (see [Getting Started](getting-started.md)), click the calendar icon to pick one from a calendar, or use the arrows: ◀ and ▶ move one day, ◀◀ and ▶▶ move a week. Hold an arrow down to animate back and forth through time. The ← and → keys move a day too, and with Shift a week, unless you're typing in a box. |
| Min Alt | The lowest altitude that counts, from 5° to 60°. It starts at the Min Altitude in Settings. |
| Horizon | When ticked, your location's horizon profile counts too, so the target must clear both. Untick it to see the night as if your horizon were flat. |

The date starts at tonight at your selected location. After midnight but
before noon there, that's the night you're in, not the coming one. Every
view that has a date starts at the same night.

## The Timeline

The timeline runs from noon on the date you chose to noon the next day.
The hours are labeled along the top, in your location's local time. On
the night the clocks change, an hour repeats (autumn) or is skipped
(spring), so each label stays over its clock time.

### The Sky

The background shows how dark the sky is, judged from the Sun and the
Moon:

- **Bright** (white): daylight, or a bright Moon high in the sky.
- **Dim** (gray): twilight, or moonlight.
- **Dark** (black): full darkness, with the Moon down or too faint to
  matter.

The Moon's effect depends on its phase, how high it is, and how close it is
to the target. A crescent Moon low in the west barely lights the sky. A full
Moon lights all of it, most of all near the Moon.

### The Lines

- The **white line** is the target's altitude, from the horizon at the
  bottom to straight overhead at the top. It's drawn only while the target
  is above your minimum altitude and clear of your horizon, so wherever you
  see it, the target is up.
- The **yellow dashed line** is your minimum altitude. With **Horizon**
  ticked, it rises wherever your horizon profile is higher than the minimum
  altitude, at the times the target passes behind it.

You can image while the white line is visible against a dark background.

These are the default colors. The Night theme draws the timeline, its
lines and markers, and the weather strips in reds, with a bright sky a dim
red instead of white.

### The Markers

Small yellow ticks along the bottom of the timeline mark the night's events,
each with its time. They're in three rows:

| Row | Markers |
|:---------|:------------------------------|
| Top | Astronomical dusk and dawn: the Sun 18° below the horizon. On a night without astronomical darkness, nautical dusk and dawn, or sunset and sunrise (see below). |
| Middle | Moonrise and moonset. |
| Bottom | When the target rises above, and sets below, your minimum altitude and horizon. |

A marker is missing when the event falls outside the noon-to-noon window,
or doesn't happen that day.

## The Forecast Strips

The four strips above the timeline are the weather forecast for the same
noon-to-noon window, hour by hour, from Open-Meteo:

| Strip | What it shows |
|:----------|:------------------------------------------|
| Clouds | Total cloud cover. Black is clear; bright amber is overcast. |
| Wind | Wind speed 10 m above the ground, as a yellow graph. The number at the top left is the top of the scale in mph, and the dashed line is half of it. Sheltered sites may get less wind than this. |
| Dew | The risk of dew, from how close the air temperature is to the dew point. Black is safe; bright blue means dew is likely. |
| Jet Stream | The strongest wind 9 to 12 km up (at 300, 250 and 200 hPa), named hour by hour: **Calm** (under 15 m/s), **Moderate** (15–30 m/s), **Strong** (30–45 m/s) or **Jet overhead** (over 45 m/s). The stronger it is, the brighter the shading. |

The forecast covers today and the next four days, plus last night until
noon. For other dates, the strips are replaced by "Cloud forecast
unavailable for this date". Daily Visibility needs an internet connection
for the forecast; everything else works offline.

The Jet Stream strip is a hint about the seeing, not a seeing forecast.
A strong wind high up makes the turbulence there strong and fast, so stars
shimmer quickly and short guide exposures chase the seeing; on such a
night, longer guide exposures and gentler guiding help. But it is only the
high part of the seeing: a Calm strip can still come with poor seeing from
the air near the ground, which no forecast model resolves. The levels'
boundaries are a starting point from common amateur practice, not a
published standard.

::: tip
Hold the pointer over a strip for a reminder of what it shows.
:::

## The Cards

### Moon Details

The Moon's **Phase**, how much of it is **Illuminated** during the night,
and when it will **Rise** and **Set**. Rise and Set are listed in time
order, each with its date, so the Moon often sets before it rises. When the
Moon rises in the noon-to-noon window but sets just after it (or set just
before it rose), the card still shows that time, but the timeline doesn't.
If the Moon neither rises nor sets in the window, the card says "No
rise/set during observation".

### Target Details

| Line | What it means |
|:-----------------|:--------------------------------------|
| Min altitude | The Min Alt you chose. |
| Rise, Set | When the target rises above and sets below your minimum altitude and horizon. If the target is already up at dusk, Rise is when it came up that afternoon; if it's still up at dawn, Set is when it goes down that morning. "Before dusk" and "After dawn" mean it stays up all day and never sets. "Never rises" means it doesn't climb above your minimum altitude and horizon at all that day. If its time above them comes in more than one part during the night, Rise and Set are the longest part's, the same window the Target Optimizer scores. |
| Also up | Shown only when the target drops below the dashed line during the night and comes back up, usually behind a tree or building in your horizon profile, or as a far-north or far-south target dips low: the times of the other parts. |
| Peak altitude | The highest the target gets during darkness, and when. |
| Blocked | How many minutes of astronomical darkness the target is above your minimum altitude but behind your horizon profile. A dash means none, or that **Horizon** is unticked. |

### Target-Moon Separation

A dial shows where the Moon is in relation to your target:

- **You** are the telescope in the center.
- **The target** is the bullseye at 12 o'clock.
- **The Moon** is on the rim, drawn in its phase. On the left it's
  approaching the target; on the right it has passed it. Near 12 o'clock it's
  at its closest, and at 6 o'clock it's on the far side of the sky.
- **The number** beside the dial is how far apart the Moon and the target
  are, in degrees: their closest approach during the target's night, from
  when it rises (or dusk) to when it sets (or dawn).

The Moon moves about 13° a day against the stars, so as you step through the
nights with ▶, it travels clockwise round the dial, once a month. Many
targets lie well away from the Moon's path, and the Moon passes beside them
rather than over them. For these, it lifts outside the rim as it passes, and
arcs over the bullseye. For the same reason, the Moon at 6 o'clock is never
a full 180° from such a target, only 180° less the target's distance from
the Moon's path: about 150° for M 42, and about 130° for M 51.

::: {.shot id="daily-visibility-moon-dial"}
The Target-Moon Separation card on a night with a bright Moon near the
target: the telescope in the center, the bullseye at the top, the Moon on
the rim with its haze around it, the separation in degrees, and
the Interference line below.
:::

The haze around the Moon is its light in your sky: the brighter the Moon,
the denser the haze. It's thickest near the Moon and thins out across the
dial, but it has no edge, because a bright Moon lights the whole sky.

If the Moon stays below the horizon from dusk to dawn, it's drawn as an
outline, with no haze.

**Interference**, below the dial, sums up how much moonlight the target
gets during its night. It's the Target Optimizer's Moon score in words,
always for a broadband filter:

| Moon score | Interference |
|:--------------------|:-------------------------------------------------------|
| Under 40 | Severe |
| 40 to 60 | Significant |
| 60 to 80 | Some |
| 80 to 95 | Minimal |
| 95 or more | Negligible |

It counts the Moon's phase, its distance from the target, how high both
are, and how much of the time the Moon is up. A full Moon that's up all
night is **Severe** or **Significant** wherever it is. A half Moon is
usually **Some** or **Minimal**. Interference is **Negligible** when the
Moon stays below the horizon while the target is up. [Target Optimizer
Scoring](appendix-optimizer.md) has the details. A nebula imaged through a
narrowband filter suffers less than the word says; the Optimizer's
**Filter** choice shows how much less.

::: why
The Moon is nearly full, and you are about to give up on the night. The Moon's phase alone doesn't tell you whether a night is usable. A bright
Moon that rises late, or sets early, can still leave hours of good
imaging. Read the separation together with the timeline: if
the background is dark while the white line is up, the Moon isn't a
problem, whatever its phase.

It also depends on the target. Bright emission nebulae, especially imaged
with narrowband filters, and globular clusters can be good targets even
with a bright Moon. Save the dark nights for faint galaxies and reflection
nebulae.
:::

At high latitudes near midsummer the Sun may never get 18° below the
horizon. On such a night Daily Visibility works over the darkest window there is:
from nautical dusk to nautical dawn (the Sun 12° below), or from sunset to
sunrise when even that never comes. Target Details then starts with a line saying which, such as "No astronomical darkness: using nautical dusk to dawn", and the dusk and dawn markers are named to match. Where the Sun doesn't set at
all, there's no night, and the view says so in place of the timeline.

## Reading the Night

A good night has all of these:

- a long stretch of black background,
- the white line visible through most of it,
- black Clouds and Dew strips over the same hours,
- a low Wind graph, and
- ideally a Calm or Moderate Jet Stream.

Then look at the details: when the target rises and sets tells you when to
start and stop, and Blocked tells you how much of the night your horizon
costs you.

## Tips

::: tip
Step through the nights with ▶ to find the next good one. The timeline and
the cards update each time, and the forecast strips cover the next four
days.
:::

::: tip
Your target is up, but the horizon you drew takes a big part of its night. If **Blocked** shows a lot of minutes, untick **Horizon** to compare. If the
target would be well placed on a flat horizon, it may be worth imaging from
a different spot, or a different location.
:::

## Related

- [Your First Night](first-night.md): checking a night as part of planning
  it.
- [Getting Started](getting-started.md): horizon profiles and the Min
  Altitude setting.
- [Yearly Observability](yearly-observability.md): the same target over the
  whole year.
