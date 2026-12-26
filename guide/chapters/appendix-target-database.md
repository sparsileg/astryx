# The Target Database {.appendix}

This appendix describes where Astryx's targets come from and what the
database holds. The statistics are based on target database t1798260612,
generated on December 26, 2026, which holds 15,683 targets.

## Sources

The database was compiled from two main sources: the Saguaro Astronomy Club
Deep Sky Database, and the OpenNGC database compiled by Mattia Verga, which
also covers the IC catalog. Van den Bergh's catalog of reflection nebulae,
Green's catalog of supernova remnants and Lynds' catalogs of dark and
bright nebulae come from the VizieR catalog service; of Green's 310
remnants, only the 96 seen in visible light are targets, and of Lynds'
nebulae, the larger and more prominent ones and those with a common
name. Planetary nebulae come from the HASH PN database: every confirmed or
likely planetary north of declination −30° and at least 1′ across that the
other sources lack is a PNe target, and the planetaries already present
carry their PN G name in Other Info. Targets from other sources were
merged in, and
a supplementary file adds targets the main sources lack and extra details,
such as common names, that make targets easier to find.

When the sources were merged, duplicate entries were combined so that no
data was lost. An object that appears in several catalogs still has one
entry per catalog, and each entry lists the others in its Other Info field.
The Orion Nebula, for example, is both M 42 and NGC 1976. In all, 3,027
targets share an object with at least one other entry. Filter results show
each such object once, under its most familiar catalog, so the same object
doesn't fill the list twice. A name search still finds every entry (see
[Finding Targets](target-selection.md)).

Some targets have only one of the two sizes. Where a target had a maximum
size but no minimum, or the reverse, the value it had was copied to the
other. Those targets look circular, with the same minimum and maximum size.

11,590 targets (74%) also have a position angle: which way the long axis
points, in degrees from north through east, from OpenNGC. The Viewfinder draws a
target's ellipse along it. A target without one is drawn as a circle.

Each nebula's type (emission, reflection, planetary, supernova remnant) was
checked against published catalogs and papers. Many nebulae have both
glowing gas and dust that reflects starlight; a target has one type, that of
its main part. For 387 small or obscure nebulae nothing published settles
the type, and they keep the one their source gives.

## Imaging Notes

498 objects have an imaging note, shown in Target Details as Astryx's note
(see [Finding Targets](target-selection.md)). The notes are written for
Astryx, with their facts checked against published papers, reference
articles and the database itself.

## Catalogs

| Catalog | Targets |
|:-------------|-------:|
| NGC | 8,225 |
| IC | 4,732 |
| LDN (Lynds Dark Nebulae) | 659 |
| LBN (Lynds Bright Nebulae) | 624 |
| Sharpless | 313 |
| PNe (HASH planetary nebulae) | 270 |
| Barnard | 169 |
| vdB (van den Bergh reflection nebulae) | 157 |
| Messier | 110 |
| Caldwell | 109 |
| Abell | 108 |
| SNR (Green's supernova remnants) | 96 |
| Extra | 67 |
| Arp | 18 |
| Minor Planet | 17 |
| Planet | 7 |
| Exotic | 2 |

## Types

| Type | Targets |
|:-------------|-------:|
| Galaxy | 11,429 |
| Emission nebula | 959 |
| Dark nebula | 829 |
| Open cluster | 709 |
| Planetary nebula | 523 |
| Galaxy cluster | 322 |
| Reflection nebula | 322 |
| Globular cluster | 273 |
| Supernova remnant | 129 |
| Cluster with emission nebula | 90 |
| Stars | 51 |
| Cluster with reflection nebula | 22 |
| Minor planet | 17 |
| Planet | 7 |
| Quasar | 1 |

## Sizes

Every target has a size. The smallest is the planetary nebula IC 5117, at
0.02′ (about 1 arcsecond). The largest is the emission nebula Sh 2-109, at
1,080′ (18°).

Most targets are small, and most small targets are galaxies:

| Size (arcminutes) | Targets | Share | Galaxies |
|:-----------|-------:|-------:|-------:|
| Under 1 | 4,809 | 30.7% | 92.9% |
| 1 to 2 | 5,452 | 34.8% | 88.5% |
| 2 to 3 | 1,501 | 9.6% | 81.9% |
| 3 to 4 | 654 | 4.2% | 66.5% |
| 4 to 10 | 1,376 | 8.8% | 27.8% |
| 10 to 30 | 1,063 | 6.8% | 7.7% |
| 30 to 100 | 605 | 3.9% | 0.3% |
| 100 and over | 223 | 1.4% | 1.3% |

75% of targets are under 3′. At the default Min Size of 4′, 2,543 objects
remain (a target listed under several names counts once). Above 10′, most
targets are nebulae and star clusters, but 119 galaxies and galaxy
clusters are larger than that, and some of them are superb imaging
targets.

## Magnitudes

Magnitudes are visual (V) magnitudes. About 3,600 faint galaxies have only
a blue (B) magnitude in OpenNGC; theirs is that value converted to visual,
by the typical difference between the two for galaxies, and is good to a
few tenths of a magnitude.

2,782 targets have no magnitude: 839 of the 959 emission nebulae, all of
the dark nebulae, nearly all the PNe planetaries, most reflection nebulae
and supernova remnants, and only 80 galaxies. The Limiting Mag filter always
keeps targets that have no magnitude.

## Using This

Unless you're hunting small galaxies, set a minimum size, and tick only the
types you want to image. Otherwise galaxies fill the list. To come back to
the same set of targets without filtering again, save it with **Create
Imaging Program** (see [Finding Targets](target-selection.md)).
