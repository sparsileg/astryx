# Utilities

::: {.note title="At a glance"}
Will the cloud clear tonight, and how dark is the sky at that new site?
**Utilities** collects quick links and small tools: weather forecasts,
satellite clouds, and a light pollution map for any of your locations, a
calculator that estimates how far a dust speck is from your sensor,
starting points for the ASIAIR's guide settings on a given night, and a
search for the nights a planet or minor planet passes close to another
object.
:::

## What You'll See

Open **Utilities** in the sidebar. It has four cards: **Sky Conditions**,
**Dust Mote Distance Estimator**, **Guide Settings** and **Close Passes**. Hold the pointer over a card's **?**
for a reminder of what it does.

::: {.shot id="utilities-overview"}
The Utilities view: Sky Conditions with its location and four links, and
the Dust Mote Distance Estimator with a result.
:::

## Sky Conditions

Choose a **Location**; it starts on your current location. The four links
beside it open at that location's coordinates, in your web browser, and
need an internet connection. With no locations saved, the card says "No
locations configured. Add locations in ⚙ → Locations."

| Link | What it opens |
|:---------------|:--------------------------------------------------------|
| Astrospheric | An astronomy forecast with cloud cover, transparency, and seeing, hour by hour. |
| Clear Outside | A forecast of low, medium, and high cloud, with the Moon and darkness. |
| Clouds | A live satellite map of the clouds around the location, from Zoom Earth. |
| Light Pollution | The Light Pollution Map, zoomed in on the location. Use it to see how dark your site is, or to find a darker one within driving distance. |

::: tip
Daily Visibility already shows cloud, wind, and dew for the next few days.
Use these sites for a second opinion, and for seeing and transparency,
which Daily Visibility doesn't forecast.
:::

## Dust Mote Distance Estimator

Dust on a filter or sensor window shows in your flats and lights as a soft
disc, or a ring (a "dust donut") on a telescope with a central obstruction.
The farther the speck is from the sensor, the larger the spot. Knowing the distance tells you which surface to clean.

1. In **Dust Mote Distance Estimator**, choose your **Telescope** and
   **Sensor**. Astryx fills in **Focal Ratio
   (f/)**, including the telescope's reducer or Barlow, and **Pixel Size
   (µm)**; you can also type them.
2. Measure the spot's diameter in pixels in your imaging software, and type
   it in **Spot Diameter (px)**. The edge is soft: measure across the spot
   where the edge has faded halfway.

The result is the estimated **Distance from Sensor**, in millimeters: the
spot's diameter in millimeters times the focal ratio. The line below it,
**Spot Diameter**, gives the spot's diameter in millimeters. If you imaged with
binning, enter the binned pixel size, or measure on an unbinned frame.

The distance is approximate. Glass makes things look closer than they are,
so dust seen through a filter or window is a little farther away than the
estimate.

Compare the distance with your imaging train: a few millimeters usually
means the sensor window, and farther away a filter or the rear lens of the
flattener or reducer. Dust further up the train is too far out of focus to
show as a spot.

## Guide Settings

**Guide Settings** works out starting points for the ASIAIR's guide
settings for one night: your rig, the night's wind and Jet Stream forecast,
and your pinned targets, at the sidebar's location. It follows the
[Guiding](guiding.md#setting-up-for-tonight) chapter's steps, so you don't
have to work through them by hand.

1. Choose the imaging **Telescope** and **Camera**. Picking a telescope fills
   in the **Guide Scope** and **Guide Camera** you gave it in ⚙ → Manage
   Equipment ([Getting Started](getting-started.md)); change either for a
   night you guide with something else. **Off-axis guider** guides through
   the imaging telescope.
2. Choose the guide camera's **Guide Binning**, the **Guide Rate** set in
   the ASIAIR's mount settings, and the **Mount** type.
3. Enter the **Night**; it starts on tonight. Pin the night's targets in
   Target Selection first: the tool checks the calibration step against the
   highest of them and the dither interval against their planned subs. A
   planet or minor planet is taken where it is that night; a minor planet
   with no orbit yet is left out, and the report says so.

The table lists each setting, its starting point and why. Your choices are
kept.

| Setting | How it's worked out |
|:-----------------|:--------------------------------------------------------|
| Calibration Step | About 12 RA steps at Dec 0°. Once [Log Analysis](log-analysis.md#learned-from-your-nights) has learned calibrations for a guide rig with the same guide scale (within 5%) on 3 nights, it uses those; until then it works the step out from the guide scale and guide rate. If the night's highest-Dec target would take more than about 35 RA steps, it lengthens the step. |
| Guide Exposure | The mount's baseline: 1 s for strain wave, 2 s for worm gear. Longer when the Jet Stream is Strong or Jet overhead, or a target peaks below 30°. |
| RA / DEC Aggression | 50%, or 35% on such a night. |
| Max RA / DEC Duration | 1000 ms, or 600 ms when the wind reaches 5 mph. |
| Guide Stability | About twice your usual guide RMS at the imaging scale, raised on a poor or gusty night. Your usual RMS is the one Log Analysis has learned; until then, a typical rig's. |
| Settle Time, Timeout | 3–5 s and 60 s. |
| Dither pixels | About 12 imaging pixels, given in guide pixels, which is what the ASIAIR asks for, with the imaging pixels they come to. |
| Dither interval | Every sub for subs of 3 minutes or longer; every 2–4 subs for shorter ones. |

Wind and the Jet Stream come from Daily Visibility's forecast, which covers
the next few nights and needs an internet connection. For a night further
ahead the table says it has no forecast, and leaves them out.

::: why
These are starting points. The guide graph on the night, and Log Analysis
afterwards, tell you how they worked on your rig; adjust from there, as
[Tuning on the Night](guiding.md#tuning-on-the-night) describes.
:::

## Close Passes

Planets and minor planets move against the stars. Now and then one passes
close to a galaxy or nebula, or to another planet or minor planet: a chance
to image the two in one frame. **Close Passes** finds those nights, from
tonight on, at your current location (the sidebar's).

The card's first line shows the **Location** it searches from: the
sidebar's. To search from another location, choose it in the sidebar.

1. Leave **Visible only** ticked to list only passes at a time both objects
   are above your Min Altitude and your location's horizon profile, in
   darkness. Untick it to list every pass, day or night, above the horizon
   or not.
2. Choose a **Separation**: 1′, 5′, 15′, 1° or 2°. A pass is listed when
   the two objects come this close or closer. It starts at 5′.
3. Choose how far to **Look ahead** from tonight: One week, One month, One
   quarter, One year or Three years. It starts at one month.
4. Click **Find close passes**. A bar shows the search's progress; a year
   or more, or a wide separation, takes a while. **Stop** ends it.

Every planet and minor planet is checked against every other, and against
every target in the database. Each one's path through the night is checked
whole, so a fast-moving one can't slip past a target between two times.

::: {.shot id="utilities-close-passes"}
The Close Passes card with a report: the planets' passes over the next
quarter, within 15′.
:::

The report says what was searched and lists one row per pass:

| Column | What it shows |
|:---------------|:--------------------------------------------------------|
| Night | The night the two are closest. |
| Objects | The planet or minor planet, and the object it passes. A ⚠ marks a minor planet whose position is approximate: more than six months from its orbit's epoch, or close to the Earth. Hold the pointer over it for why. |
| Closest | How close they come, in arcminutes, or degrees from 1° up. |
| Time | The closest moment that night, local time; with Visible only, the closest moment both are visible. |
| Nights | How many nights the two stay inside the separation, with the first and last; a pass that misses a night or two, not visible, stays one pass. |
| Altitude | The planet or minor planet's altitude then. |
| Moon | The Moon's illumination. |

Click a row to see the pass in the Viewfinder: the planet or minor planet
becomes the current target, on that night at its closest moment. Step the
nights there to watch it come and go (see
[Viewfinder](viewfinder.md#following-one-through-the-nights)).

**Save PDF**, at the right of the report's first line, saves the report,
with each ⚠'s note written out.

A minor planet needs its orbit from the Minor Planet Center. The desktop
app fetches any it hasn't got, or has had for a day, as the search starts,
and leaves out one it can't get; the report names it. The web app can't
fetch orbits, so it leaves the minor planets out, and the report says so.

The report and your choices are kept while Astryx is open.

## Related

- [Getting Started](getting-started.md): adding locations, telescopes, and
  sensors.
- [Daily Visibility](daily-visibility.md): the forecast built into Astryx.
- [Guiding](guiding.md): what each guide setting does, and fixing problems.
- [Log Analysis](log-analysis.md): analyzing a night's logs.
- [Viewfinder](viewfinder.md): framing a planet or minor planet on the
  night of a pass.
