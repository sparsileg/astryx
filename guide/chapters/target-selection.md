# Finding Targets

::: {.note title="At a glance"}
What's worth imaging? **Target Selection** is where you find out. Search the
database by name when you know what you want, or filter it by catalog, type, the
month it's well placed, size, and brightness when you're looking for ideas.
Click a result to see its details, pin it, add it to your To Do List, or
send the whole list to the Target Optimizer.
:::

## What You'll See

Open **Target Selection** in the sidebar. The view has two cards:

- **Target Search & Filter**, on the left, is where you say what you're
  looking for: a name in the search box at the top, or the filters below it.
- **Results**, on the right, lists the matching targets. Clicking one opens
  its details over the list.

Until you change them, the filters are at their defaults (every catalog
and type, any month, the size and magnitude limits from your Settings, and
Notes at Any),
so the Results card already shows a list.

::: {.shot id="target-selection-overview"}
Target Selection with Type set to emission nebulae, Visibility set to the
current month, and the Results card showing the list.
:::

## Search by Name

Type in **Target Name** at the top of the Target Search & Filter card.
Opening Target Selection from the sidebar puts the cursor there, with what's
in it selected, so you can type a new name at once.
Searching starts once you've typed two characters, and the results update as
you type.

Astryx looks for what you type in each target's designation, its common
names, and its other designations, so all of these work:

- A designation: **M 31**, **NGC 7000**, **Sh 2-155**. You can leave out the
  space: **M31** finds M 31. A designation also finds the object under its
  other entries: **IC 443** and **Sh 2-248** both find the Jellyfish Nebula,
  which is also SNR G189.1+03.0. A designation that's only one of a
  target's other names, from a catalog Astryx doesn't keep as its own, finds
  the target too, listed under the name you typed: **UGC 3918** lists
  UGC 3918, which is C 7 and NGC 2403.
- A common name or part of one: **Rosette**, **Veil**, **Horsehead**.
- A word: **nebula** finds every target with "nebula" in a name.

An exact match comes first, then names that start with what you typed, then
the rest.

A search lists only the matches that pass the filters below, so you can
tick a few catalogs and types and then search within them. Changing a filter
runs the search again; clearing the search box shows the filter results.
An object in several catalogs is listed once, under the name you typed when
you typed one of its designations (**NGC 1952** lists NGC 1952), otherwise
under its first catalog in the order given below (**crab** lists M 1). Its
other names follow in brackets.

When Visibility, Min Size, Limiting Mag or Notes leave matches out, the Results
card says how many, such as **3 more matches outside the limits**. The
default Min Size and Limiting Mag hide small and faint targets, so this is
often why a search finds less than you expect. **Show all** sets Visibility
to Any month, blanks Min Size and Limiting Mag, sets Notes to Any,
blanks Notes contain, and lists them; the catalogs
and types you ticked stay as they are.

When matches are only in catalogs or types you haven't ticked, the Results
card names them, such as **M 47 is in Messier and NGC, which aren't ticked**,
so an empty result doesn't mean the object isn't in the database.

::: tip
**Data to search** above the search box chooses between **All Targets** and
your **To Do List**. Switch it to To Do List to find something you saved
earlier without wading through the whole database. It works the same way for
the filters.
:::

## Filter the Database

The filters sit below the search box. Set any combination; the Results card
updates each time you change one. There's no Apply button.

| Filter | What it keeps |
|:-------|:--------------------------|
| Catalog | Targets from the catalogs you tick. Use **Select All** and **Select None** at the top of the list. |
| Type | Targets of the types you tick, such as Emission nebula or Galaxy. **Emission nebula** also keeps the clusters with an emission nebula, and **Reflection nebula** those with a reflection nebula. **Select All** and **Select None** work here too. |
| Visibility | Targets that are well placed from your location in the month you choose. **Any month** turns this filter off. |
| Min Size (′) | Targets at least this large, in arcminutes. It starts at the Min Target Size in Settings. Leave it blank to include every size. |
| Limiting Mag | Targets at least this bright. Lower numbers are brighter. It starts at the Limiting Magnitude in Settings. Leave it blank to include every magnitude. |
| Notes | **Has a Note** keeps the targets with an imaging note, **Astryx's Note** those with one that comes with Astryx, and **My Note** those you wrote one for (see [Imaging Notes](#imaging-notes)). **Any** turns this filter off. |
| Notes contain | Targets whose imaging note has this text, in capitals or not. With **Astryx's Note** or **My Note** chosen in Notes, only those notes are searched. Leave it blank to turn this filter off. Desktop app only. |

**Reset**, below the filters, puts every filter back to its default and clears the search box.

A few things about the filters aren't obvious:

- **An empty Catalog or Type list matches nothing.** If you click **Select
  None** and forget to tick anything, the Results card is empty.
- **Visibility depends on your location.** A target counts as well placed in
  a month when, from the location chosen in the sidebar, it spends at least
  two unbroken hours above your **Min Altitude** (in Settings) in full
  darkness on nights in that month.
  Change locations and the list changes with it. With **Any month**, the
  list includes targets that never rise high enough to image from where you
  are.
- **Size uses a target's larger dimension.** A 20′ × 3′ edge-on galaxy
  passes a 10′ minimum.
- **Targets with no magnitude always pass Limiting Mag.** About 2,800
  targets have no magnitude, most emission and reflection nebulae and all
  dark nebulae among them, so a strict magnitude limit doesn't hide them.
- **A cluster with a nebula has its own type**, **Cluster with emission
  nebula** or **Cluster with reflection nebula**. Tick only that to leave
  out the nebulae without a cluster. Unticking it doesn't hide these
  clusters while Emission nebula or Reflection nebula is ticked.
- **Notes contain looks for the text exactly as typed**, so **dual-band**
  finds the notes that suggest that filter and **dual band** doesn't. The
  other filters still apply: blank Min Size and Limiting Mag to search the
  notes of small and faint targets too.
- **Planets and minor planets always pass Min Size and Limiting Mag.** You
  don't frame a planet by its size, so tick Planet or Minor Planet under
  Catalog and they're listed whatever the two limits are.

::: why
You open the list and it never seems to end. The database is mostly small galaxies: about 11,400 of its over 15,000 targets
are galaxies, and most of those are under 3′ across. With every type ticked
and no size limit, the list is a wall of faint smudges. Ticking only the
types you image and setting a minimum size that suits your field of view
turns thousands of results into a few hundred worth considering.
:::

::: {.shot id="target-selection-filters"}
The Target Search & Filter card with the Type list open, showing Select All,
Select None, and the ticked types.
:::

## Reading the Results

The line above the list says how many targets matched, for example
"Showing 15 of 412 unique results". The list loads more as you scroll.

Each row shows the target's designation, its type, its common name if it has
one, its other designations in brackets after the common name, and its
constellation. After a name search, the other designations it matched are
highlighted, so a search for **LBN** shows each target's LBN number. Three
small badges sit next to the name:

| Badge | Meaning |
|:-----|:----------------------|
| Pin | Filled when the target is pinned. |
| Box | Ticked when the target is on your To Do List. |
| Circle | Empty: no Imaging Log project. Half filled: a project in progress. Filled: a completed project. |

A small page before the badges marks a target with an imaging note: filled
for one you wrote, outlined when only Astryx has one. Click it to open the
target's details.

A dimmed badge means it doesn't apply. The badges check every designation a
target has, so M 42 shows the same badges as NGC 1976.

::: note
Many objects are in more than one catalog: M 42 is also NGC 1976, and the
Cave Nebula is both Sh 2-155 and C 9. When the database links two entries
like this, filter results show the object once, under the first catalog in
this order: Messier, NGC, IC, Sharpless, Caldwell, Barnard, Arp, Abell,
vdB. A name search finds an object under whichever name you know, and lists
it under that name.
:::

Filter results come in a random order, and the order changes each time the
filters change. That's deliberate: with hundreds of results, a fixed order
would always put the same targets at the top. Search results are in order of
how well they match.

## Target Details

Click a result and two things happen: the target becomes the Current Target
(see [Introduction](introduction.md)), and its **Target Details** window
opens. It's the same window you get by clicking a target anywhere else in
Astryx.

The window's header has two buttons:

- **Pin** adds the target to your Pinned Targets in the sidebar. Pin the
  targets you want to image next; the Sequence Planner plans the night
  around them. Once it's pinned, the button reads **Unpin**.
- **Add to To Do List** adds it to your To Do List, the longer list of
  targets you'd like to image someday. Once it's there, the button reads
  **Remove from To Do List**.

Below the header are five sections:

| Section | What it shows |
|:------|:------------------------|
| Designation | Name, Type, Common Name, Other Info (other designations), Catalog, and Constellation. The name, type, and common names link to Wikipedia. |
| Visual Information | Max Size and Min Size in arcminutes, Position Angle (which way the long axis points, in degrees from north through east), Magnitude, and Surface Brightness. A dash means the database has no value. |
| Coordinates | Right Ascension and Declination (J2000), the same as in the Viewfinder and most capture and plate-solving software. |
| Observability from *your location* | Criteria, Peak Altitude, Best Month, the months it's Observable, and when these were Calculated. |
| Imaging Notes | Astryx's note on imaging the target, if it has one, and your own. |

The **Best Month** is when the target is best placed for imaging from your
location: high in the sky around midnight, with plenty of dark hours.
**Observable** is the run of months it's well placed at all, the same months
the Visibility filter uses. If a target never gets high enough, the section
says "Not observable with current criteria".

**Minor planets** (Ceres, Vesta, Apophis and the others in the Minor
Planet catalog, with the dwarf planets Pluto, Haumea, Makemake and Eris)
move against the stars from night to night. In the desktop app, Target
Details works out where one is now, from its orbit at the Minor Planet
Center (fetched again once a week; offline, the saved one is used): its
Right Ascension and Declination, its altitude and azimuth from your
location, the orbit's epoch, and how far to trust the position. Without an
orbit, and in the web app for now, they read "Changes nightly".

**Planets** (Mercury to Neptune, in the Planet catalog) move too. Target
Details works out where one is now, in the web app and the desktop app
alike, from published planetary theory, with nothing to fetch: its
Right Ascension and Declination, its altitude and azimuth from your
location, and how far to trust the position (about an arcminute). A
planet's Magnitude is at its brightest.

For both, the Observability section gives, in place of the Best Month,
tonight's peak altitude and time and the longest stretch above your Min
Altitude in darkness, worked out where it is through the night. **Angular
Size** is how wide it looks at that peak, in arcseconds (Saturn's is its
globe, without the rings), and **Speed** is how fast it moves against the
stars then, in arcseconds an hour: divide your image scale by it for the
hours a sub can run before the target moves one pixel. An asteroid whose
diameter hasn't been measured has no Angular Size. Selecting
one makes it the Current Target. Daily Visibility, Yearly Observability,
the To Do List, the Viewfinder, the Sequence Planner and the Imaging Log's
Angle from Moon place it where it is at each time they work out, seen from
your location.
A minor planet needs its orbit for that: in the desktop app it's fetched
when a view needs it ("Fetching the orbit…" meanwhile); in the web app, and
with no orbit, those views say so in place of its times. Close to the
Earth a minor planet's position is approximate, and the views say so.
Best Months and the Target Optimizer still leave them out; the To Do
List's Planets' Year shows their best nights over the next twelve months.

Close the window with **Close** or the Esc key. The results list is still
underneath.

### Imaging Notes

More than 500 objects, every planet and minor planet among them, come with
a note from Astryx: what the numbers don't tell you about imaging them. IC 63's says that it has both glowing
hydrogen and dust reflecting starlight, which filters suit each, and that Gamma Cassiopeiae is
close enough to cause halos. These notes are part of the target database.
You can't change them, and a database update can bring new ones.

Add your own to any target:

1. Click **Add My Note**. If the target has one already, click **Edit** in it.
2. Type the note. Its line breaks are kept.
3. Click **Save**, or **Cancel** to leave things as they were. Closing the
   window without saving loses what you typed.

To delete your note, click **Edit**, clear the text, and click **Save**.

A long note shows its first lines, with **Show more** below them. A note belongs to
the object, so one you write for M 42 also shows at NGC 1976, with
"Written for M 42" under it. A database update doesn't touch your notes,
and they're in your backups as **Target Notes**.

::: {.shot id="target-selection-detail"}
The Target Details window for M 31, showing the Pin and Add to To Do List
buttons and the Observability section.
:::

## Doing Something With the Results

The two buttons in the Results card's header act on every target in the
list, not only the ones you can see. They're hidden when no targets match
the filters:

- **Send to Optimizer** hands the list to the [Target
  Optimizer](target-optimizer.md), which picks
  the best of them for a given night. Open **Target Optimizer** and choose
  **Filter Targets** as its source. [Your First Night](first-night.md)
  walks through this.
- **Create Imaging Program** saves the list as a program in the [Imaging
  Log](imaging-log.md),
  for working through a set of targets over many nights. For example, to
  image every Messier object, click **Reset**, tick only Messier in
  **Catalog**, and clear **Min Size (′)** and **Limiting Mag**. Then click
  **Create Imaging Program** and name it "Messier Catalog". Click
  **Create**; Astryx opens the Imaging Log's Programs tab. A program
  can hold up to 199 targets, so narrow the filters first if the list is
  longer.

## Tips

::: tip
Pinned Targets are for tonight; the To Do List is for someday. Add anything
that catches your eye to the To Do List as you browse, and pin only what
you'll image next. When you sit down to plan, the To Do List gives the
Target Optimizer a ready-made list to choose from.
:::

::: tip
You want to know what is in season right now. To see what's in season, set **Visibility** to the current month, tick the
types you image, and click a few results. The Peak Altitude and Best Month
in each target's details tell you whether this month is the start, the middle,
or the end of the target's season.
:::

## Related

- [Your First Night](first-night.md): from a filtered list to a plan for
  tonight.
- [To Do List](todo-list.md): your shortlist, and what on it you can image
  tonight.
- [Target Optimizer](target-optimizer.md): ranking a filtered list for a
  night.
- [Getting Started](getting-started.md): the Settings that set the
  starting size and magnitude limits.
- [The Target Database](appendix-target-database.md): where the targets come
  from, and what the database holds.
- [Best Month Calculation](appendix-best-months.md): how the Best Month and the
  Observable months are worked out.
