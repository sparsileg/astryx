# Best Month Calculation

This appendix describes how Astryx works out each target's Best Month,
Peak Altitude, and Observable months for a location. See [Setup and
Maintenance](admin-tools.md) for running the calculation.

## The Year

The calculation covers the current calendar year, from January 1, at the
location's latitude and longitude, in its time zone with its daylight
saving. For each night it finds astronomical dusk and dawn (the Sun 18°
below the horizon), and checks the target's altitude every 10 minutes in
between.

Your horizon profile and the Moon aren't taken into account. For the Moon
on a given night, use Yearly Observability or Daily Visibility.

## Peak Altitude

The highest the target ever gets from the location, when it crosses the
meridian:

```
peak altitude = 90° − |latitude − declination|
```

It's the same every night of the year.

## Best Month

Each type of target has an altitude it must be above to count, and two
weights:

| Types | Altitude | Transit weight | Dark-hours weight |
|:--------------------------------|------:|------:|------:|
| Stars | 40° | 0.75 | 0.25 |
| Galaxies, dark and reflection nebulae | 40° | 0.70 | 0.30 |
| Galaxy clusters, globular and open clusters | 40° | 0.65 | 0.35 |
| Cluster with nebulosity, planetary nebulae | 30° | 0.60 | 0.40 |
| Emission nebulae, supernova remnants | 30° | 0.55 | 0.45 |
| Any other type | 30° | 0.60 | 0.40 |

Faint galaxies and nebulae need to be high, where there's less air to
look through, so their transit weight is high. Bright emission nebulae and
supernova remnants can be imaged lower down, and benefit more from long
nights.

Every third night of the year gets two scores:

**Transit score.** How close to the middle of the night the target crosses
the meridian:

```
transit score = 1 − (hours between transit and solar midnight) ÷ 12
```

The middle of the night is solar midnight, when the sun is at its lowest,
halfway between sunset and sunrise. It isn't 00:00 on the clock: it falls
later by the location's distance west of its time zone's meridian, an hour
later again under daylight saving, and a few minutes either way through the
year. Scoring against it keeps the results the same whatever time zone the
location is in, and whether its clocks change. A transit at solar midnight
scores 1; one six hours before or after scores 0.5.

**Dark-hours score.** The hours the target spends above its type's
altitude during astronomical darkness, divided by the most it gets on any
night of the year.

They're combined:

```
score = transit score × transit weight + dark-hours score × dark-hours weight
```

A night on which the target is never above its type's altitude in
astronomical darkness scores 0, so the Best Month is never a month without
darkness, such as June in London.

The month of the night with the highest score is the Best Month. The To Do
List's Year's Best chart shades each month by its best night's score.

For example, for a galaxy (0.70 and 0.30): a December night with the
target crossing an hour before solar midnight (transit score 0.92) and 8.5 dark hours out of a
best of 9 (0.94) scores 0.92 × 0.70 + 0.94 × 0.30 = 0.93. A June night with
the target crossing at solar midnight (1.0) but only 3.2 dark hours (0.36) scores
1.0 × 0.70 + 0.36 × 0.30 = 0.81. December wins: the long nights outweigh
the slightly earlier transit.

## Observable Months

The Observable months are the longest unbroken run of nights on which the
target spends at least **2 hours in a row** above the **Min Altitude** in
Settings during
astronomical darkness. A run can wrap from December into January, for
as in "Observable: Nov–Feb" in Yearly Observability.

The Best Month uses the type's own altitude, and the Observable months use
your Min Altitude. That's why a target can have a Best Month but no
Observable months, or the other way around.

When you change Min Altitude, the stored Observable months still use the old
value until you recalculate. Astryx offers to recalculate the location in
the sidebar when you save the change, and each other location when you
choose it. Until then, Target Details shows the altitude they were
calculated with under **Criteria**, and the new one beside it.

When you change a location's latitude, longitude, or time zone, Astryx
recalculates its Best Months as soon as you save.

When an Astryx update changes how Best Months are worked out, Astryx
recalculates every location that has them the next time it starts, the
location in the sidebar first.

## Targets with No Best Month

A target has no Best Month from a location when:

- **It never gets high enough.** Its peak altitude is below its type's
  altitude. From 39° N, a galaxy cluster at declination −27.5° peaks at
  90° − 66.5° = 23.5°, well short of 40°. Most targets far south of a
  northern location, or far north of a southern one, are like this.
- **It's never high in darkness.** It reaches the altitude only in
  daylight or twilight, for example a target close to the Sun's path that
  is high only in the months of short summer nights at high latitudes.

The calculation's results count these as **Not meeting criteria**. They
still appear in Target Selection, but never pass the Visibility filter.

The minor planets and the planets have no Best Month either. They move
from night to night, so their best time changes from year to year, and
Best Months leaves them out: they count as neither visible nor not meeting
criteria, and they never pass the Visibility filter. The To Do List's
Planets' Year works out their best nights instead (see below).

## Planets' Year

The To Do List's **Planets' Year** scores the planets and minor planets
over the twelve months from the 1st of the month before the date chosen,
on every third night, on the real dates, at the location in the sidebar.
Each night it finds astronomical dusk and dawn, and the evening and morning
times when the Sun is 6° below the horizon.

**Mars and beyond, and the minor planets.** The object is placed where it
is at the middle of the night, and stays there through the night: it moves
too little in one night to matter. The night gets the score above, with
these altitudes and weights:

| Types | Altitude | Transit weight | Dark-hours weight |
|:--------------------------------|------:|------:|------:|
| Planets | 20° | 0.60 | 0.40 |
| Minor planets | 30° | 0.60 | 0.40 |

and then how close the object comes is added in:

```
score = night score × (1 − w) + (closest distance ÷ distance) × w
```

The closest distance is the nearest the object comes in the twelve months,
so its closest night gets the full closeness score. A night it isn't above
the altitude in darkness scores 0. The weight w is:

| Object | Closeness weight w |
|:---|---:|
| Mars | 0.40 |
| Jupiter | 0.15 |
| Saturn | 0.10 |
| Uranus, Neptune | 0.05 |
| Minor planets | 0.40 |

Mars's size in the telescope changes the most with distance, so closeness
counts for the most there. Uranus and Neptune hardly change size, so it
counts for little.

**Mercury and Venus.** Each night they're placed at the evening and the
morning times, with the Sun 6° down, and the higher of the two is the
night's altitude. A night under 5° up scores 0. The score is the altitude
divided by the highest of the twelve months.

For every object, the month scores are scaled so that the best night of
the twelve months scores 1. The month of that night is the one outlined.

## Using the Best Month

- The Best Month is a guide, not a rule. A target is usually good for a
  month or two either side of it; the Observable months show how long.
- Your weather matters as much. The astronomically best month may be your
  cloudiest.
- Calculate again for a location you've moved by more than a few degrees of
  latitude.
