# The Target Database {.appendix}

This appendix describes where Astryx's targets come from and what the
database holds. The statistics are based on target database t1796534818,
generated on December 6, 2026, which holds 14,134 targets.

## Sources

The database was compiled from two main sources: the Saguaro Astronomy Club
Deep Sky Database, and the OpenNGC database compiled by Mattia Verga, which
also covers the IC catalog. Van den Bergh's catalog of reflection nebulae
comes from the VizieR catalog service. Targets from other sources were
merged in, and
a supplementary file adds targets the main sources lack and extra details,
such as common names, that make targets easier to find.

When the sources were merged, duplicate entries were combined so that no
data was lost. An object that appears in several catalogs still has one
entry per catalog, and each entry lists the others in its Other Info field.
The Orion Nebula, for example, is both M 42 and NGC 1976. In all, 2,386
targets share an object with at least one other entry. Filter results show
each such object once, under its most familiar catalog, so the same object
doesn't fill the list twice. A name search still finds every entry (see
[Finding Targets](target-selection.md)).

Some targets have only one of the two sizes. Where a target had a maximum
size but no minimum, or the reverse, the value it had was copied to the
other. Those targets look circular, with the same minimum and maximum size.

11,584 targets (82%) also have a position angle: which way the long axis
points, in degrees from north through east, from OpenNGC. The Viewfinder draws a
target's ellipse along it. A target without one is drawn as a circle.

## Catalogs

| Catalog | Targets |
|:-------------|-------:|
| NGC | 8,221 |
| IC | 4,730 |
| Sharpless | 313 |
| Barnard | 169 |
| vdB (van den Bergh reflection nebulae) | 157 |
| LDN (Lynds Dark Nebulae) | 127 |
| Messier | 110 |
| Caldwell | 109 |
| Abell | 108 |
| Extra | 44 |
| Arp | 18 |
| Minor Planet | 17 |
| Planet | 7 |
| Exotic | 4 |

## Types

| Type | Targets |
|:-------------|-------:|
| Galaxy | 11,427 |
| Open cluster | 700 |
| Emission nebula | 520 |
| Galaxy cluster | 313 |
| Dark nebula | 297 |
| Globular cluster | 273 |
| Planetary nebula | 230 |
| Reflection nebula | 194 |
| Cluster with nebulosity | 81 |
| Stars | 52 |
| Supernova remnant | 22 |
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
| Under 1 | 4,810 | 34.0% | 92.9% |
| 1 to 2 | 5,315 | 37.6% | 90.8% |
| 2 to 3 | 1,423 | 10.1% | 86.3% |
| 3 to 4 | 609 | 4.3% | 71.4% |
| 4 to 10 | 1,069 | 7.6% | 35.6% |
| 10 to 30 | 532 | 3.8% | 15.4% |
| 30 to 100 | 260 | 1.8% | 0.8% |
| 100 and over | 116 | 0.8% | 2.6% |

82% of targets are under 3′. At the default Min Size of 4′, 1,977 targets
remain. Above 10′, most targets are nebulae and star clusters, but 117
galaxies and galaxy clusters are larger than that, and some of them are
superb imaging targets.

## Magnitudes

Magnitudes are visual (V) magnitudes. About 3,600 faint galaxies have only
a blue (B) magnitude in OpenNGC; theirs is that value converted to visual,
by the typical difference between the two for galaxies, and is good to a
few tenths of a magnitude.

1,306 targets have no magnitude: 427 of the 520 emission nebulae, all of
the dark nebulae, most reflection nebulae, and only 78 galaxies. The Limiting Mag filter always
keeps targets that have no magnitude.

## Using This

Unless you're hunting small galaxies, set a minimum size, and tick only the
types you want to image. Otherwise galaxies fill the list. To come back to
the same set of targets without filtering again, save it with **Create
Imaging Program** (see [Finding Targets](target-selection.md)).
