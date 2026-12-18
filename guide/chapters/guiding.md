# Guiding

::: {.note title="At a glance"}
Guiding keeps a star still on the guide camera by sending the mount small
corrections all night. This chapter is for looking things up: how to set
up your ASIAIR for tonight's sky, rig and target, and what to change when
the guide graph, your subs or the Log Analysis report show a problem. The
theory comes last, for when you want to know why.
:::

## Three Numbers First

Nearly every guide setting follows from three numbers. Work them out once
for each rig and write them down.

| Number | How to work it out | Example: 30 mm f/4 guide scope, ASI120MM Mini, ASI533MC Pro |
|:------------------|:------------------------------|:------------------------------|
| **Imaging scale** | 206.265 × pixel size (µm) ÷ focal length (mm), in arcseconds per pixel | 2.15″/px on a 360 mm refractor; 0.96″/px on an 805 mm refractor |
| **Guide scale** | The same sum for the guide camera and guide scope (or the main scope, with an OAG). Double it when the guide camera is set to Bin2. | 6.45″/px (120 mm, 3.75 µm); 12.9″/px at Bin2 |
| **Ratio** | Guide scale ÷ imaging scale | 3.0 on the 360 mm; 6.7 on the 805 mm |

The imaging scale tells you how good your guiding has to be. The ratio
tells you how hard that is for your guide camera: the higher it is, the
smaller a guide-camera pixel's share of the error it must still see.

**How good is good enough?** Compare the total guide RMS with the imaging
scale, as Log Analysis does in imaging pixels:

| Total RMS | What to expect |
|:-------------------------|:--------------------------------------------|
| Up to half an imaging pixel | Excellent. Guiding is not what limits your stars. |
| Half to one imaging pixel | Good. Stars stay round; the seeing usually matters more. |
| One to one and a half pixels | Softer stars, and on bad stretches slightly oval ones. Usually still usable. |
| Over one and a half pixels | Guiding shows in the subs. Find out why before the next night. |

With the examples above, half a pixel is about 1.1″ on the 360 mm and
0.5″ on the 805 mm. The same mount and sky that give perfect stars on the
short refractor can give soft ones on the long one.

## Setting Up for Tonight

Start from your rig's baseline (Step 1), then adjust it for the night's
conditions (Step 2) and the target (Step 3). The table after the steps puts
common combinations side by side. The [Guide Settings
tool](utilities.md#guide-settings) in Utilities works through the three
steps for your rig and a given night.

ASIAIR guides with PHD2's methods underneath, which is why its guide log is
a PHD2 guide log and why PHD2's documentation explains its settings.

### Step 1: Your Rig's Baseline

| Setting | Baseline | How to work it out |
|:--------------------|:--------------------|:----------------------------------------|
| **Calibration Step** | About 1700 ms for a 120 mm guide scope with 3.75 µm pixels | Each step should move the star about 2 guide pixels, so a calibration near the celestial equator takes about 12 steps; RA takes more at higher declinations (see the tip below). Step (ms) = 2 × guide scale ÷ (15 × guide rate) × 1000. At 0.5× that is about 267 × guide scale. Double it when the guide camera is at Bin2, or for a 0.25× guide rate. |
| **Guide Exposure** | Strain-wave mount (such as the AM5): 1 s. Worm-gear mount: 2 s. | See Step 2 for the sky. |
| **RA Aggression**, **DEC Aggression** | 50% | Tune from the graph (see [Tuning on the Night](guiding.md#tuning-on-the-night)). |
| **Max RA Duration**, **Max DEC Duration** | 1000 ms | Long enough for the biggest real correction in one guide frame; at 0.5× a 1000 ms pulse moves 7.5″, far more than a mount wanders in a second or two. Lower it in wind; raise it if Log Analysis shows many pulses hitting the limit. |
| **DEC Guide Mode** | Auto | North or South only once you have seen a steady drift one way (see [Dec Mode](guiding.md#dec-mode)). |
| **Guide Rate** | 0.5× where the mount lets you choose | The ASIAIR doesn't offer the choice for some mounts, the AM5 among them. If calibration takes about twice the steps you expected, the mount is guiding at 0.25×: double the step. |
| **Guide camera Bin2** (the guide camera's binning, not the imaging camera's) | Off | On only if guide stars are too faint, or if the guide scope's stars are soft (see [Guide Scope or OAG](guiding.md#guide-scope-or-oag)). |
| **Dither pixels** | About 12 imaging pixels, entered in guide pixels | Guide pixels = imaging pixels × imaging scale ÷ guide scale. 12 × 2.15 ÷ 6.45 = 4 on the 360 mm; 12 × 0.96 ÷ 6.45 ≈ 2 on the 805 mm. Halve it when the guide camera is at Bin2. |
| **Guide Stability** | About twice the total RMS you usually get, in arcseconds | 1.5″ for a mount that guides at 0.7″. The RMS is an average: the star's swings are bigger, and the stability window has to hold them. |
| **Settle Time** | 3–5 s | |
| **Timeout** | 60 s | So one bad dither can't stall the night. |
| **Dither interval** | Every sub for subs of 3 minutes or longer; every 2–4 subs for short ones | A dither costs the settle time plus the time to get back inside the window; on short subs that adds up. |

::: tip
An autorun plan calibrates at each new target and after each meridian
flip, at that target's declination, and it can't change the calibration
step between targets. So choose one step for the whole night.

The Dec (North) step count stays the same at any declination. The RA
(West) count grows as 1 ÷ cos(Dec), because RA moves the star less the
nearer it is to the pole:

| Target's Dec | 0° | 30° | 45° | 60° | 70° | 75° | 80° |
|:-----|:-----|:-----|:-----|:-----|:-----|:-----|:-----|
| RA steps, for 12 at Dec 0° | 12 | 14 | 17 | 24 | 35 | 46 | 69 |

The extra steps cost time, not accuracy: the star still moves its full
distance. A step that gives 9–12 RA steps at Dec 0° suits targets up to
about Dec 70°. Lengthen it for a night whose plan includes a target nearer
the pole, where PHD2 can give up before the star has moved far enough.

Log Analysis shows each calibration's declination and step counts in its
Guiding Settings table. For example, one rig with a 120 mm guide scope at
1800 ms took 11–12 RA steps at Dec 34–39°, 13 at Dec 47° and 23–25 at Dec
68°, with 10 Dec steps every time: about 9 RA steps at Dec 0°, a good
step for that rig.
:::

### Step 2: Adjust for the Night

Daily Visibility's forecast strips show tonight's wind and jet stream.
Change one setting at a time, and give each change a few minutes of graph.

| Tonight | Guide Exposure | Aggression | Max Duration | Stability, Settle | Also |
|:-------------|:--------------|:--------------|:--------------|:--------------|:--------------------------|
| **Calm wind, Calm or Moderate jet stream** | Baseline, or shorter: 0.5 s on a strain-wave mount, 1–2 s on a worm gear | Baseline | Baseline | Baseline | The night to image at the longest focal length. |
| **Strong jet stream or Jet overhead** | Longer: 1.5–2 s strain wave, 3–4 s worm gear | Lower, 30–40% | Baseline | Up about half | Stars shimmer fast, and short exposures chase it. Turn on multi-star guiding if your ASIAIR offers it. Prefer the short refractor. |
| **Light breeze** (Wind graph under about 5 mph) | Baseline | Baseline | Baseline | Baseline | |
| **Gusty** (about 5–15 mph) | Baseline | Baseline | 500–700 ms | Up about half; Timeout 60 s | A gust is over before a correction lands, so a short Max Duration keeps guiding from lurching after it. Shorter subs lose less to each gust. Lower the mount, shield it, and collapse the dew shield. |
| **Strong wind** (over about 15 mph) | — | — | — | — | Expect many Reject subs at long focal lengths. A short refractor with short subs may still be worth it. |
| **Target low** (under about 30° altitude) | Longer, as for a strong jet stream | Lower | Baseline | Up | You look through two or more airmasses of air. Plan the target near the meridian instead. |
| **Target near the zenith** | Baseline | Baseline | Baseline | Baseline | Guiding is usually at its best here. |
| **Target near the pole** (Dec over 60°) | Baseline | Baseline | Baseline | Baseline | RA moves the star less up here, so its calibration takes more RA steps: about twice as many at Dec 60°, three times at 70°. That's normal. Above about Dec 75°, lengthen the calibration step for the night (see the tip in Step 1). |
| **Dew likely** | Baseline | Baseline | Baseline | Baseline | Heat the guide scope's objective too: a fogged guide scope loses its stars slowly, and guiding gets worse long before it fails. |

::: note
The forecast strips can't see the air near the ground, so a Calm jet
stream can still come with poor seeing. Trust the guide graph over the
forecast: if the RMS is high and the line jumps from frame to frame, treat
it as a strong-jet night whatever the strip says.
:::

### Step 3: Adjust for the Target and Filters

| Situation | What to change |
|:--------------------------|:----------------------------------------------|
| **Narrowband or dual-band, separate guide scope** | Nothing for guiding: the guide scope doesn't look through the imaging filter. |
| **Narrowband, OAG behind the filter** | The guide stars are dimmer. Try in order: a longer guide exposure, more guide gain, Bin2 on the guide camera. |
| **Long subs** (5–10 minutes, typical of narrowband) | Steadier guiding matters more than low RMS: one big excursion spoils a long sub. Dither every sub. |
| **Short subs** (under 2 minutes, typical of broadband on a bright sky) | Dither every 2–4 subs. A bad stretch costs fewer seconds, so you can guide a little looser. |
| **Small, bright target** (galaxy, planetary nebula) at the longer focal length | Save it for a night with a Calm wind and jet stream. |
| **Large, faint target** at the short focal length | The forgiving one: it tolerates wind and poor seeing best. |
| **Going to drizzle** | Dither every sub, about 12 imaging pixels or more, so the sub-pixel offsets are random. |

### Suggested Settings

Starting points for common rigs and nights. They assume a decent polar
alignment, a calibration step that suits the night's targets, and Settle Time 3–5 s
with a 60 s Timeout throughout. Refine them from the graph and from Log
Analysis.

| Rig | Night | Guide Exposure | RA / DEC Aggression | Max RA / DEC | Guide Stability | Dither |
|:-------------------------|:--------------|:--------|:--------|:--------|:--------|:---------------------|
| Strain wave, 120 mm guide scope, refractor around 360 mm (about 2″/px) | Average | 1 s | 50 / 50% | 1000 ms | 2″ | 4 px, every sub |
| Strain wave, 120 mm guide scope, refractor around 360 mm | Strong jet or low target | 2 s | 35 / 35% | 1000 ms | 3″ | 4 px |
| Strain wave, 120 mm guide scope, refractor around 360 mm | Gusty | 1 s | 50 / 50% | 600 ms | 3″ | 4 px; shorter subs |
| Strain wave, 120 mm guide scope, refractor around 800 mm (about 1″/px) | Calm, good seeing | 0.5–1 s | 40 / 40% | 1000 ms | 1.5″ | 2 px, every sub |
| Strain wave, 120 mm guide scope, refractor around 800 mm | Average | 1 s | 50 / 50% | 1000 ms | 1.5–2″ | 2 px |
| Strain wave, 120 mm guide scope, refractor around 800 mm | Strong jet or wind | — | — | — | — | Image with the short refractor instead. |
| Strain wave, OAG, 800 mm or longer | Average | 1 s | 50 / 50% | 1000 ms | 1.5″ | About 12 imaging px; work it out from the OAG's scale |
| Worm gear, 50–60 mm guide scope (200–240 mm) | Average | 2 s | 50 / 50% | 1000–1500 ms | 2″ | About 12 imaging px |
| Worm gear, 50–60 mm guide scope | Poor seeing | 3–4 s | 60 / 50% | 1500 ms | 3″ | About 12 imaging px |
| Any rig, narrowband, OAG behind the filter | Any | 2–4 s, or guide camera at Bin2 | 50 / 50% | 1000 ms | As above | As above |

::: why
These are starting points, not answers. The same settings on two rigs that
look alike can guide differently: the tripod, the balance, the guide
scope's optics and the sky all differ. Settings copied from someone else's
rig are a place to start, never a substitute for watching your own graph.
:::

### The Night's Checklist

1. **Polar align** with the ASIAIR's PA tool. Aim for under about 2′ of
   total error; under 1′ is better.
2. **Focus the guide scope** for the smallest stars. Pick a guide star that
   is bright but not clipped.
3. **Check the calibration step** against the night's highest target
   (see the tip in Step 1), then check the first calibration's step counts.
   When you calibrate by hand, press North briefly first to take up any Dec
   backlash.
4. **Guide for a few minutes** at 50% aggression, and read the graph
   (see below). Note the total RMS: it sets tonight's Guide Stability.
5. **Set the guide exposure** for the night (Step 2).
6. **Check a sub** before leaving the rig: round stars across the frame.

An autorun plan calibrates again at each new target and after each
meridian flip, so the step you set is used several times a night. Outside
a plan, calibrate again when you rotate or move the guide camera, change
the guide scope or binning, or move to a new target.

### Tuning on the Night

With the graph open, watch each axis for a few minutes:

- **The line stays on one side of zero** and creeps away: corrections are
  too weak. Raise that axis's aggression by 10%.
- **The line crosses zero on every correction**, a pulse one way followed
  at once by one the other way: corrections overshoot. Lower that axis's
  aggression by 10%.
- **The line looks like noise** around zero, with no pattern: leave it.

Tune Dec first. Its error is mostly seeing plus polar-alignment drift, so a
well-tuned Dec shows roughly the best the sky allows tonight. Then tune RA
to come close to it. If RA stays much worse, the mount's periodic error or
RA balance is the limit, not the settings.

#### Dec Mode

Polar-alignment error makes the star drift steadily north or south. With
**DEC Guide Mode** set to Auto, guiding corrects both ways, which is right
when the drift is small or changes. North or South corrects one way only;
it helps a mount with Dec backlash, because the Dec gears never reverse.
Choose it only after watching a steady drift one way with low Dec
aggression, and check it again later in the night: the drift from an error
in the altitude of the polar axis changes direction as the target crosses
the meridian.

## Fixing Problems

Start from what you see. Each table gives the likely causes, most likely
first, and what to try. A single night rarely proves a cause; change one
thing at a time and compare a few nights' reports.

### In the Guide Graph

| What you see | Likely causes | What to try |
|:----------------------------|:----------------------------|:----------------------------------|
| RA and Dec jump from frame to frame, RMS high on both | Poor seeing; guide exposure too short; target low | Longer guide exposure; lower aggression; multi-star guiding; a higher target. |
| One axis ping-pongs across zero | That axis's aggression too high | Lower it 10% at a time. |
| One axis stays on one side and creeps away | That axis's aggression too low; Dec Mode set to the wrong direction | Raise the aggression; set DEC Guide Mode to Auto. |
| RA wanders in slow waves of several seconds of arc | Periodic error | Shorter guide exposure on a strain-wave mount; raise RA aggression a little. |
| Sudden spikes, both axes at once | Wind; something touching the rig; cable snag | Lower Max RA and Max DEC Duration; shield the rig; dress the cables. |
| Dec spike, then a slow return that takes several frames | Dec backlash | Press North before calibrating; DEC Guide Mode North or South; on a worm gear, balance Dec slightly off. |
| Dec drifts steadily, guiding keeps up | Polar alignment | Fine for guiding; redo the polar alignment if subs show rotation at the corners. |
| RMS rises through the night | Dew on the guide scope; the target sinking; seeing worsening; tripod settling | Check the guide stars and the dew heater; compare with the target's altitude in Daily Visibility. |
| Guide star lost | Clouds; the guide scope fogged; star too faint or clipped; a corrupted guide frame | Check the sky and dew; pick another star; update the guide camera's firmware; don't power extra gear from the ASIAIR's USB ports. |
| Settling after each dither takes 15 s or more | Guide Stability too tight for the night; Dec backlash; dither too large | Raise Guide Stability; lower the dither pixels; see the Dec backlash row. |

### Calibration

| What you see | Likely causes | What to try |
|:----------------------------|:----------------------------|:----------------------------------|
| "Star did not move enough" | Calibration Step too short; mount not responding to pulses | Lengthen the step; check the mount connection. |
| Star lost during calibration | Calibration Step too long; clouds | Shorten the step. |
| Far more than 12 RA steps | Normal at a high declination (see the tip in Step 1); step too short; a 0.25× guide rate | Compare with the table in Step 1's tip. Lengthen the step only if the count is well over it, or the Dec count is high too. |
| Fewer than 8 steps, on either axis | Step too long | Shorten it: fewer steps give a less accurate calibration. |
| Warning that the axes aren't perpendicular, or the rates look odd | Seeing during calibration; Dec backlash; a target near the pole | A longer guide exposure; for a target near the pole, a longer step for the night; press North first when calibrating by hand. |
| Log Analysis flags a calibration rate that changed | West rate: a different declination (normal, it scales with cos Dec). North rate: backlash, or something slipping | Check the guide scope's clamp and the mount's clutches. |

### In Your Subs

| What you see | Likely causes | What to try |
|:----------------------------|:----------------------------|:----------------------------------|
| Stars stretched the same way across the whole frame, with good guide RMS | Differential flexure: the guide scope moving against the main scope; focuser sag; cable drag | Tighten the guide scope's mounting; lock the focuser; support cables. An OAG removes it. See [Mounting the Rig](guiding.md#mounting-the-rig). |
| Stars stretched the same way, guide RMS high | Guiding on that axis (see the graph table) | Fix the axis; shorter subs meanwhile. |
| Stars stretched only in the corners, or differently in each corner | Optics: tilt, backfocus, or field curvature, not guiding | Check the spacing and tilt. |
| Stars in the corners trail in arcs round the guide star | Field rotation from polar-alignment error | Redo the polar alignment; check that the tripod holds it (see [Polar Alignment and the Tripod](guiding.md#polar-alignment-and-the-tripod)). |
| Double stars or a jump in one sub | Wind gust; star lost and reacquired; dither not settled | Check Log Analysis for that sub's tier and whether it started before the dither settled. |
| Some subs soft, scattered through the night | Seeing; gusts | Let Log Analysis tier them, and look at the Marginal ones before rejecting them. |
| Streaks or "rain" in the stacked background (walking noise) | Not dithering, or too small a dither | Dither every sub or two, about 12 imaging pixels. |
| Hot pixels survive stacking | Too little dithering for the number of subs | Dither more often. |

### In the Log Analysis Report

The report's Guiding Settings table measures what happened; it doesn't
know why. Read its rows as pointers to where to look.

| The report shows | Look at |
|:--------------------------|:----------------------------------------------|
| Calibration Step: too few or too many steps at Dec 0° | The calibration step (the tip in Step 1), or the [Guide Settings tool](utilities.md#guide-settings). |
| Calibration Step: each step moved the star much farther or less far than on your other nights | The guide rate in the ASIAIR, or something that slipped: the guide scope's mount, the clutches. |
| Max RA / Dec Duration: many pulses hit the limit | Raise Max Duration, unless it was a windy night, when the hits are gusts. |
| Corrected Trigger Accuracy: high jitter from seeing | Longer guide exposure, lower aggression. |
| Aggression: errors that linger | Raise that axis's aggression. |
| Aggression: errors that flip | Lower that axis's aggression. |
| RA much worse than Dec | Periodic error; RA balance; a shorter guide exposure on a strain-wave mount. |
| Dec much worse than RA | Dec backlash; Dec balance; polar alignment. |
| Guide Stability: timeouts | Raise Guide Stability. |
| Settled guide RMS above your learned median | Compare the night's wind and jet stream in Daily Visibility; the same rig on a calm night is the fair comparison. |

## How Guiding Works

### The Loop

Each guide frame, the guide camera measures where the star is: its
**centroid**, the center of its light, found to a fraction of a pixel. The
difference from where it should be is the **error**. ASIAIR turns the
error into a **pulse**: a few milliseconds of moving the mount at the guide
rate, which is a fraction of the sidereal rate of 15″ a second. At 0.5×, a
100 ms pulse moves the mount 0.75″.

**Aggression** is the share of the measured error each pulse corrects.
At 100% guiding corrects all of it, including the part that was only the
seeing; at 50% it corrects half, and the next frame corrects half of what
is left. **Max Duration** caps a single pulse, so one bad measurement, a
gust or a cloud can't throw the mount far.

### RA and Dec

**RA** errors come from the drive. No gear turns perfectly evenly, so the
mount runs slightly fast, then slightly slow, in a cycle: its **periodic
error**. What matters for guiding is not the size of the error but how fast
it changes. A slow wave is easy to follow; a fast one moves the star
between guide frames. RA corrections go both ways.

**Dec** errors come mostly from polar alignment. With a perfectly aligned
mount, a star follows its arc exactly and Dec needs no correction. With an
error, the star drifts slowly north or south. The drift changes with where
the scope points, so it can change direction during a night. Dec
corrections that go both ways are mostly correcting the seeing, or
an earlier overcorrection.

**Backlash** is slack in the gears when they reverse. It shows on Dec,
which reverses more rarely: a correction does nothing at first, then
everything at once.

### Seeing, Exposure and Aggression

The star the guide camera sees is the real star plus the atmosphere's
shimmer. A short guide exposure catches the shimmer and guiding chases it;
a long one averages it out but reacts later to the mount's own errors. The
best exposure is long enough to average the seeing and short enough for
the mount:

- **Worm-gear mounts** have slow, smooth periodic error, so 2–4 s
  exposures work well.
- **Strain-wave mounts** have error that changes quickly, so 0.5–1 s is
  usual, and 1.5–2 s only when the seeing forces it.

Aggression trades the same way. Lower aggression with short exposures, or
on a bad night, averages over several frames; higher aggression with long
exposures makes each correction count.

Seeing is best overhead and worst near the horizon, where the light crosses
more air. One controlled test of a mount found the guide RMS two to three
times worse 50° from the zenith than at it. Image a target near the
meridian when you can.

### Mounts

| | Worm gear (EQ6-R, CEM40 and the like) | Strain wave (AM5 and the like) |
|:------------------|:----------------------------|:----------------------------|
| Periodic error | Usually 10–30″ in a smooth cycle of a few minutes, repeating | Often 20″ or more, with fast ripples, not repeating exactly |
| Periodic error correction | Possible: the mount can learn and replay the cycle | Not useful, since the cycle doesn't repeat |
| Guide exposure | 2–4 s | 0.5–1 s |
| Balance | Matters. Slightly east-heavy in RA keeps the gears loaded one way | Not needed. Without counterweights the rig turns more easily, but the tripod carries an off-center load |
| Backlash | Common in Dec | Small |

A well-tuned strain-wave mount can guide at 0.4–0.6″ RMS at moderate focal
lengths in good seeing; about 0.7–1″ is common on an average night. That's
plenty for imaging scales of 1.5″/px and above, and good for about 1″/px
on good nights.

### Guide Scope or OAG

The guide camera has to see errors smaller than an imaging pixel. A
centroid can be measured to roughly a tenth to a fifth of a guide pixel,
given a bright, well-focused star and steady air. So a ratio of guide scale
to imaging scale up to about 5 works with a good guide scope. Beyond that,
the guide camera may not see errors that show in your subs. You can tell
from Log Analysis, whose Guiding Settings summary says whether the guide
camera's resolution is the real limit.

When the ratio is too high:

- a guide camera with smaller pixels,
- a guide scope with a longer focal length, or
- an **off-axis guider (OAG)**: a small prism in front of the imaging
  camera that sends the edge of the main scope's field to the guide camera.
  It sees through the main scope, so the ratio is about 1, and it can't
  flex against the main scope. It needs backfocus, and the stars at the
  field's edge are dimmer and less round.

The guide scope's optics matter more than often thought. One review found
that a guide scope with sharper stars gave a lower guide RMS with
everything else unchanged. If the guide scope's stars are soft, setting the guide camera to Bin2 can
help, as long as the guide scale stays acceptable.

A separate guide scope must be **rigid**: rings, dovetail and focuser all
locked. A guide scope that sags slightly as the night turns is the
commonest reason for stretched stars with a good guide graph.

### Polar Alignment and the Tripod

Polar alignment sets the Dec drift guiding has to correct. A few arcminutes
of error is easy for guiding. What it can't correct is **field rotation**:
the frame slowly turning around the guide star. It shows as stars trailing
in arcs in the corners of long subs, while the guide graph looks fine.

The tripod can spoil a good polar alignment. On a strain-wave mount without
counterweights, the rig's weight moves off-center as it turns, and a
flexing tripod tilts with it. To check, polar align with the scope turned
90° one way, then repeat from the other side and compare the remaining
errors. A large difference means the tripod or its feet are flexing.

### Mounting the Rig

#### The Guide Scope

A guide scope only has to be **rigid**: if it moves even slightly against
the main scope during a sub, the guide star stays still while the target
drifts, and stars stretch however good the guide graph looks. Where it
sits matters less than how firmly it is held.

| Mounting | How it holds |
|:----------------------------|:----------------------------------------------|
| A dovetail bar bolted across the tops of both tube rings | Best: two fixing points, a short lever, nothing to rotate. |
| The main scope's handle | Fine if the handle is solid metal and bolted to both rings. A handle on one ring, or held by one screw, can twist as the scope turns. |
| Guide scope rings with adjustable screws ("legs") | The usual cause of flexure: the tips of the screws let the guide scope tilt in its rings. Tighten them hard, or replace the rings with solid ones. |
| An off-axis guider | No flexure between guide and main scope, since both see through the same optics. |

Whichever you use, keep the guide scope low and close to the main tube,
lock its focuser, and tie its cable down so it can't pull on it.

#### Counterweights

A counterweight is about the load on the mount, not about what the mount
stands on.

- A **worm-gear mount** needs the rig balanced on both axes, on a pier or
  a tripod.
- A **strain-wave mount** (such as the AM5) holds its load without
  balance, up to its rating without counterweights. On a tripod the main
  reason to fit one anyway is to stop the rig tipping the tripod over. A
  pier can't tip, so a refractor of 110 mm or so, with camera and guide
  scope well inside the no-counterweight rating, can go without one. Fit
  one once the payload comes near that rating, to take load off the
  gearbox. Reports differ on which guides better: try both on your own
  rig, and compare nights with similar weather in Log Analysis.

#### Pier or Tripod

| | Pier | Tripod |
|:------------------|:----------------------------|:----------------------------|
| Polar alignment | Stays put, but check it every few weeks, and after hard frost or a big change of season: the ground and the bolts settle. | Every night. Check it again after the first hour, once the legs have settled. |
| Vibration | Give the pier its own footing, not touching a deck or patio you walk on, or every step shows in the guide graph. | Pads or pavers under the feet on soft ground. |
| Stiffness | Usually far stiffer than any tripod. | Legs spread fully and extended as little as you can; lower is stiffer, and better in wind. On a strain-wave mount without a counterweight, put a leg under the side the load hangs toward. |
| Collisions | A long scope or a camera hanging below it can hit the pier at a meridian flip or near the pole. Check with the scope pointing straight down on each side, or add a pier extension. | Less likely, but check the legs the same way. |
| Cables | Run them down inside the pier, or tie them to it, so nothing drags as the mount turns. | Tie them to a leg, with enough slack for a full turn. |

### Calibration

Calibration teaches guiding which way and how fast each pulse moves the
star. ASIAIR moves the star west for some steps, back east, then north and
south, measuring each. PHD2 aims to move the star about 25 pixels each
way, which with a good step size takes about 12 steps. Fewer gives a less
accurate measurement; more only takes longer. The step size changes
nothing once guiding starts.

An autorun plan calibrates at each target, at its declination. RA moves
the star across the sky by the pulse times the cosine of the declination,
so the nearer the pole, the less each RA pulse moves it and the more RA
steps calibration takes; Dec steps don't change. Close to the pole the RA
movement is small enough that seeing makes it harder to measure, and the
two axes can look out of square. That's why one step is chosen for the
whole night with its highest target in mind.

### Dithering

Between subs, a **dither** moves the mount a small random distance, so each
sub falls on slightly different pixels. Hot pixels, cold pixels and the
sensor's fixed pattern then land in different places on the sky, and
stacking rejects them. Without dithering they line up and can leave
streaks ("walking noise") in the stacked background.

After the move, guiding brings the star back inside **Guide Stability**
(in arcseconds) and keeps it there for **Settle Time** seconds before the
next sub starts. Stability compares each frame's distance from the target,
not the RMS, so it has to cover the star's normal swings: about twice the
night's total RMS. Too tight, and dithers time out; too loose, and subs
start before guiding has really settled.

The ASIAIR's dither size is in guide pixels. Aim for about 10–20 imaging
pixels: big enough that a hot pixel never lands on the same sky twice, and
random enough at the sub-pixel level for drizzle.

### Drizzle and Sampling

**Sampling** compares the imaging scale with the seeing. A star's width in
the sub (its FWHM) is set mostly by the seeing, often 2–4″. Two to three
pixels across the FWHM samples it well:

- **Undersampled** (stars under about 2 pixels across): fine detail is
  lost and stars look blocky. Common at 2″/px or more.
- **Oversampled** (stars over about 4 pixels across): no detail is lost,
  but the light is spread over more pixels, so each sub is noisier. Common
  at 1″/px or less on an average night.

**Drizzle** stacks dithered subs onto a finer grid without interpolating.
PixInsight's developers recommend it whenever you have at least about 15
well-dithered subs: at 1× it avoids interpolation artifacts, and for a
color camera it replaces debayering with CFA drizzle. 2× only adds
resolution when the data are undersampled. So on the 360 mm example,
2.15″/px on a 2.5–3.5″ night, 2× drizzle can help; on the 805 mm at 0.96″/px,
1× is the one to use.

## Common Advice, Checked

You will read all of these. Some hold, some only for one rig.

| Advice | What holds |
|:----------------------------|:----------------------------------------------|
| "Calibrate in 4 or 5 steps." | PHD2 aims for about 12. It works in fewer, but less accurately. |
| "A 120 mm guide scope needs a calibration step of 8000–10000 ms." | At 0.5×, about 1700 ms gives 12 steps. 8000 ms moves the star about 9 guide pixels a step. |
| "The guide scope should be a third (or a fifth, or a tenth) of the imaging focal length." | What counts is the ratio of pixel scales, which includes both cameras' pixels. A guide camera with small pixels can stretch any focal-length rule. |
| "Set Guide Stability just above your RMS." | The RMS is an average; the star swings two to three times further. About twice the total RMS. |
| "Try each guide rate and keep the lowest RMS." | Fair where the mount offers a choice; the ASIAIR offers none for some mounts. One controlled test found 0.5× and 1× gave the same RMS on an AM5. |
| "Longer guide exposures always guide better." | True for worm gears in poor seeing. Strain-wave mounts need short ones. |
| "Set Dec Mode to North or South." | Only after seeing a steady drift, and check it again after the meridian. |
| "Bin the guide camera 2×2 for narrowband." | Only when the guide camera looks through the filter (an OAG behind it). |
| "Use a lower Max Duration for an OAG." | Max Duration caps a correction in time, so in arcseconds; the mount's errors are as big whatever guides it. Lower it for wind, not for the guide scope. |
| "Remove the counterweights from a strain-wave mount for better guiding." | One reviewer measured 0.9″ to 0.7″. It loads the tripod off-center, so check the tripod first. |
| "Total RMS under the imaging scale means good guiding." | A fair rule; half the imaging scale is the safe target. |

## Tips

::: tip
Keep a note of each night's guide settings in the Imaging Log session's
notes. Log Analysis can then be read against what you set, and a change
that helped can be told from a calmer night.
:::

::: tip
Before blaming the mount, compare like with like: the same target region,
the same time of night, a similar jet stream. A guide RMS from a low target
on a strong-jet night says little about the mount.
:::

## Related

- [Utilities](utilities.md#guide-settings): the Guide Settings tool.
- [Log Analysis](log-analysis.md): the Guiding Settings table, settled
  guide RMS and dither settling for each night.
- [Daily Visibility](daily-visibility.md): the Wind and Jet Stream strips,
  and the target's altitude through the night.
- [Combined Report Details](appendix-combined-report.md): every guiding
  check and its thresholds.
- [Glossary](appendix-glossary.md): guide RMS and other terms.
