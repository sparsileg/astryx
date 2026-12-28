# Getting Started

::: {.note title="At a glance"}
Before Astryx can tell you anything about tonight, it needs two things from
you: where you observe from, and what you image with. Add a location and your equipment, and every view is ready to use.
**Getting Started tutorial** in the **?** menu walks you through both in about
ten minutes.
:::

## Add Your Location

Almost everything Astryx calculates, including dusk and dawn, rise and set
times, and how high a target climbs, depends on where you are. Add each place
you image from: your backyard, a dark site, a star party field.

1. Click **⚙** at the top of the sidebar, then **Locations**. Later you
   can also choose **Manage locations…** at the foot of the sidebar's
   location list.
2. Make sure **Location** at the top reads **+ New location**, then fill in
   the form (the fields are described below).
3. Click **Save Location**. The form clears, ready for another location;
   click **Close** when you're done.
4. Choose the new location from the location list at the top of the sidebar.

The first time you choose a location, Astryx calculates the best month to
image each target from there. A progress message shows how far it has got.
This happens once per location, so a site you add later gets the same
treatment the first time you choose it.

::: {.shot id="manage-locations"}
The Manage Locations dialog with a new location filled in, the Location
list above the form and the Delete, Clear and Save Location buttons below it.
:::

### The location fields

| Field | What to enter |
|:-----|:---------------|
| Location Name | Any name you'll recognize, such as "Backyard" or "Cherry Springs". |
| Time Zone | The location's time zone by name, such as America/New_York or Europe/Madrid. Start typing to pick it from the list. |
| Bortle Scale | How light-polluted the sky is, from 1 (excellent dark sky) to 9 (inner city). It's used to work out how faint a star or asteroid your subs can show. |
| Latitude | Decimal degrees, positive north of the equator and negative south. |
| Longitude | Decimal degrees, positive east of Greenwich and negative west. Anywhere in the Americas is negative. |
| Elevation | Meters above sea level. |
| Horizon Profile | Optional. The height of the trees, buildings, and hills around you. See below. |

::: why
Your laptop travels; your observing spot doesn't. Astryx therefore uses the
time zone's own daylight saving rules, not your computer's.
A location in Arizona never shifts its clocks, even if your laptop is set to
Denver time, and a location in Europe changes its clocks on the European
dates. Pick the zone by name and daylight saving takes care of itself.
:::

::: tip
You don't need to know your coordinates by heart, and you don't need to be
at the site. Right-click your observing spot in Google Maps: the first item in the menu is the coordinates, in decimal
degrees, ready to copy. If you're not sure of your Bortle class, the
**Light Pollution** link in [Utilities](utilities.md) shows it: click
**Sky Conditions** there to open it.
:::

### Horizon profile

A horizon profile tells Astryx where your view of the sky is blocked. Without
one, Astryx assumes a flat horizon all the way around, and a target is high
enough to image as soon as it clears your minimum altitude.

Enter the profile as one point per line: the azimuth (the compass direction,
0 for north, 90 for east, 180 for south, 270 for west) and the height of the
obstruction in that direction, in degrees, separated by a space. You need at
least four points. Astryx draws a straight line between neighboring points,
so add more points where the skyline changes quickly.

```
0 12
45 25
90 18
135 8
180 5
225 10
270 30
315 22
```

This is the same format as a Stellarium `horizon.txt` file, so if you've
already made a Stellarium landscape for your site, you can paste its points
in directly. Leave the box empty for a flat horizon.
Astryx will automatically create a 4-point horizon that has no elevation.

A target has to clear both the horizon profile and your minimum altitude.
The horizon is used by Daily Visibility (which can switch it off), the
Sequence Planner (as an option), and the Target Optimizer. Best months and
Yearly Observability use only the minimum altitude.

::: tip
You don't need special equipment to measure a horizon. On an Android
phone, the AngleCam app works well: stand where your telescope sits, point
the camera along the skyline, and it shows the compass direction and height
of whatever is in the crosshairs. Note the height of the skyline whenever the
elevation begins to change. A compass app and an inclinometer app do the same
job on any phone. Ten minutes of work gives you a profile good enough to stop
Astryx from scheduling a target that's behind your neighbor's oak tree.
:::

### Changing or removing a location

The dialog opens on the location selected in the sidebar. To work on
another, pick it from the **Location** list at the top; **+ New location**
or **Clear** empties the form for a new one. Change what you need and click
**Save Location**. A location's name can't be changed once it's saved; to use a different name,
add a new location and delete the old one. Changing the latitude,
longitude, or time zone recalculates the location's Best Months; changing
the elevation, Bortle, or horizon doesn't, since Best Months don't use
them. A new location can't reuse a
saved location's name, even with different capitals or spaces. Click
**Delete** to remove the location you picked. A location that's recorded in an Imaging Log session
can't be deleted.

## Add Your Equipment

Astryx uses your telescope and camera to show how a target fits your field of
view. Click **⚙**, then **Equipment**, or choose **Manage equipment…** at
the foot of a telescope or sensor list. The dialog has three tabs.

::: {.shot id="manage-equipment-telescopes"}
The Manage Equipment dialog, Telescopes tab, with one saved telescope.
:::

### Telescopes

| Field | What to enter |
|:-----|:---------------|
| Telescope Name | A name you'll recognize. |
| Role | **Imaging** for a telescope that takes your subs, **Guide** for a guide scope. |
| Focal Length | The telescope's native focal length, in millimeters. |
| Aperture | In millimeters. |
| Reducer/Barlow Multiplier | 1.0 with nothing in the light path. 0.8 for a 0.8× reducer, 2.0 for a 2× Barlow. |

An imaging telescope can also say what it guides with. Both are optional:

| Field | What to pick |
|:-----|:---------------|
| Guide Scope | A telescope saved with the Guide role, or **Off-axis guider** when the guide camera looks through this telescope. |
| Guide Camera | A sensor saved with the Guide role. |

Click **Save Telescope**. With both set, its card shows the guide scale, the
sky each guide-camera pixel sees, at Bin1 and Bin2. The [Guide Settings
tool](utilities.md#guide-settings) in Utilities starts from it.

::: tip
Some nights the reducer goes on, some nights it stays in the box. If you
use the same telescope with and without a reducer, save it twice,
once for each setup: for example, naming it "Esprit 100" at 1.0 and "Esprit 100 + 0.79×"
at 0.79. Then you can pick the configuration you'll actually use.
:::

### Sensors

Enter a name, the sensor's resolution in pixels (X across, Y down), and its
pixel size in microns. The camera maker's specification sheet has all four
numbers. Set **Role** to **Guide** for a guide camera. Click **Save Sensor**.

The fields under **For PixInsight** are optional. They record what
PixInsight's SpectrophotometricColorCalibration (SPCC) and
SpectrophotometricFluxCalibration (SPFC) need to know about the camera:

| Field | What to enter |
|:-----|:---------------|
| FITS Camera Name | The camera name its frames carry in the FITS `INSTRUME` keyword, such as `ZWO ASI533MC Pro`. |
| SPCC QE Curve | The sensor's curve, named exactly as SPCC's QE-curve list shows it, such as "Sony IMX411/455/461/533/571". |
| Color Filter R, G, B | A color camera's curves, named as SPCC's filter list shows them, such as "Sony Color Sensor R". Leave them blank for a mono camera. |

### Filters

Filters only need a name, such as L-eXtreme, Ha, or OIII. You select them
when you record a session in the Imaging Log, and every session needs one,
so add at least one before your first session.

The rest is optional, for PixInsight's SPCC and SPFC. **Kind** says what the
filter passes:

| Kind | What it has |
|:-----|:---------------|
| None (no filter) | Nothing more. |
| Broadband | A UV/IR cut, luminance, R, G, B or light-pollution filter. **SPCC Filter Curve** names its curve as SPCC's filter list shows it, if the list has it. |
| Narrowband | One band. |
| Multi-band | Two or more bands: a dual-, tri- or quad-band filter. |

A band is the emission line the filter passes (Hα, Hβ, [O III], [S II],
[N II] or Other), its center and its bandwidth (FWHM), in nanometers.
Picking the line fills in its wavelength; change it if the maker's
specification gives the filter's center a little off the line. The bandwidth
comes from the maker's specification: the ZWO Duo-Band, for example, passes
Hα 15 nm wide and [O III] 35 nm wide. **Maker** and **Model** say what the
name stands for.

If you use the PixInsight scripts, give each filter the name your frames
carry in their FITS `FILTER` keyword.

### Changing or removing equipment

Click **Edit** on a saved item to put its values in the form above, change
them, and save it again under the same name. Astryx asks before replacing
the old entry; capitals and spaces don't make it a different name.

Imaging Log sessions refer to equipment by name. If a session used the
telescope or sensor, the session shows the new values after you replace it,
and Astryx says so when it asks. To keep the old values for past sessions,
save the changed setup under a new name instead.

Click **Delete** to remove an item. Equipment mentioned in an Imaging Log
session can't be deleted, nor can a guide scope or guide camera that an
imaging telescope names.

Guide gear stays out of the lists where you pick an imaging telescope or
sensor: the Viewfinder, the Imaging Log and the dust mote calculator. A
guide scope or camera that an imaging telescope names keeps the Guide role,
and equipment an Imaging Log session used keeps the Imaging role.

### Exporting filters and sensors

**Export Filters and Sensors**, at the right of the tabs, saves all
your filters and imaging sensors, with their details, in one JSON file,
`astryx-equipment.json`. It's for PixInsight scripts: each filter is
under its name, so a script can find a frame's filter from its FITS
`FILTER` keyword, and its sensor from `INSTRUME` and the sensor's FITS
camera name. On desktop a Save dialog opens in your Downloads folder; on
the web the file downloads.

::: note
Only the Viewfinder, the tools in Utilities, the Imaging Log and Log
Analysis use your equipment. Every other view needs nothing but a location.
:::

## Settings

Everything in Settings has a sensible default, so you can leave it alone
until you have a reason to change it. Click **⚙**, choose
**Settings**, make your changes, and click **Save Settings**.

Settings are in three groups: **General**, **Targets**, and **Backups**.
Choose one from the list at the top to see its settings. Changes you make
in any group are kept as you switch between them, and **Save Settings**
saves them all.

### General

| Setting | Default | What it does |
|:------|:---|:--------------|
| Date Format | Your computer's region | How dates are shown and typed: **mm/dd/yyyy**, **dd/mm/yyyy**, or **yyyy-mm-dd**. Astryx always stores dates as yyyy-mm-dd, so changing it changes only what you see. |

### Targets

| Setting | Default | What it does |
|:------|:---|:--------------|
| Minimum Altitude | 35° | The lowest a target can be and still be high enough to image. It's the starting value in Daily Visibility, Yearly Observability, and the Sequence Planner, and the value the Target Optimizer, To Do List, and Visibility filter use. When you change it, Astryx recalculates Best Months on its own, for every location that has them. |
| Min Target Size | 4.0′ | The default minimum size, in arcminutes, for the Target Selection filters. Default value can be changed in the search view. |
| Limiting Magnitude | 14.5 | The default faintest magnitude for the Target Selection filters. Default value can be changed in the search view. |

### Backups

| Setting | Default | What it does |
|:------|:---|:--------------|
| Automatic backups on change | On | Saves a backup a while after you change your data. The desktop app also saves one when you close it, if anything has changed since the last backup. |
| Minutes before backup | 60 | How long after your last change the automatic backup waits. Each new change restarts the wait. Closing the desktop app doesn't wait. |
| Backup Folder | Downloads (default) | Where backups go. The web version always uses your browser's downloads folder. On the desktop app, choose a folder with **Browse…**; **Use Downloads** goes back to none. With none chosen, automatic backups go to your Downloads folder and a manual backup asks where to save. |
| Keep the newest automatic backups | 10 | Desktop app only. After each automatic backup, older automatic backups beyond this many are deleted. Manual backups are never deleted. |
| … plus one per month for (months) | 12 | Desktop app only. Also keeps the newest automatic backup of each of this many months; 0 keeps none. |
| Backup reminder every | 7 days | How long after your last backup Astryx reminds you to make one. |

Below them, a note shows when your last backup was made. See
[Backup and Restore](backup-restore.md) for which backups are kept.

::: why
The minimum altitude is the single setting that most affects what Astryx
tells you. A target that has just cleared the horizon is up, but you are
looking at it through much more air, so stars are dimmer, blurrier, and more
washed out by light pollution. A target that's technically up at 15° is rarely worth imaging.
:::

::: tip
35° is a good starting point. If your sky is clean and dark to the south, try
30°. If you image from town, where the bottom of the sky glows, 40° or 45°
will keep Astryx from suggesting targets that sit in the murk.
:::

## Pick a Theme

The theme list at the top of the sidebar changes Astryx's colors. **Dark**
is the default. **Night** turns everything red to protect your night vision
at the telescope. **Light** is easier to read indoors, and **Matrix** and
**Flat** are there for anyone who likes them.

The list beside it sets the text size, from 8 to 26 pixels. 16 is the
default; pick a larger size if the text is hard to read on your screen.

In the desktop app, the **Window Size** list below them sets the window to
a preset size, from **Small** for a laptop to **Largest** for a 4K screen,
and the text size to one that suits it; you can change the text size
afterwards. A preset never makes the window bigger than your screen. Once
you've resized the window, or after a couple of minutes, the list shows the
window's current width and height.

## Related

- [Introduction](introduction.md): what each view is for.
- [Backup and Restore](backup-restore.md): keeping your locations, equipment,
  and logs safe.
- [Viewfinder](viewfinder.md): seeing your field of view on a target.
