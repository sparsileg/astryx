# Log Analysis

::: {.note title="At a glance"}
The rig ran all night while you slept. **Log Analysis** reads the logs your
ASIAir and PHD2 wrote during it, and tells you what happened: how many subs were clean, where the time
went, what went wrong and when, and what to change. Each log you analyze
also teaches the Sequence Planner how long your rig really takes between
exposures.
:::

## What You'll See

Open **Log Analysis** in the sidebar. The **Session Log Analysis** card
has one drop box and a **Browse…** button for the night's two logs:

- **Session Log**: the ASIAir's Autorun log for the night, a .txt file.
- **PHD2 Guide Log**: the PHD2 guide log for the same night, also a .txt
  file, with a name like PHD2_GuideLog_2026-10-07_201500.txt.

Astryx tells the two apart by their contents. The name of each loaded log
appears beside the button.

Below are **Guide Stability** and **Settle Time**: your ASIAir's
settle settings (after a dither, guiding must stay under this many
arcseconds for this many seconds). Neither log records them, so enter them
here. Astryx remembers them, so you only change them when you change them
on the ASIAir.

Loading the Session Log adds the **Combined Report** below them, titled
Combined Report — *targets* — *date*. Click its title to open or close it.
The PHD2 Guide Log adds the guiding analysis; without it, the report
leaves out every guide figure and says so. A PHD2 Guide Log on its own
shows only a note asking for the Session Log.

::: {.shot id="log-analysis-overview"}
Log Analysis with both logs loaded: the drop box, the two file names,
and the Combined Report open at its Verdict.
:::

## Loading a Night

1. Copy the night's logs from your ASIAir to your computer.
2. Drag both logs onto the box, or click **Browse…** and select them.

You can load them together or one at a time, in either order. Loading
another log of the same kind replaces the one loaded, and rebuilds the
Combined Report. If the guide log doesn't overlap the Session Log in time,
Astryx warns you that they may be from different nights.

If you recorded the night in the Imaging Log (a session dated the
night's evening, even when imaging starts after midnight), the Combined
Report uses that session's telescope, sensor, and
location. Without one, it uses your telescope and sensor if you have only
one of each, and leaves out what needs a location.

A night with only flats, darks, or bias frames has no light frames to
analyze; the Combined Report says so and stops there.

## What the Logs Teach the Sequence Planner

Each time you load a Session Log, Astryx measures two things the Sequence
Planner needs:

- the **sub gap**: how long the camera takes between the end of one
  exposure and the start of the next, and
- the **dither duration**: how long a dither takes to settle.

A gap that isn't the camera's own overhead is left out of the sub gap: one
where the ASIAir re-targets between subs, or a pause more than a couple of
seconds longer than the night's typical gap. One long pause would otherwise
make every later plan count too few subs.

Each stored figure is the average of your 20 most recent nights, to a
tenth of a second, so a single unusual night doesn't throw it off. Most
recent means by the night's date, not by when you analyzed it, so the
order you load logs in doesn't matter, and an older night than those 20
doesn't change the figures. A night with too few clean samples doesn't
count toward a figure. Until you've analyzed 20 nights, the figures are
the average of those you have; the very first replaces the starting
values.

The **Behavior** table in the Combined Report's Recommendations shows
each night's measurement and the stored figure. After the stored figure
it says what it was before this log, for example
`1.1s (was 1.2s; this log's 0.9s included, average of the last 20 nights)`,
or why this log didn't change it.

::: note
Each night's Session Log updates the stored figures once. Astryx
remembers which logs it has used, by their start times, so loading the same
log again leaves the figures alone and tells you so. The report itself
appears as usual. In the desktop app, [The Command Line](appendix-command-line.md)
can start the figures over, and can analyze many nights' logs in one go.
Start them over after changing something that alters them, such as your
camera, mount, dither size, or settle settings, so old nights don't hold
them back.
:::

## Learned from Your Nights

Log Analysis also learns your own guiding and autofocus, so it judges
your nights against your rig rather than the reference rig the checks
were set from. A night is learned from when its Imaging Log session names
a telescope and sensor.

- **Guiding:** the settled guide RMS of each night, in imaging pixels.
  In pixels, one median fits every rig you own, so guiding is learned once
  for all your rigs.
- **Autofocus:** the typical length of each night's autofocus runs,
  learned separately for each telescope and sensor.
- **Calibration:** how far each calibration step moved the star, scaled to
  Dec 0°, learned separately for each guide rig: the guide camera, focal
  length and binning the PHD2 Guide Log names. This one needs no Imaging
  Log session, only the PHD2 Guide Log.

Each figure is the median of your 20 most recent nights. Guiding and
autofocus are used from the 5th night on, calibration from the 3rd. Until then the report uses the reference rig's: a
guiding median of 1.12" at 0.96"/px, and 109 seconds for an autofocus run.

The **Learned from your nights** card, below the Session Log Analysis
card, shows what Astryx has learned. Click its title, or press Enter or
Space on it, to open or close it. It lists:

| Row | What it shows |
|:----------------------|:----------------------------------------------------|
| Guiding, all rigs | How many nights were learned, and your median settled guide RMS in imaging pixels. |
| One row per telescope + sensor | How many nights were learned, your median autofocus length, and your guiding median at this rig's own pixel scale, in arcseconds. |

Each row also gives the newest night learned and its **Status**: **In
use**, or how many more nights it needs before it's used. The reference
figures are given above the table, for comparison.

A second table gives the Sequence Planner's **Sub Gap** and **Dither
Duration**: how many nights each was learned from, the stored average, the
newest night, and **In use**, or **Default** with the starting value when
nothing has been learned yet.

A third table gives each guide rig's calibration: how many nights were
learned, the **Calibration Step** that would take about 12 RA steps at
Dec 0°, the newest night, and its Status. The [Guide Settings
tool](utilities.md#guide-settings) uses that step for a guide scope and
camera that see the same scale.

**Reset** on a row forgets that row's nights; **Reset All** forgets
everything learned: the guiding, autofocus and calibration nights, and the Sub Gap and
Dither Duration, which go back to their defaults. Astryx asks first. A
report already open keeps its figures until you load its logs again.
Loading your logs again teaches Astryx your figures again, except that a
night still kept for the Dither Duration doesn't teach the Sub Gap again
after the Sub Gap alone was reset, and the other way round. Reset a rig
after changing something that alters its autofocus or guiding, such as the
focuser or the mount; reset the Sub Gap after changing the camera, and
the Dither Duration after changing the dither size or settle settings.
Reset a guide rig's calibration after changing the guide rate.

A finding that quotes your own median, rather than the reference rig's,
ends with **See Learned from your nights**, which opens the card.

In the desktop app, `astryx learned` prints the same table in a terminal
(see [The Command Line](appendix-command-line.md)). The learned nights
are part of your Settings, so a backup with Settings ticked keeps them.

## The Combined Report

### Verdict

The headline numbers: **Subs Captured**; how many were **Clean /
Marginal / Reject / Unknown**; **Usable Integration**; **Settled Guide
RMS**, the guiding error once each dither had settled; and the
**Findings**, counted by severity: **Critical**, **Warning**, and **Info**.
The telescope and sensor appear above them when Astryx knows them.

Every sub is given a tier:

| Tier | Meaning |
|:-----------|:----------------------------------------------------------------|
| Clean | Nothing flagged. |
| Marginal | Usable, but something was off: guiding worse than usual for the night, a start before the dither settled, or a guide failure during the exposure. |
| Reject | Guiding much worse than usual for the night, or the exposure was cut short. |
| Unknown | No guide data for the exposure, so no tier could be given. |

"Usual for the night" means compared with the night's own median guiding,
not a fixed number. [Combined Report Details](appendix-combined-report.md)
gives the limits.

### Recommendations

First, the frames worth a closer look: every Marginal and Reject sub, by
image number. Then up to three tables:

| Table | What it covers |
|:------------------------|:--------------------------------------------------------|
| Behavior | The sub gap and dither duration: tonight's measurement and the running average the Sequence Planner uses. |
| Sequence Planning | AF Duration, Guide Calibration Duration, and Flip Duration, measured tonight, with the value to set in the Sequence Planner. A note says what each duration includes. |
| Guiding Configuration | PHD2 settings: Search Region, Star Mass Tolerance, Guide Star Selection, and Calibration Timing. Star Mass Tolerance is flagged when PHD2 lost the guide star to a change in its brightness in more than one guide session. |

Each row gives what was **Observed**, what's **Recommended**, and the
**Confidence**. A row that needs a change says **Change suggested** under
the setting's name, with the evidence below it. A setting with nothing to change is still listed, so you know it
was checked.

The confidence tells you how far to trust a row:

| Confidence | Meaning |
|:-----------|:---------------------------------------------------------------|
| Measured | Read straight from the log. |
| Derived | Calculated from the log and checked another way. |
| Inferred | A pattern that matches known behavior, not a direct measurement. |
| Copied | Your setting, shown for reference; nothing in the logs could check it. |

### Guiding Settings

Each guide setting, with what tonight's logs showed and what that means.
It opens with a short summary: whether RA and Dec errors were balanced,
whether the guide camera's resolution is the real limit, and which
settings are worth a look.

| Setting | What tonight showed | What the assessment tells you |
|:----------------------------|:---------------------------------|:------------------------------------------|
| Calibration Step | RA steps in each calibration, its Dec, and the count at Dec 0° | RA takes more steps the higher the target (1 ÷ cos Dec), so each count is scaled to Dec 0°, where PHD2 aims for about 12. Far fewer gives a less accurate calibration; far more only takes longer. A target above Dec 80° can't be judged. Once your guide rig has 3 learned nights, a night whose steps moved the star much farther or less far than usual is flagged: that points to a changed guide rate, or something that slipped. |
| Max RA / Dec Duration | Pulses that hit the limit | Many hits mean corrections are being cut short. |
| Corrected Trigger Accuracy | Frames that needed no correction, and the jitter from seeing | Whether small errors go uncorrected or guiding chases the seeing. |
| RA Aggression, Dec Aggression | Error persistence: how much each frame's error carries into the next | Errors that linger suggest corrections lag; errors that flip suggest they overshoot. |
| RA / Dec Balance | Settled RMS on each axis | RA much worse than Dec points to periodic error or RA balance; Dec much worse points to Dec backlash or balance. |
| Guide Stability | Dither settle times and timeouts | Timeouts mean your stability setting is too tight for the night's guiding. |
| Guide Exposure | — | Shown for reference. |

A row worth changing says **Change suggested** under the setting's name,
and says what to try. The aggression
rows are marked inferred: try a suggestion for a few nights and compare
the reports before keeping it.

### Session Timeline

The night in order: imaging blocks, autofocus runs, guide calibrations,
meridian flips, and anything flagged as a finding, with each one's
**Time**, **Duration**, and, for imaging, **Guide Quality**. A row naming
the target marks each change of target, and repeated identical events are
shown once with a count.

A meridian flip takes two rows. **Meridian Flip — Waiting** is the time
from imaging stopping to the flip starting: any wait because the next sub
wouldn't have finished in time, then the Flip Pause and the Flip Offset.
**Meridian Flip** is the flip itself.

Dithers, plate solves, and the routine start and stop of tracking are
hidden. Tick **Show all events** to see them.

### Summary

Where the night's time went: imaging, autofocus, guide calibration,
meridian flip, and the rest, with each one's **Total Time** and **% of
Session**. Time Astryx can't account for is listed, not hidden. Dither
time is part of imaging time. Dithers that didn't settle are counted by
how they ended, with the images they affected.

### Per-Sub Frame Quality

One table for each target, with a row for each sub: **Image #**, **Start**,
**RMS RA**, **RMS Dec**, **RMS Total**, **Peak**, **Temp**, and **Tier**.
The Tier column also notes dropped guide frames and a start before the
dither settled. Marginal and Reject rows are highlighted.

### Guiding Analysis

The guide camera and mount, overall guiding statistics, and the results
for each side of the pier (counting only guide sessions while imaging) and
for dithering, with the **effective frames per dither**: how many subs
your ASIAir took between dithers. Below them are the **Guide Sessions** table (each stretch
of guiding between interruptions, with its RMS, **Peak RA**, **Peak Dec**,
and SNR; a ⚠ after its number marks a stretch whose end isn't in the log;
short sessions and locks near the frame edge are noted below it)
and the **Calibrations** table (each PHD2 calibration: **West Rate**,
**North Rate**, **Orthogonality**, and **Star Lost**, the times the guide
star was lost during it).

#### Guide pixel scale

Guiding RMS is in arcseconds, using the pixel scale the PHD2 Guide Log
states for each guide session. When a session doesn't state it, Astryx
works it out from the guide camera's pixel size, binning, and focal length
in the log (206.265 × pixel size in µm × binning ÷ focal length in mm),
and failing that uses the session before's. The Pixel Scale row says
"(worked out)" when it was. A log with none of these gives guiding RMS in
guide-camera pixels (px) instead, and Astryx doesn't judge it against the
arcsecond limits: no Elevated Guiding or Dec/RA ratio finding, and no RMS
tiers for the guide sessions or subs. Data Quality says so.

Notes under the tables give the dither amplitude, in guide-camera pixels,
and in arcseconds and imaging-sensor pixels when the PHD2 Guide Log gives
its pixel scale. A note also flags a change of 15% or more in a
calibration rate from one calibration to the next. The West Rate falls as
the target's declination rises (it scales with cos(dec)), so a West change
the declinations account for is called explained. The North Rate doesn't
depend on declination, so a North change never is: look for backlash or
slippage.

### Findings

Every problem the analysis found, most severe first, each starting with
its level (**Critical**, **Warning** or **Info**) and followed by the
evidence behind it. Flagged events in the Session Timeline start with
their level the same way. An Inferred finding also says what other explanations
it ruled out. A finding measured against your own guiding or autofocus
median links to the Learned from your nights card (see Learned from Your Nights
above). [Combined Report Details](appendix-combined-report.md) lists
the checks.

### Focus and Environment

The night's autofocus runs, with each one's **Trigger**, **Duration**,
**Outcome**, **Temp**, and **Star Size**, and any trend in focus position
with temperature, or in star size over the night.

### Data Quality

How far to trust everything above:

- how many internal checks passed and failed,
- how many log lines Astryx didn't recognize, with a few of their line
  numbers and the log each is in,
- how many subs have no guide data,
- any settle scans that never ended in the log (left out of the
  durations rather than estimated),
- any meridian flip with no end line, for example when Autorun was
  stopped during the flip (the subs after it and the rest of the log
  are still read),
- where the guide pixel scale came from when the PHD2 Guide Log doesn't
  state it (see Guide pixel scale above),
- **Meridian Flip Verification**, and
- **Stated Limits**: what log analysis can never see.

**Meridian Flip Verification** compares what your ASIAir actually did at
the meridian flip with the **Flip Pause** and **Flip Offset** set in the
Sequence Planner. A large **Delta** means the two have drifted apart; set
the Sequence Planner to match your ASIAir. Your ASIAir also stops early
when the next sub wouldn't finish before the Flip Pause; that time shows
as its own row, **Wait for a sub**, and changes from flip to flip. The
table needs the night's
location, so it appears only when the night is in the Imaging Log;
otherwise a note says what's missing. The log's times are read as the
clock at that location, so the table comes out the same whatever time
zone your computer is set to. Every time in the report is the time your
ASIAir wrote in its log.

### Saving the Report

- **Download PDF Report** saves the whole report as a PDF. Keep it with
  the night's subs: it's a lasting record of how each sub was taken,
  what went wrong, and which frames to check, long after the logs are
  gone. It also prints well. The timeline in it leaves out the hidden
  events, as the screen does with **Show all events** unticked, and each
  target's Per-Sub table starts on a new page.
- **Download Per-Sub CSV** saves the Per-Sub Frame Quality table for a
  spreadsheet, one row per sub: its target (image numbers start again
  with each target), image and sequence numbers, date and start time,
  exposure, guide RMS and peak in arcseconds, temperature, dropped
  frames, whether it started before its dither settled, and tier. The
  last two columns are the sub's start in UTC (ISO 8601, such as
  `2026-10-13T00:07:49Z`), which matches the `DATE-OBS` in its frame's
  FITS header to within a second, and the reasons for its tier: what the
  logs recorded during the sub, not what caused it. The UTC start needs
  the night's location, so it is empty unless the night is in the
  Imaging Log. The figures are plain numbers, and a cell with no figure
  is empty.

## What Log Analysis Can't See

Log analysis only knows what the ASIAir and PHD2 wrote down:

- Satellite and aircraft trails are invisible: the guide camera looks at a
  different patch of sky from the main camera.
- Image quality itself, such as gradients, focus, and haze within a sub,
  isn't in the logs. A Clean sub had nothing wrong in its guiding and
  timing; it may still not be a keeper.
- The brightness of the guide star isn't a reliable measure of cloud, since
  PHD2 loses a fading star and picks another rather than watching it fade.
- A check finds only what it was written to find. A new kind of problem
  shows up only as a failed internal check or unaccounted time in Data
  Quality.
- The limits behind the tiers and findings were tuned on one rig's logs.
  They're a good starting point, not universal.

## Reading a Night

Start with the **Verdict** and **Recommendations**: they tell you quickly
whether the night was clean and whether anything needs changing. If the
Verdict mentions a mismatch, check **Data Quality** before trusting the
numbers.

For a night that went wrong, tick **Show all events** in the Session
Timeline and read it alongside **Findings**: together they usually show
what happened and when. Then look at the frames the Recommendations list.
The logs can point to likely problem frames; only looking at the images can
confirm them.

## Tips

::: tip
Record the night in the Imaging Log before you analyze its logs. The
report then knows your telescope, sensor, and location, and can check your
meridian flip settings.
:::

::: tip
After a night where everything worked, it feels like there is nothing to look at. Analyze your logs regularly, not just after bad nights. Clean nights are
what tune the Sequence Planner's exposure counts.
:::

## Related

- [Sequence Planner](sequence-planner.md): the settings the
  recommendations refer to.
- [Imaging Log](imaging-log.md): recording the night, so the report knows
  your equipment and location.
- [Combined Report Details](appendix-combined-report.md): tiers, confidence,
  and every check.
