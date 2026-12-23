# Yearly Observability Details

This appendix describes how Yearly Observability works out the line and the
background shading for each night. See [Yearly
Observability](yearly-observability.md) for how to read the graph.

## The Nights

The graph covers a year of nights, starting on the first day of the current
month: 365, or 366 when the year includes 29 February.
For each night, Astryx finds astronomical dusk and dawn (the Sun 18° below
the horizon) at the location chosen in the sidebar, using the location's
time zone and daylight saving time for that date.

## The Line

The line is the target's highest altitude between dusk and dawn: its
altitude as it crosses the meridian if that happens in the dark, otherwise
the higher of its altitudes at dusk and at dawn. On nights with no astronomical darkness, as happens in summer
at high latitudes, it's the target's altitude at solar midnight instead.

The **Peak altitude** in the summary line is the highest point of the line
over the whole year. When it's below your Minimum Altitude, the summary
line says **Never meets criteria**.

## The Shading

Each night gets a score from 0 to 1, which sets the shade of gray: 0 is
white and 1 is black. A night is white, whatever its score, when the line is
below your Minimum Altitude. Every night is white for a target that never
reaches the fixed altitude for its type (see Dark hours below) from this
location, the same targets that have no Best Month.

The score has three parts.

**Transit timing.** How close to the middle of the night the target crosses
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

**Dark hours.** How many hours the target spends above a fixed altitude for
its type during astronomical darkness, divided by the most hours it gets on
any night of the year. The best night scores 1.

The two are combined with weights that also depend on the type, exactly as
Best Months scores each night:

```
base score = transit score × transit weight + dark-hours score × dark-hours weight
```

| Types | Altitude | Transit weight | Dark-hours weight |
|:--------------------------------|------:|------:|------:|
| Stars | 40° | 0.75 | 0.25 |
| Galaxies, dark and reflection nebulae | 40° | 0.70 | 0.30 |
| Galaxy clusters, globular and open clusters | 40° | 0.65 | 0.35 |
| Cluster with nebulosity, planetary nebulae | 30° | 0.60 | 0.40 |
| Emission nebulae, supernova remnants | 30° | 0.55 | 0.45 |
| Any other type | 30° | 0.60 | 0.40 |

**The Moon.** The base score is multiplied by a Moon factor from 0 to 1,
worked out as the Target Optimizer works out its Moon score. While the
target is above its type's altitude (or over the whole night if it never
gets that high), the Moon is checked every 15 minutes. Each check scores 1
if the Moon is below the horizon, and otherwise:

```
separation ÷ haze reach, capped at 1
```

- *Separation* is the angle between the Moon and the target.
- *Haze reach* is how far the Moon's light spreads: 90° for a full Moon,
  about 66° at 75%, 51° at half, 31° at 25%, and nothing for a crescent
  under about 5%.

The Moon factor is the average of the checks. So the Moon takes nothing
off a night when it's down, near new, or farther from the target than its
haze reaches, even at full. A full Moon 30° away, up all the while, takes
off two thirds.

Finally, the score is raised to the power 0.7, which darkens the middle
grays so the difference between fair and good nights is easier to see:

```
score = (base score × Moon factor)^0.7
```

## The Full Moons

A gold circle marks each night when the Moon is more than 90% illuminated
and brighter than on the nights before and after.

## The Best Month and Observable Months

The Best Month and Observable months in the summary line aren't worked out
by this view. They're the values stored for each target when the Best Months
for a location were calculated, and they use the same type-specific
altitudes and weights. See [Best Month Calculation](appendix-best-months.md).

## Accuracy

Target positions are the J2000 coordinates from the database, without
correction for precession. For a graph that covers a year at a resolution
of one day, the difference isn't visible.
