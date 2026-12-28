# Accuracy

This appendix lists the approximations behind Astryx's calculations and
how much they matter. In short: every time and position Astryx shows is
far more precise than planning a night needs.

## How Astryx Is Checked

Astryx's astronomy is tested against outside sources every time it
changes:

- every astronomical dusk and dawn of 2026 at several test sites, against
  the U.S. Naval Observatory's tables,
- every new, first quarter, full, and last quarter Moon of 2026, against
  the same,
- a set of positions and times checked against other published values, and
- checks that views showing the same quantity, such as the Moon's
  illumination or dusk, agree with each other.

## The Approximations

| What | How it's done | How close |
|:----------------------|:----------------------------------------------|:------------------------------|
| Target positions | The database's J2000 coordinates, used as they are, with no correction for precession or proper motion. | By 2026, up to about 0.4° from today's position: a minute or two in rise, set, and transit times, and a fraction of a degree in altitude. |
| The Sun | The Astronomical Almanac's low-precision formula. | About 0.01°; dusk and dawn within a minute. |
| The Moon | A shortened version of the standard lunar theory. Altitudes are taken from the Earth's center; moonrise and moonset allow for your place on its surface. | About 0.1° in position. Its altitude is up to about 1° too high near the horizon. Moonrise and moonset within about 2 minutes, or 3 at latitudes of 60° and more. Illumination to about 1%. |
| Planets | JPL's approximate planetary elements (1800 to 2050) for Mercury, Venus, Mars, Uranus and Neptune; for Jupiter and Saturn, a shortened VSOP87 planetary theory, which includes their pull on each other. Corrected for light travel time and your location on the Earth. | Mercury, Venus, Mars, Uranus and Neptune within about 30″ of JPL Horizons; Jupiter and Saturn within 15″ from 1980 to 2060. |
| Minor planets | A two-body orbit from the Minor Planet Center's elements, corrected the same way. | A few arcseconds near the orbit's epoch, under an arcminute for months around it; flagged when one passes close to the Earth. |
| Asteroids in the field | A two-body orbit from JPL's elements, nearly all at one epoch, corrected the same way. Magnitudes by the standard H and G formula. | As minor planets: a few arcseconds near the epoch, tens of arcseconds or more past 6 months from it, and minutes of arc after two years. A logged session more than a year from it uses JPL's orbits for that night instead, good to about an arcsecond for most asteroids. Flagged when one is close to the Earth. The few with a much older epoch are flagged too: most were seen only briefly and could be far from the position given. Brightness to a few tenths of a magnitude. |
| Magnitude limit of a sub | Worked out from the aperture, pixel size, exposure, Bortle scale, and moonlight, with typical seeing and sensor. | An estimate, perhaps half a magnitude or more either way. Type your own to replace it. |
| Moon phase names | Taken from the illumination. | Within about a day of the exact quarter. |
| Sidereal time | The standard J2000 formula. | Under 0.1 seconds for decades either side of 2000. |
| Altitudes | No allowance for atmospheric refraction, except at the horizon for sunrise, sunset, moonrise, and moonset. | Refraction lifts objects by less than 0.1° above 30°, where you image. |
| Rise and set times | Searched minute by minute. | Within one minute; for the Moon, see its row above. |
| Hours above Min Altitude in darkness | Altitude every 10 minutes from dusk to dawn, with each rise or set found between samples. | Within a minute; a target up all night gets exactly the night's length. |
| Sky brightness | Moonlight by the formula of Krisciunas and Schaefer (1991), with one dark sky and one clear air for every location; twilight by a simple curve. | The formula's authors give 8% to 23% for the moonlight. For comparing times and nights: a ranking, not your own sky's brightness. |

## Measured Against Astropy

In December 2026, Astryx 1.130.0 was compared with astropy, a Python library
astronomers use. The positions were compared at 600 random times from 2025 to
2034, and the times on 12 nights of 2026 at each of nine sites, from the
equator to 70° north.

| Quantity | Average difference | Largest difference |
|:------------------------------------|:-----------------|:-----------------|
| Sidereal time | 0.004 seconds | 0.006 seconds |
| The Sun's position | 0.003° | 0.009° |
| The Moon's position | 0.03° | 0.10° |
| The Moon's illumination | 0.06% | 0.18% |
| Dusk and dawn | 20 seconds | 41 seconds |
| Moonrise and moonset, up to latitude 52° | 0.5 minutes | 1.5 minutes |
| Moonrise and moonset, at 60° and 70° | 0.9 minutes | 2.9 minutes |
| A target's place in the sky | 0.3° | 0.5° |

Nearly all of the difference in a target's place in the sky is precession,
which Astryx leaves out: without it, the largest difference is under 0.0001°.

## Time Zones

Each location uses its own time zone and daylight saving rules. Daylight
saving is always taken as a one-hour shift; Lord Howe Island's half-hour
shift is not modeled. Which side of a daylight saving change a night falls
on is decided at local noon.

## The Viewfinder's Coordinates

The center coordinates in the Viewfinder are J2000, like the target
database. Most capture and plate-solving software accepts J2000.
