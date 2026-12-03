/**
 * astro-target.js
 * Target visibility calculations (rise, set, visibility windows)
 *
 * Accuracy:
 * - Rise/set/visibility search functions are quantized to
 *   APP_CONFIG.TARGET_SEARCH_STEP_SIZE (1 min) — reported times can be
 *   off by up to one step from the true crossing.
 * - findTargetRise/findTargetSet track a single rise and a single set;
 *   a below-threshold dip between two visible segments is handled
 *   separately by findVisibilityDip (see Issue #251).
 * - A moving target (getTargetPosition) is placed at its position for each
 *   time sampled (Issue #462); its position's own limits are in
 *   astro-minor-planet.js and astro-planet.js. findTargetTransit finds its
 *   transit to well under the search step; scanVisibility checks it at
 *   every step, the sky's turning being no bound on its altitude's change.
 */

/**
 * Whether a target's RA/Dec is where it is. A type in
 * APP_CONFIG.NO_FIXED_POSITION_TYPES (planets, minor planets) moves night
 * to night, and the catalogue holds a placeholder for it (Issue #374): its
 * position comes from getTargetPosition. A record without a type (a saved
 * reference) keeps its position.
 * @param {Object} target - a catalogue record, with its type
 * @returns {boolean}
 */
function hasFixedPosition(target) {
    return !APP_CONFIG.NO_FIXED_POSITION_TYPES.includes((target.type ?? '').toUpperCase());
}

/**
 * Where a target is, in the form every astro-*.js function taking a
 * target's raHours, decDeg takes it (Issue #462): a fixed target's catalogue
 * RA/Dec; for a major planet, or a minor planet with an orbit, its track,
 * jd => { ra, dec, distance, ... } seen from the observer (topocentric), as
 * ra, with dec null (positionAt in astro-core.js).
 * @param {Object} target - a catalogue record, with its type
 * @param {Object|null} observer - { latitude, longitude, elevation }; null
 *   for positions from the Earth's centre
 * @param {Object|null} orbit - a minor planet's elements (MinorPlanetOrbits)
 * @returns {Object|null} { ra, dec }, or null for a minor planet without an orbit
 */
function getTargetPosition(target, observer, orbit = null) {
    if (hasFixedPosition(target)) return { ra: target.ra, dec: target.dec };
    let at;
    if (isMajorPlanet(target)) {
        at = getPlanetTrack(target.object, observer);
    } else if (orbit) {
        at = getMinorPlanetTrack(orbit, observer);
    } else {
        return null;
    }
    // A search asks for the same instant more than once in a row
    // (visibility, then altitude), so the last position is kept
    let lastJD = null;
    let last = null;
    const track = jd => {
        if (jd !== lastJD) {
            last = at(jd);
            lastJD = jd;
        }
        return last;
    };
    return { ra: track, dec: null };
}

/**
 * Find when target rises above minimum altitude (and horizon if provided) within search window
 * General-purpose version with explicit start/end times
 * @param {number} startJD - Search window start (Julian Date)
 * @param {number} endJD - Search window end (Julian Date)
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @param {number} minAltitude - Minimum altitude threshold (degrees)
 * @param {Array} horizonArray - Optional array of {azimuth, elevation} points for horizon profile
 * @returns {number|null} JD when target rises, or null if not found
 */
function findTargetRise(startJD, endJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray = null) {
    const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    let jd = startJD;

    // Check initial visibility
    let prevVisible = isVisibleAt(startJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);

    // Search through window for crossing from not visible to visible
    while (jd <= endJD) {
        const isVisible = isVisibleAt(jd, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);

        // Detect crossing from not visible to visible
        if (!prevVisible && isVisible) {
            return jd;
        }

        prevVisible = isVisible;
        jd += stepSize;
    }

    return null;
}

function findTargetSet(startJD, endJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray = null) {
    const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    let jd = startJD;
    let lastSetJD = null; // Track the LAST set time

    // Check initial visibility
    let prevVisible = isVisibleAt(startJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);

    // Search through entire window, tracking the LAST set time
    while (jd <= endJD) {
        const isVisible = isVisibleAt(jd, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);

        // Detect crossing from visible to not visible
        if (prevVisible && !isVisible) {
            lastSetJD = jd; // Update to latest set time
        }

        prevVisible = isVisible;
        jd += stepSize;
    }

    // Check if target is still visible at end of window
    const visibleAtEnd = isVisibleAt(endJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);

    // If visible at end, any earlier set was temporary (obstruction) - return null
    if (visibleAtEnd) {
        Log.debug(`  Target visible at end of window - no final set`);
        return null;
    }

    if (!lastSetJD) {
        Log.debug(`  No set found - target stays invisible throughout`);
    }
    return lastSetJD; // Return the LAST set time found
}

/**
 * Every stretch of a window the target is visible (above minAltitude and the
 * horizon profile), from one pass (Issue #315). A stretch under way at the
 * start begins there, one still under way at the end ends there; a target
 * that dips, or goes behind a horizon feature, has more than one (Issue #380).
 * The stretches are those a check at every search step finds, but steps
 * where the target is too far below the lowest point of the horizon (or
 * above its highest) to have crossed it are skipped, which is most of
 * them (Issue #405).
 * @param {number} startJD - Search window start (Julian Date)
 * @param {number} endJD - Search window end (Julian Date)
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @param {number} minAltitude - Minimum altitude threshold (degrees)
 * @param {Array} horizonArray - Optional horizon profile
 * @returns {Array<{startJD:number, endJD:number}>} In time order; empty when
 *   the target is never visible
 */
function scanVisibility(startJD, endJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray = null) {
    const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    const coarse = APP_CONFIG.VISIBILITY_SCAN_COARSE_STEPS;
    const isVisible = jd => isVisibleAt(jd, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);

    // The search steps, added up as the every-step scan made them
    const steps = [];
    for (let jd = startJD; jd <= endJD; jd += stepSize) steps.push(jd);
    if (steps.length === 0) return [];

    // Below `low` the target is hidden whatever its azimuth, at or above
    // `high` it's visible (no profile is a flat horizon at 0°, as in isVisibleAt)
    const elevations = horizonArray?.length > 0 ? horizonArray.map(p => p.elevation) : [0];
    const low = Math.max(minAltitude, Math.min(...elevations));
    const high = Math.max(minAltitude, Math.max(...elevations));
    // The most altitude can change in a search step: the sky turns 360.99°
    // a day, and altitude changes no faster than that (Issue #405). A moving
    // target adds its own motion, so every step is checked (Issue #462)
    const maxChangePerStep = typeof raHours === 'function' ? Infinity : 360 / SIDEREAL_DAY_RATIO * stepSize;
    const altitudeAt = jd => getAltitude(jd, raHours, decDeg, latitude, longitude);

    const stretches = [];
    let stretchStartJD = null;
    const visit = jd => {
        const visibleNow = isVisible(jd);
        if (visibleNow && stretchStartJD === null) {
            stretchStartJD = jd;
        } else if (!visibleNow && stretchStartJD !== null) {
            stretches.push({ startJD: stretchStartJD, endJD: jd });
            stretchStartJD = null;
        }
    };
    // Visit the steps after `from` up to `to` in order, skipping a stretch
    // where getting from either end to `low` or `high` and back takes more
    // change than it allows (every step there is as the first), and halving
    // one that might change
    const visitBetween = (from, to, altitudeFrom, altitudeTo) => {
        const maxChange = maxChangePerStep * (to - from) + 1e-9;
        if (altitudeFrom < low && altitudeTo < low && (low - altitudeFrom) + (low - altitudeTo) > maxChange) return;
        if (altitudeFrom >= high && altitudeTo >= high && (altitudeFrom - high) + (altitudeTo - high) > maxChange) return;
        if (to - from === 1) {
            visit(steps[to]);
            return;
        }
        const mid = Math.floor((from + to) / 2);
        const altitudeMid = altitudeAt(steps[mid]);
        visitBetween(from, mid, altitudeFrom, altitudeMid);
        visitBetween(mid, to, altitudeMid, altitudeTo);
    };
    visit(steps[0]);
    let altitudeBefore = altitudeAt(steps[0]);
    for (let from = 0; from < steps.length - 1; from += coarse) {
        const to = Math.min(from + coarse, steps.length - 1);
        const altitudeAfter = altitudeAt(steps[to]);
        visitBetween(from, to, altitudeBefore, altitudeAfter);
        altitudeBefore = altitudeAfter;
    }
    if (stretchStartJD !== null) stretches.push({ startJD: stretchStartJD, endJD });
    return stretches;
}

/**
 * Rise and set of the target's stretch above minimum altitude that matters
 * for a night: the one under way at dusk, or else the first one starting
 * after dusk. Either end may fall outside dusk–dawn. A noon-to-noon search
 * splits a stretch that spans local noon, giving no set or the next day's
 * rise. See Issue #279.
 * @param {number} duskJD - Astronomical dusk (Julian Date), or any time
 *   whose stretch is wanted (findLongestNightVisibility)
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @param {number} minAltitude - Minimum altitude threshold (degrees)
 * @param {Array} horizonArray - Optional horizon profile
 * @returns {{riseJD:number|null, setJD:number|null}} null where the target
 *   doesn't cross within a day (never rises, or never sets)
 */
function findNightVisibility(duskJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray = null) {
    const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    const searchDays = 1;
    const isVisible = jd => isVisibleAt(jd, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);

    const upAtDusk = isVisible(duskJD);
    let riseJD = null;
    if (upAtDusk) {
        // Step back from dusk to the start of this stretch
        for (let jd = duskJD - stepSize; jd >= duskJD - searchDays; jd -= stepSize) {
            if (!isVisible(jd)) {
                riseJD = jd + stepSize;
                break;
            }
        }
    } else {
        riseJD = findTargetRise(duskJD, duskJD + searchDays, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);
    }

    // The stretch ends at the first set after it starts (or after dusk, if
    // the target was up for the whole day before)
    let setJD = null;
    const setSearchStart = riseJD ?? duskJD;
    if (riseJD !== null || upAtDusk) {
        for (let jd = setSearchStart; jd <= setSearchStart + searchDays; jd += stepSize) {
            if (!isVisible(jd)) {
                setJD = jd;
                break;
            }
        }
    }

    return { riseJD, setJD };
}

/**
 * Rise and set of the target's longest visible stretch in a night, the
 * window the Optimizer scores, so Daily Visibility and the To-Do list name
 * the same one; with the night's other stretches (Issue #380). Either end
 * may fall outside dusk–dawn, as in findNightVisibility. A target not up
 * between dusk and dawn gets findNightVisibility's stretch from dusk.
 * @param {number} duskJD - Start of the night (Julian Date)
 * @param {number} dawnJD - End of the night (Julian Date)
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @param {number} minAltitude - Minimum altitude threshold (degrees)
 * @param {Array} horizonArray - Optional horizon profile
 * @returns {{riseJD:number|null, setJD:number|null, otherStretches:Array<{startJD:number, endJD:number}>}}
 *   otherStretches within dusk–dawn, in time order
 */
function findLongestNightVisibility(duskJD, dawnJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray = null) {
    const stretches = scanVisibility(duskJD, dawnJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);
    if (stretches.length === 0) {
        return { ...findNightVisibility(duskJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray), otherStretches: [] };
    }
    // The first of equally long ones, as the Optimizer takes it
    const longest = stretches.reduce((best, s) => (s.endJD - s.startJD > best.endJD - best.startJD ? s : best));
    // Searched from its middle, where the target is up, for its full rise and set
    const { riseJD, setJD } = findNightVisibility((longest.startJD + longest.endJD) / 2, raHours, decDeg,
        latitude, longitude, minAltitude, horizonArray);
    return { riseJD, setJD, otherStretches: stretches.filter(s => s !== longest) };
}

/**
 * Every rise above and set below minimum altitude within a window, for
 * marking a timeline. Rise is the first step above, set the first step
 * below, as in findTargetRise/findTargetSet. See Issue #279.
 * @param {number} startJD - Window start (Julian Date)
 * @param {number} endJD - Window end (Julian Date)
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @param {number} minAltitude - Minimum altitude threshold (degrees)
 * @param {Array} horizonArray - Optional horizon profile
 * @returns {{rises:number[], sets:number[]}} JDs in time order
 */
function findAltitudeCrossings(startJD, endJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray = null) {
    const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    const rises = [];
    const sets = [];
    let prevVisible = null;

    for (let jd = startJD; jd <= endJD; jd += stepSize) {
        const isVisible = isVisibleAt(jd, raHours, decDeg, latitude, longitude, minAltitude, horizonArray);
        if (prevVisible === false && isVisible) rises.push(jd);
        if (prevVisible === true && !isVisible) sets.push(jd);
        prevVisible = isVisible;
    }

    return { rises, sets };
}

/**
 * A target's lowest altitude in a day, at lower culmination: |lat + dec| − 90.
 * At or above minAltitude, it never sets below it (Issue #375).
 * @param {number} decDeg - Declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @returns {number} Altitude (degrees)
 */
function getLowestAltitude(decDeg, latitude) {
    return Math.abs(latitude + decDeg) - 90;
}

/**
 * Minutes of darkness the horizon profile costs: between dusk and dawn, the
 * target at or above minAltitude but behind the horizon (Issue #377)
 * @param {number} duskJD - Astronomical dusk
 * @param {number} dawnJD - Astronomical dawn
 * @param {number|Function} raHours - Right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @param {number} minAltitude - Minimum altitude threshold (degrees)
 * @param {Array} horizonArray - Horizon profile
 * @returns {number} Whole minutes
 */
function getBlockedMinutes(duskJD, dawnJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray) {
    const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    let blockedSteps = 0;
    for (let jd = duskJD; jd < dawnJD; jd += stepSize) {
        const { altitude, azimuth } = getAltAz(jd, raHours, decDeg, latitude, longitude);
        if (altitude >= minAltitude && altitude < getHorizonElevationAtAzimuth(azimuth, horizonArray)) {
            blockedSteps++;
        }
    }
    return Math.round(blockedSteps * stepSize * 1440); // minutes per day
}

// Refinements of a moving target's transit: its RA changes by minutes of
// time a day at most, so each one cuts the error a hundredfold (Issue #462)
const TRACK_TRANSIT_ITERATIONS = 3;

// The horizon line's base scan, every 5 minutes across a 24-hour timeline,
// and the bisection steps that pin each kink in it (Issue #425)
const HORIZON_LINE_SCAN_STEPS = 288;
const HORIZON_LINE_BISECT_STEPS = 30;

/**
 * Build (jd, horizonElevation) samples whose straight-line connection
 * reproduces the horizon profile exactly, with no fixed-rate sampling.
 *
 * The drawn line max(minAltitude, horizonElevation(azimuth(t))) only has
 * kinks at: (a) times when the target azimuth crosses a horizon-array
 * breakpoint azimuth, and (b) times when horizon elevation crosses
 * minAltitude. A single shared coarse azimuth scan brackets every (a)
 * crossing; bisection (coarse-then-refine, same pattern as the rise/set
 * searches) pins each to its exact time with the exact breakpoint
 * elevation. (b) crossings are then solved between adjacent samples that
 * straddle minAltitude. The coarse scan doubles as the base grid for the
 * smooth curvature between kinks.
 *
 * Known limitation: a target transiting within ~1° of zenith swings
 * azimuth ~180° in minutes; such a swing inside one coarse step is
 * indistinguishable from the 0/360 wrap jump and is skipped. The old
 * fixed-sampling code had the same blind spot.
 * @param {Array} horizonArray - Horizon profile, {azimuth, elevation} points
 * @param {number} minAltitude - Minimum altitude threshold (degrees)
 * @param {number} startJD - Window start (Julian Date)
 * @param {number} endJD - Window end (Julian Date)
 * @param {number|Function} ra - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} dec - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @returns {Array<{jd:number, elev:number}>} Samples in time order
 */
function getHorizonLineSamples(horizonArray, minAltitude, startJD, endJD, ra, dec, latitude, longitude) {
    const wrap180 = d => ((d % 360) + 540) % 360 - 180;
    const azAt = jd => getAzimuth(jd, ra, dec, latitude, longitude);
    const elevAt = jd => getHorizonElevationAtAzimuth(azAt(jd), horizonArray);

    // 1. Shared coarse scan — also serves as the base grid
    const scan = [];
    for (let i = 0; i <= HORIZON_LINE_SCAN_STEPS; i++) {
        const jd = startJD + (i / HORIZON_LINE_SCAN_STEPS) * (endJD - startJD);
        scan.push({ jd, az: azAt(jd) });
    }

    const samples = scan.map(s => ({
        jd: s.jd,
        elev: getHorizonElevationAtAzimuth(s.az, horizonArray)
    }));

    // 2. Exact breakpoint crossings: for each horizon point, every time
    // the target azimuth crosses it, refined by bisection, pinned to the
    // exact breakpoint elevation.
    for (const hp of horizonArray) {
        for (let i = 1; i < scan.length; i++) {
            const d1 = wrap180(scan[i - 1].az - hp.azimuth);
            const d2 = wrap180(scan[i].az - hp.azimuth);
            if (d1 === 0) {
                samples.push({ jd: scan[i - 1].jd, elev: hp.elevation });
                continue;
            }
            // Sign change that is NOT the antipodal 0/360 wrap jump
            if (Math.sign(d1) !== Math.sign(d2) && Math.abs(d2 - d1) < 180) {
                let lo = scan[i - 1].jd, hi = scan[i].jd, dLo = d1;
                for (let iter = 0; iter < HORIZON_LINE_BISECT_STEPS; iter++) {
                    const mid = (lo + hi) / 2;
                    const dm = wrap180(azAt(mid) - hp.azimuth);
                    if (dm === 0) { lo = mid; hi = mid; break; }
                    if (Math.sign(dm) === Math.sign(dLo)) { lo = mid; dLo = dm; }
                    else { hi = mid; }
                }
                samples.push({ jd: (lo + hi) / 2, elev: hp.elevation });
            }
        }
    }

    samples.sort((a, b) => a.jd - b.jd);

    // 3. Exact max() switch points: where adjacent samples straddle
    // minAltitude, bisect so the drawn corner sits exactly on the line.
    const switches = [];
    for (let i = 1; i < samples.length; i++) {
        const g1 = samples[i - 1].elev - minAltitude;
        const g2 = samples[i].elev - minAltitude;
        if ((g1 < 0 && g2 > 0) || (g1 > 0 && g2 < 0)) {
            let lo = samples[i - 1].jd, hi = samples[i].jd, gLo = g1;
            for (let iter = 0; iter < HORIZON_LINE_BISECT_STEPS; iter++) {
                const mid = (lo + hi) / 2;
                const gm = elevAt(mid) - minAltitude;
                if (gm === 0) { lo = mid; hi = mid; break; }
                if (Math.sign(gm) === Math.sign(gLo)) { lo = mid; gLo = gm; }
                else { hi = mid; }
            }
            switches.push({ jd: (lo + hi) / 2, elev: minAltitude });
        }
    }

    samples.push(...switches);
    samples.sort((a, b) => a.jd - b.jd);
    return samples;
}

/**
 * Calculate noon-to-noon JD window for a given date
 * @param {string} dateStr - Date string in YYYY-MM-DD format
 * @param {number} timezone - Timezone offset in standard time (hours)
 * @param {boolean} isDST - Whether DST is active on this date
 * @returns {Object} { startJD, endJD } - Noon today to noon tomorrow in JD
 */
function getNoonToNoonWindow(dateStr, timezone, isDST) {
    const dateParts = dateStr.split('-');
    const noonJD = TimeUtils.localWallClockToJD(
        parseInt(dateParts[0]),
        parseInt(dateParts[1]) - 1,
        parseInt(dateParts[2]),
        12, timezone, isDST
    );
    const noonNextDayJD = noonJD + 1;

    return { startJD: noonJD, endJD: noonNextDayJD };
}

/**
 * Find when target transits (crosses meridian, RA = LST) within search window
 * @param {number} startJD - Search window start (Julian Date)
 * @param {number} endJD - Search window end (Julian Date)
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number} longitude - Observer longitude (degrees, West is negative)
 * @returns {number|null} JD when target transits, or null if not found
 */
function findTargetTransit(startJD, endJD, raHours, longitude) {
    // Transit: LST == RA. LST advances 24 sidereal hours per sidereal day,
    // i.e. 1 solar day advances LST by 24/0.9972695663 hours. Compute the
    // first transit at/after startJD directly — no scanning.
    const firstTransit = ra => {
        let dh = (ra - getLST(startJD, longitude)) % 24;
        if (dh < 0) dh += 24;
        return startJD + (dh / 24) * SIDEREAL_DAY_RATIO;
    };
    let transitJD;
    if (typeof raHours === 'function') {
        // A moving target: the transit of its RA at the last guess, from
        // its RA at the start (Issue #462)
        transitJD = startJD;
        for (let n = 0; n < TRACK_TRANSIT_ITERATIONS; n++) transitJD = firstTransit(raHours(transitJD).ra);
    } else {
        transitJD = firstTransit(raHours);
    }
    return transitJD <= endJD ? transitJD : null;
}

/**
 * A target's highest altitude in a window and when it is reached (Issue #317).
 * Altitude rises until upper transit and falls after it, so the peak is the
 * culmination altitude when transit falls in the window, otherwise the higher
 * end of the window. The window must be shorter than a sidereal day.
 * @param {number} startJD - Window start (normally astronomical dusk)
 * @param {number} endJD - Window end (normally astronomical dawn)
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees, West is negative)
 * @returns {Object} { altitude: degrees, jd: when }
 */
function getPeakAltitude(startJD, endJD, raHours, decDeg, latitude, longitude) {
    const transitJD = findTargetTransit(startJD, endJD, raHours, longitude);
    if (transitJD !== null) {
        return { altitude: 90 - Math.abs(latitude - positionAt(raHours, decDeg, transitJD).dec), jd: transitJD };
    }
    const startAltitude = getAltitude(startJD, raHours, decDeg, latitude, longitude);
    const endAltitude = getAltitude(endJD, raHours, decDeg, latitude, longitude);
    return startAltitude >= endAltitude ? { altitude: startAltitude, jd: startJD } : { altitude: endAltitude, jd: endJD };
}

/**
 * Hours after solar midnight at which a target transits (0-24): near 0 or
 * near 24 is a transit in the middle of the night. Best Months and Yearly
 * Observability both score transit time with this (Issue #370).
 * @param {number} midnightJD - The night's solar midnight
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number} longitude - Observer longitude (degrees, West is negative)
 * @returns {number} Hours after solar midnight
 */
function getTransitHour(midnightJD, raHours, longitude) {
    // A sidereal day is shorter than a solar day, so a transit always falls within it
    return (findTargetTransit(midnightJD, midnightJD + 1, raHours, longitude) - midnightJD) * 24;
}

/**
 * A night sampled about every DARK_HOURS_STEP_MINUTES from dusk to dawn,
 * held as the cosine and sine of local sidereal time at each sample. Shared
 * by every target on that night, so getHoursAboveAltitude needs no trig per
 * sample.
 * @param {number|null} duskJD - Astronomical dusk, or null for no darkness
 * @param {number|null} dawnJD - Astronomical dawn, or null for no darkness
 * @param {number} longitude - Observer longitude (degrees, West is negative)
 * @returns {Object} { jds: number[], cosLST: number[], sinLST: number[],
 *   stepHours: the hours between samples }, empty without darkness; jds
 *   place a moving target at each sample (Issue #462)
 */
function getNightSamples(duskJD, dawnJD, longitude) {
    const jds = [];
    const cosLST = [];
    const sinLST = [];
    if (duskJD === null || dawnJD === null) return { jds, cosLST, sinLST, stepHours: 0 };

    // The night in equal slices of about DARK_HOURS_STEP_MINUTES, sampled at
    // both ends of each, dusk and dawn included (Issue #304)
    const count = Math.max(1, Math.round((dawnJD - duskJD) * 1440 / APP_CONFIG.DARK_HOURS_STEP_MINUTES));
    const width = (dawnJD - duskJD) / count;
    for (let i = 0; i <= count; i++) {
        const jd = duskJD + i * width;
        const lst = hoursToRadians(getLST(jd, longitude));
        jds.push(jd);
        cosLST.push(Math.cos(lst));
        sinLST.push(Math.sin(lst));
    }
    return { jds, cosLST, sinLST, stepHours: width * 24 };
}

/**
 * Hours a target spends at or above minAltitude during a night. Every view
 * that counts "dark hours" uses this (Best Months, Yearly Observability,
 * the To-Do list), so they agree.
 * @param {Object} samples - From getNightSamples
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} minAltitude - Minimum altitude (degrees)
 * @param {Array} [horizonArray] - Horizon profile; the target must clear it
 *   as well as minAltitude (Issue #375)
 * @returns {Object} { totalHours, longestHours }: all time above, and the
 *   longest unbroken stretch
 */
function getHoursAboveAltitude(samples, raHours, decDeg, latitude, minAltitude, horizonArray = null) {
    // A moving target is placed at its position for each sample (Issue #462)
    const above = typeof raHours === 'function'
        ? i => {
            const { ra, dec } = raHours(samples.jds[i]);
            return aboveAltitudeAtSample(samples, ra, dec, latitude, minAltitude, horizonArray)(i);
        }
        : aboveAltitudeAtSample(samples, raHours, decDeg, latitude, minAltitude, horizonArray);
    const { stepHours } = samples;

    // Each slice counts the part of it the target is up, its rise or set
    // found between the slice's two samples, so a run is measured to the
    // minute rather than to the step (Issue #304: counting whole samples
    // gave up to a step too much, and an all-night target more than the night)
    let totalHours = 0;
    let longestHours = 0;
    let currentHours = 0;
    let start = samples.cosLST.length > 0 ? above(0) : -1;
    for (let i = 1; i < samples.cosLST.length; i++) {
        const end = above(i);
        if (start >= 0 && end >= 0) {
            totalHours += stepHours;
            currentHours += stepHours;
        } else if (start >= 0) {
            // Sets in this slice: the run ends here
            const part = stepHours * start / (start - end);
            totalHours += part;
            longestHours = Math.max(longestHours, currentHours + part);
            currentHours = 0;
        } else if (end >= 0) {
            // Rises in this slice: a run starts here
            currentHours = stepHours * end / (end - start);
            totalHours += currentHours;
        }
        longestHours = Math.max(longestHours, currentHours);
        start = end;
    }
    return { totalHours, longestHours };
}

/**
 * For getHoursAboveAltitude: how far above minAltitude (and the horizon
 * profile, if any) a position is at sample i of a night, in sin(alt)
 * @returns {Function} i => sin(alt) - sin(floor)
 */
function aboveAltitudeAtSample(samples, raHours, decDeg, latitude, minAltitude, horizonArray) {
    // sin(alt) = sin(dec)sin(lat) + cos(dec)cos(lat)cos(LST - RA)
    const dec = degreesToRadians(decDeg);
    const lat = degreesToRadians(latitude);
    const ra = hoursToRadians(raHours);
    const a = Math.sin(dec) * Math.sin(lat);
    const b = Math.cos(dec) * Math.cos(lat);
    const cosRA = Math.cos(ra);
    const sinRA = Math.sin(ra);
    const sinMin = Math.sin(degreesToRadians(minAltitude));

    // How far above minAltitude the target is at sample i (in sin(alt))
    const aboveMin = i => a + b * (samples.cosLST[i] * cosRA + samples.sinLST[i] * sinRA) - sinMin;

    // With a horizon profile, how far above the higher of minAltitude and
    // the profile at the target's azimuth; Best Months never passes one
    const aboveHorizon = i => {
        const cosHA = samples.cosLST[i] * cosRA + samples.sinLST[i] * sinRA;
        const sinHA = samples.sinLST[i] * cosRA - samples.cosLST[i] * sinRA;
        const azimuth = (radiansToDegrees(Math.atan2(-Math.cos(dec) * sinHA,
            Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * cosHA)) + 360) % 360;
        const floor = Math.max(minAltitude, getHorizonElevationAtAzimuth(azimuth, horizonArray));
        return a + b * cosHA - Math.sin(degreesToRadians(floor));
    };
    return horizonArray === null ? aboveMin : aboveHorizon;
}

// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
