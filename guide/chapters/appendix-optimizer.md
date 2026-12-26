# Target Optimizer Scoring

This appendix describes how the Target Optimizer scores each target and
each combination. See [Target Optimizer](target-optimizer.md) for how to
use it.

## The Night

The night runs from the start you chose (astronomical dusk, or your Custom
time) to astronomical dawn, or over the night's darkest window when it has
no astronomical darkness (see [Target Optimizer](target-optimizer.md)), at the location chosen in the sidebar. A
target's **window** is the time it spends above both the Min Altitude from
Settings and the location's horizon profile during the night.

If a target's time above them comes in more than one part, because it dips
below your Min Altitude or goes behind something in the horizon profile,
the window is the longest part. The other parts are shown on the card but
don't count in the scores. Daily Visibility and the To Do List take the
same part for their Rise and Set. A target is left out if it never gets above
them, or if its longest part is shorter than one hour.

## The Four Scores

Each score runs from 0 to 100.

**Window.** One hour scores 0 and eight hours scores 100:

```
window = (window hours − 1) ÷ 7 × 100, at most 100
```

**Altitude.** The peak is the highest altitude during the window:

```
altitude = (peak − Min Altitude) ÷ (90° − Min Altitude) × 100
```

**Centering.** How close the target's meridian crossing (transit) is to
the middle of the night:

```
centering = (1 − |transit − middle of night| ÷ half the night's length) × 100
```

A target that doesn't cross the meridian during the night scores 0.

**Moon.** The window is checked every 15 minutes. Each check scores 1 if
the Moon is below the horizon (the same horizon the Moon's rise and set
times use), and otherwise:

```
1 − moonlight ÷ 5, not below 0
```

*Moonlight* is how much the Moon brightens the sky behind the target, in
magnitudes, over a dark, moonless sky. It comes from the formula
astronomers use for this (Krisciunas and Schaefer, 1991), and depends on:

- **The Moon's phase.** A full Moon gives about ten times the light of a
  half Moon.
- **The Moon's distance from the target.** The sky is brightest near the
  Moon, but a bright Moon lights all of the sky, even the side facing away
  from it.
- **How high both are.** A low Moon is dimmed by the air. A low target has
  more lit air in front of it.

The Moon score is the average of the checks, times 100. For a Moon 45° up
and a target 60° up through the whole window:

| Moon | 20° away | 45° away | 90° away |
|:----------------------|------:|------:|------:|
| Full | 17 | 31 | 43 |
| 75% | 48 | 60 | 71 |
| Half | 65 | 75 | 83 |
| 25% | 83 | 90 | 94 |

With **Filter** set to **Narrowband**, an emission nebula, a planetary
nebula, a supernova remnant, or a cluster with an emission nebula loses only
40% as much:

```
1 − 0.4 × moonlight ÷ 5, not below 0
```

For the same Moon and target:

| Moon, in narrowband | 20° away | 45° away | 90° away |
|:----------------------|------:|------:|------:|
| Full | 67 | 72 | 77 |
| 75% | 79 | 84 | 88 |
| Half | 86 | 90 | 93 |
| 25% | 93 | 96 | 98 |

The 40% is a rule of thumb, one figure for every line and bandwidth. The
true figure depends on both: [O III] suffers more from the Moon than Hα, and
a wide filter more than a narrow one.

The dark sky is the same for every location, so the score compares nights
and targets. It doesn't know how dark your own sky is.

The **Moon** figure on each card is the closest the Moon comes to the target
during its window, whether the Moon is up or not, found as the Imaging Log
finds it.

## The Composite Score

```
composite = 0.30 × window + 0.25 × altitude + 0.15 × centering + 0.30 × Moon
```

The results show the 37 targets with the highest composite scores.

## Combinations

Combinations are built from the targets in the results. The night is cut
into 5-minute slices (and at each window's start and end), and each slice
goes to one target: of the combination's targets up then, the highest in
the sky, as you would image it; on a tie, the one with the higher
Composite score. A target's **usable hours** are the slices it gets.

```
combo score = sum of composite × usable hours over the combination's targets
```

So a solo target scores its composite times its window hours, and a pair
whose targets hand the night over scores each one for its part. Two targets
up at the same hours score no more than the better of them alone, and
adding a target scores less if it takes slices from a better one. Solo
targets, pairs and triplets are scored the same way, so the three lists
compare.

This is the **Combo score** on each combination. The five best solo targets,
pairs, and triplets are shown.

**Coverage** is the time from the earliest window start to the latest
window end in the combination, including any gaps between the windows.
