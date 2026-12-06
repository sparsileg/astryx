/**
 * astro-core.js
 * Core astronomical calculation functions
 * Pure mathematical functions with no DOM dependencies
 *
 * Accuracy:
 * - GMST (getGMST) uses the linear J2000 formula, no quadratic term.
 *   Error stays under 0.1s over +/-50 years from J2000 — negligible for
 *   this app's timescales.
 * - getAltitude/getAzimuth apply no atmospheric refraction. Intentional:
 *   imaging happens well above the horizon where refraction is negligible;
 *   rise/set threshold constants (in astro-sun.js/astro-moon.js) account
 *   for refraction separately, at the horizon where it matters.
 * - No proper motion or precession is applied to catalog coordinates in
 *   the calculations — J2000 RA/Dec are used as-is. At 2026 that's a
 *   general precession of ~50.3"/yr x 26 yr =~ 0.36 deg, up to ~0.4 deg
 *   depending on sky position. Whether to add precession correction is a
 *   separate future decision (Issue #210 discussion), not addressed here.
 *   Only Object Detail's JNow display is precessed (precessFromJ2000,
 *   IAU 1976; matches Meeus example 21.b to six decimals).
 */

// ============================================================================
// Constants (Issue #422)
// ============================================================================

const SIDEREAL_DAY_RATIO = 0.9972695663; // solar days per sidereal day
const OBLIQUITY_J2000_DEG = 23.4393;     // mean obliquity of the ecliptic at J2000

// ============================================================================
// Moving targets (Issue #462)
// ============================================================================

/**
 * A target's RA/Dec at a time. Every function in astro-*.js that takes a
 * target's raHours, decDeg also takes a moving target (a planet, a minor
 * planet): raHours is then its track, jd => { ra, dec }, and decDeg is null
 * (getTargetPosition in astro-target.js gives either form).
 * @param {number|Function} raHours - RA (hours), or a moving target's track
 * @param {number|null} decDeg - Dec (degrees), null with a track
 * @param {number} jd - Julian Date
 * @returns {Object} { ra: hours, dec: degrees }
 */
function positionAt(raHours, decDeg, jd) {
    return typeof raHours === 'function' ? raHours(jd) : { ra: raHours, dec: decDeg };
}

// ============================================================================
// Unit Conversion Functions
// ============================================================================

/**
 * Convert degrees to radians
 * @param {number} degrees - Angle in degrees
 * @returns {number} Angle in radians
 */
function degreesToRadians(degrees) {
    return degrees * Math.PI / 180;
}

/**
 * Convert radians to degrees
 * @param {number} radians - Angle in radians
 * @returns {number} Angle in degrees
 */
function radiansToDegrees(radians) {
    return radians * 180 / Math.PI;
}

/**
 * Convert hours to radians
 * @param {number} hours - Time in hours (0-24)
 * @returns {number} Angle in radians
 */
function hoursToRadians(hours) {
    return hours * Math.PI / 12;
}

// ============================================================================
// Julian Date Functions
// ============================================================================

/**
 * Convert a JavaScript Date object to Julian Date
 * @param {Date} date - JavaScript Date object (UTC)
 * @returns {number} Julian Date
 */
function dateToJD(date) {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const hour = date.getUTCHours();
    const minute = date.getUTCMinutes();
    const second = date.getUTCSeconds();
    const millisecond = date.getUTCMilliseconds();

    let a = Math.floor((14 - month) / 12);
    let y = year + 4800 - a;
    let m = month + 12 * a - 3;

    let jdn = day + Math.floor((153 * m + 2) / 5) + 365 * y +
             Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;

    let dayFraction = (hour + minute/60.0 + second/3600.0 + millisecond/3600000.0) / 24.0;
    return jdn + dayFraction - 0.5;
}

/**
 * Convert Julian Date to JavaScript Date object
 * @param {number} jd - Julian Date
 * @returns {Date} JavaScript Date object (UTC)
 */
function jdToDate(jd) {
    let a = Math.floor(jd + 0.5);
    let b, c;

    if (a < 2299161) {
        c = a + 1524;
    } else {
        b = Math.floor((a - 1867216.25) / 36524.25);
        c = a + b - Math.floor(b / 4) + 1525;
    }

    let d = Math.floor((c - 122.1) / 365.25);
    let e = Math.floor(365.25 * d);
    let f = Math.floor((c - e) / 30.6001);

    let day = c - e - Math.floor(30.6001 * f);
    let month = f - 1;
    let year = d - 4716;

    if (f > 13) {
        month = f - 13;
        year = d - 4715;
    }

    let dayFraction = (jd + 0.5) - a;
    let totalSeconds = Math.round(dayFraction * 86400);
    let hours = Math.floor(totalSeconds / 3600);
    let minutes = Math.floor((totalSeconds % 3600) / 60);
    let seconds = totalSeconds % 60;

    return new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds, 0));
}

// ============================================================================
// Sidereal Time Functions
// ============================================================================

/**
 * Calculate Greenwich Mean Sidereal Time
 * @param {number} jd - Julian Date
 * @returns {number} GMST in hours (0-24)
 */
function getGMST(jd) {
    // Days since J2000.0
    const d = jd - 2451545.0;

    // GMST at 0h UT
    const gmst0 = 18.697374558 + 24.06570982441908 * d;

    // Normalize to 0-24 range
    let gmst = gmst0 % 24;
    if (gmst < 0) gmst += 24;

    return gmst;
}

/**
 * Calculate Local Sidereal Time
 * @param {number} jd - Julian Date
 * @param {number} longitude - Observer's longitude in degrees (West is negative)
 * @returns {number} LST in hours (0-24)
 */
function getLST(jd, longitude) {
    const gmst = getGMST(jd);
    let lst = gmst + longitude / 15.0;
    lst = lst % 24;
    if (lst < 0) lst += 24;
    return lst;
}

// ============================================================================
// Precession (Issue #419)
// Only the JNow RA/Dec shown in Object Detail is precessed; the calculations
// use J2000 as-is (see the header)
// ============================================================================

/**
 * Current Julian epoch as decimal year (e.g. 2025.2)
 */
function currentEpoch() {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 1));
    return now.getUTCFullYear() + (now - start) / (end - start);
}

/**
 * Precess J2000 RA/Dec to a target epoch using IAU rigorous precession.
 * @param {number} ra  - J2000 RA in decimal hours
 * @param {number} dec - J2000 Dec in decimal degrees
 * @param {number} toEpoch - target epoch as decimal year (default: current)
 * @returns {{ra: number, dec: number, epochLabel: string}}
 */
function precessFromJ2000(ra, dec, toEpoch = null) {
    const epoch = toEpoch ?? currentEpoch();
    const T = (epoch - 2000.0) / 100.0; // Julian centuries from J2000

    // IAU 1976 precession angles from J2000 (T0 = 0), arcseconds. The
    // T0 terms of the general expressions vanish here (Issue #311)
    const zeta  = 2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T;
    const z     = 2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T;
    const theta = 2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T;

    // Convert to radians
    const toRad = Math.PI / 648000; // arcsec to radians
    const zetaR  = zeta  * toRad;
    const zR     = z     * toRad;
    const thetaR = theta * toRad;

    // Input in radians
    const ra0  = ra * 15 * Math.PI / 180; // hours -> degrees -> radians
    const dec0 = dec * Math.PI / 180;

    // Rotation
    const A = Math.cos(dec0) * Math.sin(ra0 + zetaR);
    const B = Math.cos(thetaR) * Math.cos(dec0) * Math.cos(ra0 + zetaR) - Math.sin(thetaR) * Math.sin(dec0);
    const C = Math.sin(thetaR) * Math.cos(dec0) * Math.cos(ra0 + zetaR) + Math.cos(thetaR) * Math.sin(dec0);

    let raOut  = (Math.atan2(A, B) + zR) * 180 / Math.PI / 15; // radians -> hours
    const decOut = Math.asin(C) * 180 / Math.PI;

    // Normalize RA to [0, 24)
    raOut = ((raOut % 24) + 24) % 24;

    return {
        ra: raOut,
        dec: decOut,
        epochLabel: `J${epoch.toFixed(1)}`
    };
}

// ============================================================================
// Angular Separation
// ============================================================================

/**
 * Calculate angular separation between two celestial objects.
 * RA units: HOURS (matches target database's native RA unit).
 * Haversine formula — numerically stable at all separations, including
 * sub-arcminute ones where acos-based formulas lose precision (Issue #202).
 * @param {number} ra1 - Right ascension of first object (hours)
 * @param {number} dec1 - Declination of first object (degrees)
 * @param {number} ra2 - Right ascension of second object (hours)
 * @param {number} dec2 - Declination of second object (degrees)
 * @returns {number} Angular separation in degrees
 */
function getAngularSeparation(ra1, dec1, ra2, dec2) {
    const ra1_rad = hoursToRadians(ra1);
    const dec1_rad = degreesToRadians(dec1);
    const ra2_rad = hoursToRadians(ra2);
    const dec2_rad = degreesToRadians(dec2);

    const deltaRA = ra2_rad - ra1_rad;
    const deltaDec = dec2_rad - dec1_rad;

    const a = Math.sin(deltaDec / 2) ** 2 +
              Math.cos(dec1_rad) * Math.cos(dec2_rad) * Math.sin(deltaRA / 2) ** 2;
    const c = 2 * Math.asin(Math.sqrt(Math.min(1, a)));

    return radiansToDegrees(c);
}

/**
 * The point a distance from a position in a direction, its position angle
 * measured from north through east, on the sphere (Issue #467)
 * @param {number} raHours - Right ascension (hours)
 * @param {number} decDeg - Declination (degrees)
 * @param {number} distanceDeg - How far (degrees)
 * @param {number} positionAngleDeg - Which way, north through east (degrees)
 * @returns {{ra: number, dec: number}} RA in hours, Dec in degrees
 */
function offsetByPositionAngle(raHours, decDeg, distanceDeg, positionAngleDeg) {
    const dec = degreesToRadians(decDeg);
    const d = degreesToRadians(distanceDeg);
    const pa = degreesToRadians(positionAngleDeg);
    const dec2 = Math.asin(Math.sin(dec) * Math.cos(d) + Math.cos(dec) * Math.sin(d) * Math.cos(pa));
    const deltaRA = Math.atan2(Math.sin(pa) * Math.sin(d) * Math.cos(dec),
                               Math.cos(d) - Math.sin(dec) * Math.sin(dec2));
    return { ra: raHours + radiansToDegrees(deltaRA) / 15, dec: radiansToDegrees(dec2) };
}

// ============================================================================
// Altitude Calculation
// ============================================================================

/**
 * Calculate altitude of a celestial object
 * @param {number} jd - Julian Date
 * @param {number|Function} raHours - Right ascension in hours, or a moving target's track (positionAt)
 * @param {number|null} decDeg - Declination in degrees
 * @param {number} latitude - Observer's latitude in degrees
 * @param {number} longitude - Observer's longitude in degrees (West is negative)
 * @returns {number} Altitude in degrees
 */
function getAltitude(jd, raHours, decDeg, latitude, longitude) {
    // A moving target's position at the time (Issue #462)
    if (typeof raHours === 'function') ({ ra: raHours, dec: decDeg } = raHours(jd));
    const lst = getLST(jd, longitude);
    let hourAngle = lst - raHours;

    // Normalize hour angle to [-12, +12] range
    hourAngle = ((hourAngle + 12) % 24 + 24) % 24 - 12;

    const h = hoursToRadians(hourAngle);
    const d = degreesToRadians(decDeg);
    const phi = degreesToRadians(latitude);

    const sinAlt = Math.sin(d) * Math.sin(phi) + Math.cos(d) * Math.cos(phi) * Math.cos(h);
    return radiansToDegrees(Math.asin(Math.max(-1, Math.min(1, sinAlt))));
}

/**
 * Calculate azimuth of a celestial object
 * @param {number} jd - Julian Date
 * @param {number|Function} raHours - Right ascension in hours, or a moving target's track (positionAt)
 * @param {number|null} decDeg - Declination in degrees
 * @param {number} latitude - Observer's latitude in degrees
 * @param {number} longitude - Observer's longitude in degrees (West is negative)
 * @returns {number} Azimuth in degrees (0° = North, 90° = East, 180° = South, 270° = West)
 */
function getAzimuth(jd, raHours, decDeg, latitude, longitude) {
    return getAltAz(jd, raHours, decDeg, latitude, longitude).azimuth;
}

/**
 * Altitude and azimuth together, from one sidereal time and one set of sines
 * (Issue #315). The same numbers as getAltitude and getAzimuth.
 * @param {number} jd - Julian Date
 * @param {number|Function} raHours - Right ascension in hours, or a moving target's track (positionAt)
 * @param {number|null} decDeg - Declination in degrees
 * @param {number} latitude - Observer's latitude in degrees
 * @param {number} longitude - Observer's longitude in degrees (West is negative)
 * @returns {Object} { altitude, azimuth } in degrees (azimuth 0° = North, 90° = East)
 */
function getAltAz(jd, raHours, decDeg, latitude, longitude) {
    // A moving target's position at the time (Issue #462)
    if (typeof raHours === 'function') ({ ra: raHours, dec: decDeg } = raHours(jd));
    const lst = getLST(jd, longitude);
    let hourAngle = lst - raHours;

    // Normalize hour angle to [-12, +12] range
    hourAngle = ((hourAngle + 12) % 24 + 24) % 24 - 12;

    const h = hoursToRadians(hourAngle);
    const d = degreesToRadians(decDeg);
    const phi = degreesToRadians(latitude);
    const sinD = Math.sin(d);
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    const sinAlt = sinD * sinPhi + Math.cos(d) * cosPhi * Math.cos(h);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));

    const cosAz = (sinD - Math.sin(alt) * sinPhi) / (Math.cos(alt) * cosPhi);
    let azimuth = Math.acos(Math.max(-1, Math.min(1, cosAz)));

    // Adjust azimuth based on hour angle
    if (Math.sin(h) > 0) {
        azimuth = 2 * Math.PI - azimuth;
    }

    // Due north with a tiny positive hour angle comes out as 360; keep [0, 360)
    return { altitude: radiansToDegrees(alt), azimuth: radiansToDegrees(azimuth) % 360 };
}

/**
 * Get interpolated horizon elevation at a given azimuth.
 * CONTRACT: horizonArray must already be sorted by azimuth ascending.
 * This invariant is guaranteed by DataManager (sorted on every save, and
 * migrated on load for pre-existing data) — see sortHorizonByAzimuth /
 * isHorizonSorted in data-manager.js. This function does not sort
 * defensively; doing so on every call was measured as wasted work inside
 * the rise/set/visibility search loops (Issue #206).
 * @param {number} azimuth - Azimuth in degrees (0-360)
 * @param {Array} horizonArray - Array of {azimuth, elevation} points, pre-sorted by azimuth
 * @returns {number} Interpolated elevation in degrees
 */
function getHorizonElevationAtAzimuth(azimuth, horizonArray) {
    if (!horizonArray || horizonArray.length === 0) {
        return 0; // No horizon data = flat horizon at 0°
    }

    // Normalize azimuth to 0-360
    azimuth = ((azimuth % 360) + 360) % 360;

    const sorted = horizonArray;

    // Single-point horizon: nothing to interpolate between (Issue #206)
    if (sorted.length === 1) {
        return sorted[0].elevation;
    }

    // Find the two points to interpolate between
    let before = sorted[sorted.length - 1]; // Wrap around: last point
    let after = sorted[0]; // Wrap around: first point

    for (let i = 0; i < sorted.length; i++) {
        if (sorted[i].azimuth <= azimuth) {
            before = sorted[i];
            after = sorted[(i + 1) % sorted.length];
        } else {
            break;
        }
    }

    // Handle wrap-around case (e.g., azimuth = 5°, points at 350° and 10°)
    let azBefore = before.azimuth;
    let azAfter = after.azimuth;

    if (azAfter < azBefore) {
        azAfter += 360; // Wrap around
        if (azimuth < before.azimuth) {
            azimuth += 360;
        }
    }

    // Degenerate pair (duplicate azimuth): no interpolation possible (Issue #206)
    if (azAfter === azBefore) {
        return before.elevation;
    }

    // Linear interpolation
    const fraction = (azimuth - azBefore) / (azAfter - azBefore);
    const elevation = before.elevation + fraction * (after.elevation - before.elevation);

    return elevation;
}

/**
 * Check if a target is visible above both minimum altitude and horizon profile
 * @param {number} altitude - Target altitude in degrees
 * @param {number} azimuth - Target azimuth in degrees
 * @param {number} minAltitude - Minimum altitude constraint in degrees
 * @param {Array} horizonArray - Array of {azimuth, elevation} points
 * @returns {boolean} True if target is visible
 */
function isAboveHorizon(altitude, azimuth, minAltitude, horizonArray) {
    // Check minimum altitude constraint
    if (altitude < minAltitude) {
        return false;
    }

    // Check horizon profile
    const horizonElevation = getHorizonElevationAtAzimuth(azimuth, horizonArray);
    if (altitude < horizonElevation) {
        return false;
    }

    return true;
}

/**
 * isAboveHorizon at an instant, computing azimuth only when a horizon
 * profile needs it (Issue #315)
 * @param {number} jd - Julian Date
 * @param {number|Function} raHours - Right ascension in hours, or a moving target's track (positionAt)
 * @param {number|null} decDeg - Declination in degrees
 * @param {number} latitude - Observer's latitude in degrees
 * @param {number} longitude - Observer's longitude in degrees (West is negative)
 * @param {number} minAltitude - Minimum altitude constraint in degrees
 * @param {Array|null} horizonArray - Array of {azimuth, elevation} points, or null for none
 * @returns {boolean} True if target is visible
 */
function isVisibleAt(jd, raHours, decDeg, latitude, longitude, minAltitude, horizonArray) {
    if (!horizonArray || horizonArray.length === 0) {
        // No profile is a flat horizon at 0°, as in isAboveHorizon
        const altitude = getAltitude(jd, raHours, decDeg, latitude, longitude);
        return altitude >= minAltitude && altitude >= 0;
    }
    const { altitude, azimuth } = getAltAz(jd, raHours, decDeg, latitude, longitude);
    return isAboveHorizon(altitude, azimuth, minAltitude, horizonArray);
}

// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
