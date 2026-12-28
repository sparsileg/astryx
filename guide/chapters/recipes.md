# Recipes

::: {.note title="At a glance"}
Each recipe here is a job you'll meet sooner or later, done from start to
finish across several views. The chapters for each view have the details.
:::

## Image Two Targets in One Night

Your target is high at dusk but sets around midnight, and the rest of the
dark hours would go to waste. Use the whole night by imaging one target while it's high in the evening,
then switching to a second as the first sinks.

1. Add a handful of candidates to your **To Do List** (see [To Do
   List](todo-list.md)).
2. Open **To Do List** and set **Sort by:** to **Rise Time**,
   with the chart showing. The chart's left edge is dusk and its right edge
   is dawn.
3. Choose the evening target: a bar that starts at the left edge and ends
   around the middle of the night. A target that crosses the meridian
   around dusk looks like this; it's at its highest as the night begins.
4. Choose the late target: a bar that starts before the first one ends and
   runs to the right edge.
5. Pin both: click each one in the To Do List and click **Pin** in its
   Target Details.
6. Open **Sequence Planner**. It images the evening target first, because
   it sets first, and hands over to the late target before the first sinks
   below your minimum altitude.
7. Check the **Timeline**. If the handover leaves one target with much
   less time than you want, move the slider in **Target Allocation**.

::: tip
An evening target that has already crossed the meridian at dusk never
needs a meridian flip. If the late target's turn starts after it crosses
the meridian too, the whole night runs without a flip.
:::

::: tip
To let Astryx find the pair, run the Target Optimizer on your To Do List
and click **Best Combinations**. Under **Pairs**, a pair whose windows
follow each other across the night, with a high **Coverage**, is what
you're after. **Replace Pinned Targets** pins it.
:::

## Image a Target Over Several Nights

A faint nebula can want more hours than any one night has. Most targets
need more integration than one night gives. To spread a
target over several nights:

1. Open **Yearly Observability** for the target to see its season: the
   months where the line is high and the background dark.
2. In the **Imaging Log**, click **+ New Project** to create a project.
   Set its **Status** to **Acquiring Data** when you start.
3. Before each night, check it in **Daily Visibility**, and step through
   the nights with ▶ to find the next clear, dark one.
4. After each night, add a session with **+ Add Session**, and fill in
   **Used** once you've checked the subs.
5. Watch the integration by filter on the project card. When you have
   enough, set the status to **Acquisition Complete**.

## Image a Whole Catalog

The Messier list is a goal many imagers set themselves, and it's easier
with a checklist that keeps itself up to date. To work through the Messier catalog, or any numbered list:

1. In **Target Selection**, click **Reset**, tick only **Messier** in
   **Catalog**, and clear **Min Size (′)** and **Limiting Mag**.
2. In the Results card, click **Create Imaging Program**, name it, and click
   **Create**. Or, in the Imaging Log's **Programs** tab, click **New
   Program** and use **Catalog Pattern** with **M** and **110**.
3. Each month, set **Visibility** to the month, with **Catalog** still on
   Messier, to see which ones are in season.
4. Image each one as a project, and set it to **Completed** when it's done.
   The program's progress and the **Program Progress** report count it.

## Make the Most of a Moonlit Night

The Moon is nearly full and up for most of the night. A bright Moon doesn't have to mean a night off:

1. Open **Target Optimizer**.
2. Under **Source**, choose **To Do List**. The results update as soon as
   you choose.
3. Look at each card's **Moon** score. The higher it is, the less moonlight
   there is behind the target during its window. A full Moon keeps every
   score low while it's up, but a target far from it still beats one close
   to it.
4. If you'll image in narrowband, set **Filter** to **Narrowband**.
   Nebulae that suit it move up the list.
5. Prefer emission nebulae, especially with narrowband filters, and
   globular clusters. Save galaxies and reflection nebulae for dark nights.
6. In **Daily Visibility**, check your choice: the **Target-Moon
   Separation** card, and whether the background is dark while the white
   line is up.

## Plan a Short Night or a Late Start

There's work in the morning, or the neighbor's floodlight stays on until
eleven. If you can't start until late, or must stop early:

1. In **Target Optimizer**, set **Start** to **Custom** and type the time
   you'll be ready. Targets that set before then drop down the list.
2. In **Sequence Planner**, set **Start** to **Custom** with the same time.
3. If you must stop before dawn, choose targets whose windows end by then;
   the Sequence Planner always plans until the last target sets or dawn.

## Find an Asteroid in Your Subs

The list says ten asteroids crossed your frame, and you can't see one of
them. That's normal: faint asteroids far outnumber bright ones, so most of
a list is near the limit of what a sub shows, and you may really see only
one or two of the ten. To find them, in the desktop app:

1. In the **Imaging Log**, click **Asteroids** in a session's row, then
   **Check for asteroids** (see [Asteroids in a
   Session](imaging-log.md#asteroids-in-a-session)). To start with, choose
   a session with no Moon and no narrowband filter. For tonight's plan, use
   the Sequence Planner's **Asteroids** card.
2. Choose an asteroid that is in the frame and of magnitude 17 or brighter,
   and click its name. The Viewfinder shows its track across your frame,
   with a circle where it is at each end.
3. In your image software, debayer the subs if your camera is a color one,
   and register them, so the stars stay still. Use subs from one filter.
4. Take the first and the last, or two about an hour apart, and give both
   the same strong stretch.
5. Zoom in to 100% or more at the two places the Viewfinder marks. A faint
   asteroid is only a few pixels wide, and disappears when the whole frame
   is on the screen.
6. Switch back and forth between the two subs. The stars stay; the asteroid
   jumps. Most move very roughly 20″ to 40″ an hour, so at 1″ per pixel
   that's 20 to 40 pixels in an hour.

If it's too faint for one sub, stack the first four subs and the last four,
and blink the two short stacks. That shows asteroids up to about 0.7
magnitude fainter, a little less for a fast one. Don't look in the full
stack: the asteroid is in a different place in every sub, and pixel
rejection usually removes it. The high rejection map, if your software saves
one, can show the whole trail.

### How Faint You Can See

To see the limit for your own equipment, exposure and sky, use [Visibility
Limit](utilities.md#visibility-limit) in Utilities. As an example, this is
the faintest asteroid in one 300s sub, with a 115mm f/7 telescope and a
color camera with 3.76 µm pixels, under a Bortle 4 sky in good seeing:

| Situation | Magnitude |
|:----------------------------------|:-----------|
| Just measurable by software | 19.6 |
| Found by eye | 19.1 |
| Found by eye, quarter Moon | about 18.8 |
| Found by eye, full Moon | about 17.9 |
| Found by eye, dual-narrowband filter | about 17.5 |

On an ordinary night, with some haze or softer stars, expect half a
magnitude to a magnitude less. Under another sky, with no Moon:

| Bortle | Change | Found by eye |
|:-------|:-------|:-------------|
| 1 | +0.5 | 19.5 |
| 2 | +0.4 | 19.5 |
| 3 | +0.3 | 19.3 |
| 4 | 0 | 19.1 |
| 5 | −0.5 | 18.6 |
| 6 | −0.9 | 18.2 |
| 7 | −1.2 | 17.9 |
| 8 | −1.4 | 17.6 |
| 9 | −1.8 | 17.2 |

Don't add the Moon's loss to a bright sky's: the brighter the sky already
is, the less the Moon costs.

Other equipment changes the figures too. A 60s sub loses about 1 magnitude,
and an 80mm f/6 telescope about half of one. You don't have to work it out:
with **Magnitude limit** empty, Astryx does it for your telescope, sensor,
exposure, Bortle scale and the Moon. It doesn't know about a filter, haze or
poor seeing. Visibility Limit can take a filter into account.

::: tip
To measure your own limit, find the faintest star you can make out in one
of your subs, look up its magnitude in a star catalog, and type it into
**Magnitude limit**. The list then holds only asteroids you have a real
chance of seeing (see [The Magnitude
Limit](sequence-planner.md#the-magnitude-limit)).
:::

## Tune the Sequence Planner to Your Rig

The plan promised 60 subs and the night delivered 48. The Sequence Planner's exposure counts are only as good as its session
settings. To match them to your rig:

1. After a night, open **Log Analysis** and load its logs (see [Log
   Analysis](log-analysis.md)).
2. In the Combined Report's **Recommendations**, read the **Sequence
   Planning** table: **AF Duration**, **Guide Calibration Duration**, and
   **Flip Duration**.
3. In the Sequence Planner's **Session Settings**, set the same values.
4. If **Meridian Flip Verification** in **Data Quality** shows a large
   **Delta**, set **Flip Pause** and **Flip Offset** to match your ASIAir.

Do this after your first few nights, and again whenever you change your
equipment. The sub gap and dither time take care of themselves.

## Move to a New Computer

A new laptop, and years of projects and logs on the old one. Everything
comes with you in two backup files.

1. On the old computer, click **⚙**, then **Backup**, and
   save a **User Data** backup and a **Targets** backup.
2. Copy both files to the new computer.
3. Install Astryx there, or open the web version.
4. Click **Restore** and restore the targets backup, then the user data
   backup.

See [Backup and Restore](backup-restore.md) for details.
