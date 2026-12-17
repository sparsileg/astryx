#!/usr/bin/env python3
"""Print the Target Database appendix's figures from the shipped database.

Usage: guide/target-stats.py [targets.csv]   (default: the CSV named in
src/data/targets-meta.json). Paste the output into
guide/chapters/appendix-target-database.md after each database update
(Issue #417).

Counts what the app shows: type names from OBJECT_TYPES in config.js, and
sizes from Size_max (or Size_min when it's the only one, as the database
copies the value it has to the other).
"""

import csv
import json
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'src' / 'data'
CONFIG = ROOT / 'src' / 'js' / 'config.js'

# Size bands in arcminutes, as the appendix's Sizes table shows them
BANDS = [(0, 1, 'Under 1'), (1, 2, '1 to 2'), (2, 3, '2 to 3'), (3, 4, '3 to 4'),
         (4, 10, '4 to 10'), (10, 30, '10 to 30'), (30, 100, '30 to 100'),
         (100, float('inf'), '100 and over')]
SMALL = 3          # "x% of targets are under 3′"
MIN_SIZE = 4       # the default Min Size filter
LARGE = 10         # "galaxies and galaxy clusters larger than 10′"
GALAXY_TYPES = {'GALXY', 'GALCL'}


def object_types():
    text = CONFIG.read_text()
    block = re.search(r'const OBJECT_TYPES = \{(.*?)\};', text, re.S).group(1)
    return dict(re.findall(r"'([^']+)':\s*'([^']+)'", block))


def number(value):
    try:
        return float(value)
    except ValueError:
        return None


def size(row):
    big, small = number(row['Size_max']), number(row['Size_min'])
    return big if big is not None else small


def table(title, rows):
    print(f'| {title} | Targets |\n|:-------------|-------:|')
    for name, count in rows:
        print(f'| {name} | {count:,} |')
    print()


def main():
    meta = json.loads((DATA / 'targets-meta.json').read_text())
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DATA / meta['filename']
    with open(path, newline='', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    types = object_types()
    total = len(rows)

    if len(sys.argv) == 1:
        generated = datetime.strptime(meta['generated'], '%Y-%m-%d %H:%M:%S UTC').replace(tzinfo=timezone.utc)
        print(f"Database t{meta['version']}, generated on {generated:%B} {generated.day}, {generated.year}, "
              f"holds {total:,} targets (targets-meta.json says {meta['count']:,}).\n")

    # A target with a twin carries its group's name (Issue #477)
    shared = sum(1 for r in rows if r['Group'])
    print(f'Targets that share an object with another entry: {shared:,}\n')

    table('Catalog', Counter(r['Catalogue'] for r in rows).most_common())
    table('Type', [(types.get(code, code), n) for code, n in Counter(r['Type'] for r in rows).most_common()])

    sized = [(size(r), r) for r in rows]
    smallest = min(sized, key=lambda s: s[0])
    largest = max(sized, key=lambda s: s[0])
    for label, (value, r) in (('Smallest', smallest), ('Largest', largest)):
        print(f"{label}: {r['Object']} ({types.get(r['Type'], r['Type'])}), {value:g}′")
    print()

    print('| Size (arcminutes) | Targets | Share | Galaxies |\n|:-----------|-------:|-------:|-------:|')
    for low, high, label in BANDS:
        band = [r for s, r in sized if low <= s < high]
        galaxies = sum(1 for r in band if r['Type'] == 'GALXY')
        print(f'| {label} | {len(band):,} | {len(band) / total:.1%} | {galaxies / len(band):.1%} |')
    print()

    under = sum(1 for s, _ in sized if s < SMALL)
    print(f'Under {SMALL}′: {under / total:.0%}')
    # The app filters each record, then shows one per object: twins share
    # their Group (TargetFilter.deduplicateTwins, DataManager.twinKey)
    passing = {r['Group'] or r['Object'] for s, r in sized if s >= MIN_SIZE}
    print(f'At least {MIN_SIZE}′: {len(passing):,} objects')
    print(f'Galaxies and galaxy clusters over {LARGE}′: '
          f"{sum(1 for s, r in sized if s > LARGE and r['Type'] in GALAXY_TYPES):,}\n")

    no_mag = [r for r in rows if number(r['Mag']) is None]
    by_type = Counter(r['Type'] for r in no_mag)
    print(f'No magnitude: {len(no_mag):,} of {total:,}')
    for code in ('GALXY', 'BRTNB', 'DRKNB'):
        all_of_type = sum(1 for r in rows if r['Type'] == code)
        print(f'  {types[code]}: {by_type[code]:,} of {all_of_type:,}')


if __name__ == '__main__':
    main()
