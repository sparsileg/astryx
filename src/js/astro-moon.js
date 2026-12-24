/**
 * astro-moon.js
 * Moon position, phase, and rise/set calculations
 *
 * Accuracy:
 * - getMoonPosition uses a truncated lunar series (15 longitude + 8
 *   latitude periodic terms, a subset of Meeus ch.47): longitude good to
 *   ~0.1 deg worst case (0.06 deg max, 0.02 deg mean, in Moon–Sun
 *   longitude at USNO's 50 primary phases of 2026; Issue #421).
 * - That position is geocentric, with no topocentric parallax, so the
 *   Moon's altitude reads up to ~1 deg too high near the horizon. Rise
 *   and set do allow for parallax (calculateHorizonDepression).
 * - Moonrise/moonset against astropy, on 12 nights of 2026 at each of nine
 *   sites from the equator to 70 deg north: 1.5 minutes max up to latitude
 *   52, 2.9 minutes max at 60 and 70 (Issue #523).
 * - getMoonPhase illumination is good to ~1%. Phase-name boundaries
 *   (New/Crescent/Quarter/Gibbous/Full) are approximations derived from
 *   illumination percentage, not from true phase angle — expect the
 *   named boundary to land within about a day of the exact quarter.
 * - getMoonlight is the moonlight model of Krisciunas & Schaefer (1991,
 *   PASP 103, 1033), good to 8-23% by its authors' account: V band, a
 *   clear sky, light scattered once. Astryx takes one extinction and one
 *   dark sky (APP_CONFIG) for every location (Issue #528).
 */

/**
 * Calculate enhanced moon position with nutation
 * @param {number} jd - Julian Date
 * @returns {Object} { ra: hours, dec: degrees }
 */
function getMoonPosition(jd) {
    const T = (jd - 2451545.0) / 36525.0;

    // Mean longitude of the Moon
    const L0 = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T + T * T * T / 538841.0 - T * T * T * T / 65194000.0;

    // Mean elongation of the Moon
    const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T * T + T * T * T / 545868.0 - T * T * T * T / 113065000.0;

    // Sun's mean anomaly
    const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T * T + T * T * T / 24490000.0;

    // Moon's mean anomaly
    const M1 = 134.9633964 + 477198.8675055 * T + 0.0087414 * T * T + T * T * T / 69699.0 - T * T * T * T / 14712000.0;

    // Moon's argument of latitude
    const F = 93.2720950 + 483202.0175233 * T - 0.0036539 * T * T - T * T * T / 3526000.0 + T * T * T * T / 863310000.0;

    // Convert to radians
    const D_rad = degreesToRadians(D % 360);
    const M_rad = degreesToRadians(M % 360);
    const M1_rad = degreesToRadians(M1 % 360);
    const F_rad = degreesToRadians(F % 360);

    // Enhanced longitude corrections
    let deltaL = 6.289 * Math.sin(M1_rad);
    deltaL += 1.274 * Math.sin(2 * D_rad - M1_rad);
    deltaL += 0.658 * Math.sin(2 * D_rad);
    deltaL -= 0.186 * Math.sin(M_rad);
    deltaL -= 0.059 * Math.sin(2 * M1_rad - 2 * D_rad);
    deltaL -= 0.057 * Math.sin(M1_rad - 2 * D_rad + M_rad);
    deltaL += 0.053 * Math.sin(M1_rad + 2 * D_rad);
    deltaL += 0.046 * Math.sin(2 * D_rad - M_rad);
    deltaL += 0.041 * Math.sin(M1_rad - M_rad);
    deltaL -= 0.035 * Math.sin(D_rad);
    deltaL -= 0.031 * Math.sin(M1_rad + M_rad);
    deltaL -= 0.015 * Math.sin(2 * F_rad - 2 * D_rad);
    deltaL += 0.011 * Math.sin(M1_rad - 4 * D_rad);
    // Meeus 47.A's second equation-of-centre term and the reduction to the
    // ecliptic, the 4th and 6th largest (Issue #421)
    deltaL += 0.214 * Math.sin(2 * M1_rad);
    deltaL -= 0.114 * Math.sin(2 * F_rad);

    // Enhanced latitude corrections
    let deltaB = 5.128 * Math.sin(F_rad);
    deltaB += 0.281 * Math.sin(M1_rad + F_rad);
    deltaB += 0.278 * Math.sin(M1_rad - F_rad);
    deltaB += 0.173 * Math.sin(2 * D_rad - F_rad);
    deltaB += 0.055 * Math.sin(2 * D_rad - M1_rad + F_rad);
    deltaB += 0.046 * Math.sin(2 * D_rad - M1_rad - F_rad);
    deltaB += 0.033 * Math.sin(2 * D_rad + F_rad); // Meeus 47.B (Issue #421)
    deltaB += 0.017 * Math.sin(2 * M1_rad + F_rad);

    const lambda = (L0 + deltaL) % 360;
    const beta = deltaB;

    // Convert to equatorial coordinates with nutation
    const epsilon = 23.4393 - 0.0000004 * (jd - 2451545.0);

    // Simple nutation correction
    const omega = 125.045 - 1934.136 * T;
    const deltaPsi = -17.20 * Math.sin(degreesToRadians(omega));
    const deltaEps = 9.20 * Math.cos(degreesToRadians(omega));

    const epsilon_rad = degreesToRadians(epsilon + deltaEps / 3600);
    const lambda_rad = degreesToRadians(lambda + deltaPsi / 3600);
    const beta_rad = degreesToRadians(beta);

    const alpha = Math.atan2(
        Math.sin(lambda_rad) * Math.cos(epsilon_rad) - Math.tan(beta_rad) * Math.sin(epsilon_rad),
        Math.cos(lambda_rad)
    );

    const delta = Math.asin(
        Math.sin(beta_rad) * Math.cos(epsilon_rad) + Math.cos(beta_rad) * Math.sin(epsilon_rad) * Math.sin(lambda_rad)
    );

    let ra = radiansToDegrees(alpha) / 15.0; // Convert to hours
    if (ra < 0) ra += 24;

    const dec = radiansToDegrees(delta);

    return {
        ra: ra,
        dec: dec,
        // True ecliptic longitude, normalized to [0, 360). Added for Issue #207
        // (accurate waxing/waning determination in getMoonPhase). `lambda` above
        // is already L0 + deltaL before the % 360 truncation, so this reuses it
        // rather than recomputing.
        lambda: ((lambda % 360) + 360) % 360
    };
}

/**
 * Calculate moon phase and illumination using Meeus algorithm
 * @param {number} jd - Julian Date
 * @returns {Object} { phase: degrees, illumination: percent, phaseName: string, phaseEmoji: string }
 */
function getMoonPhase(jd) {
    // Get accurate positions for Moon and Sun
    const moonPos = getMoonPosition(jd);
    const sunPos = getSunPosition(jd);

    // Convert to radians
    const moonRA = hoursToRadians(moonPos.ra);
    const moonDec = degreesToRadians(moonPos.dec);
    const sunRA = hoursToRadians(sunPos.ra);
    const sunDec = degreesToRadians(sunPos.dec);

    // Calculate geocentric elongation (angle between Sun and Moon as seen from Earth)
    // Using spherical trigonometry
    const cosElongation = Math.sin(sunDec) * Math.sin(moonDec) +
                          Math.cos(sunDec) * Math.cos(moonDec) * Math.cos(sunRA - moonRA);
    const elongation = Math.acos(Math.max(-1, Math.min(1, cosElongation)));

    // Phase angle at the moon (Earth–Moon–Sun angle), using the distance-free
    // approximation: phaseAngle ≈ π − elongation (error < 0.2°, negligible for illumination)
    const phaseAngle = Math.PI - elongation;

    // Calculate illuminated fraction using Meeus formula
    // k = (1 + cos(i)) / 2
    const illuminatedFraction = (1 + Math.cos(phaseAngle)) / 2;

    // Determine waxing or waning using TRUE ecliptic longitudes (Issue #207).
    // Mean longitudes can differ from true by up to ~8° combined (moon ±6.3°,
    // sun ±1.9°); with elongation changing ~12.2°/day, that mean-vs-true gap
    // was enough to flip waxing/waning within ~±16h of true new/full moon.
    // moonPos.lambda / sunPos.lambda are already true longitudes, normalized
    // to [0, 360), from getMoonPosition/getSunPosition — no extra computation.
    const longitudeDiff = (moonPos.lambda - sunPos.lambda + 360) % 360;
    const isWaxing = longitudeDiff < 180;

    // Use elongation for phase value
    let phase = radiansToDegrees(elongation);
    if (!isWaxing) {
        phase = 360 - phase;
    }

    // Phase name and emoji based on illumination and waxing/waning
    let phaseName;
    let phaseEmoji;

    const illuminationPercent = illuminatedFraction * 100;

    if (illuminationPercent < 1) {
        phaseName = "New Moon";
        phaseEmoji = "🌑";
    } else if (isWaxing && illuminationPercent < 48) {
        phaseName = "Waxing Crescent";
        phaseEmoji = "🌒";
    } else if (isWaxing && illuminationPercent < 52) {
        phaseName = "First Quarter";
        phaseEmoji = "🌓";
    } else if (isWaxing && illuminationPercent < 99) {
        phaseName = "Waxing Gibbous";
        phaseEmoji = "🌔";
    } else if (illuminationPercent >= 99) {
        phaseName = "Full Moon";
        phaseEmoji = "🌕";
    } else if (!isWaxing && illuminationPercent > 52) {
        phaseName = "Waning Gibbous";
        phaseEmoji = "🌖";
    } else if (!isWaxing && illuminationPercent > 48) {
        phaseName = "Last Quarter";
        phaseEmoji = "🌗";
    } else {
        phaseName = "Waning Crescent";
        phaseEmoji = "🌘";
    }

    return {
        phase: phase,
        illumination: illuminationPercent,
        phaseName: phaseName,
        phaseEmoji: phaseEmoji
    };
}

/**
 * Moon phase representing a whole night, sampled at the dusk–dawn midpoint.
 * Every view that shows one illumination figure for a night uses this, so
 * they agree (illumination drifts several % between dusk and dawn).
 * @param {number} duskJD - Astronomical dusk
 * @param {number} dawnJD - Astronomical dawn
 * @returns {Object} Same shape as getMoonPhase
 */
function getNightMoonPhase(duskJD, dawnJD) {
    return getMoonPhase((duskJD + dawnJD) / 2);
}

/**
 * Closest target–moon separation within a window, counting only moments when
 * the target is at or above minAltitude — the worst case for imaging.
 * @param {number} startJD - Window start (normally astronomical dusk)
 * @param {number} endJD - Window end (normally astronomical dawn)
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees, West is negative)
 * @param {number} minAltitude - Minimum target altitude (degrees)
 * @returns {number|null} Separation in degrees, or null if the target never
 *   reaches minAltitude in the window
 */
function getMinMoonSeparation(startJD, endJD, raHours, decDeg, latitude, longitude, minAltitude) {
    const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    const steps = Math.ceil((endJD - startJD) / stepSize);
    const coarse = APP_CONFIG.MOON_SEPARATION_COARSE_STEPS;
    let minSeparation = null;
    let minIndex = null;

    // Sample i of the 1-step grid from startJD, endJD included
    const consider = i => {
        const jd = Math.min(startJD + i * stepSize, endJD);
        if (getAltitude(jd, raHours, decDeg, latitude, longitude) < minAltitude) return;
        const moonPos = getMoonPosition(jd);
        const target = positionAt(raHours, decDeg, jd);
        const separation = getAngularSeparation(target.ra, target.dec, moonPos.ra, moonPos.dec);
        if (minSeparation === null || separation < minSeparation) {
            minSeparation = separation;
            minIndex = i;
        }
    };

    // Issue #317: every coarse-th sample, then every sample either side of
    // the closest. The moon moves about 0.1° in a coarse step.
    for (let i = 0; i < steps; i += coarse) consider(i);
    consider(steps);

    if (minSeparation === null) {
        // A stretch above minAltitude shorter than the coarse step can fall
        // between coarse samples: then every sample
        if (getPeakAltitude(startJD, endJD, raHours, decDeg, latitude, longitude).altitude < minAltitude) return null;
        for (let i = 0; i <= steps; i++) consider(i);
        return minSeparation;
    }

    const center = minIndex;
    for (let i = Math.max(0, center - coarse); i <= Math.min(steps, center + coarse); i++) consider(i);
    return minSeparation;
}

/**
 * How much fainter the moon is than at full, in magnitudes, from its
 * illuminated fraction. Phase law of Krisciunas & Schaefer (1991).
 * @param {number} illuminationPercent - Illuminated fraction, 0-100
 * @returns {number} Magnitudes fainter than full (0 at full, ~8.9 at new)
 */
function getMoonPhaseDimming(illuminationPercent) {
    const fraction = illuminationPercent / 100;
    const phaseAngle = radiansToDegrees(Math.acos(Math.max(-1, Math.min(1, 2 * fraction - 1))));
    return 0.026 * phaseAngle + 4e-9 * Math.pow(phaseAngle, 4);
}

/**
 * Moon brightness 0-1 on a magnitude (log) scale, as the eye sees it:
 * 1 at full, 0 at MOON_HAZE_DIMMING_LIMIT_MAG magnitudes fainter. How
 * dense the Moon dial draws its haze.
 * @param {number} illuminationPercent - Illuminated fraction, 0-100
 * @returns {number}
 */
function getMoonBrightness(illuminationPercent) {
    return Math.max(0, 1 - getMoonPhaseDimming(illuminationPercent) / APP_CONFIG.MOON_HAZE_DIMMING_LIMIT_MAG);
}

/**
 * Sky brightness from mag/arcsec² (V) to nanolamberts: Garstang (1989),
 * equation 27, as Krisciunas & Schaefer (1991) use it.
 * @param {number} mag - Surface brightness, mag/arcsec²
 * @returns {number} Nanolamberts
 */
function skyMagnitudeToNanolamberts(mag) {
    return 34.08 * Math.exp(20.7233 - 0.92104 * mag);
}

/**
 * The moonlight the atmosphere scatters toward the observer from the sky at
 * the target, by Krisciunas & Schaefer (1991): brighter near the full phase,
 * near the Moon and low in the sky. The whole sky has some, however far the
 * Moon is from the target (Issue #528). For a Moon that's up.
 * @param {number} illuminationPercent - Illuminated fraction, 0-100
 * @param {number} separation - Moon to target (degrees)
 * @param {number} moonAltitude - Degrees
 * @param {number} targetAltitude - Degrees; below the horizon counts as on it
 * @returns {number} Nanolamberts
 */
function getMoonlight(illuminationPercent, separation, moonAltitude, targetAltitude) {
    const model = APP_CONFIG.MOONLIGHT_MODEL;
    const extinction = altitude => {
        const sinZenithDistance = Math.cos(degreesToRadians(Math.max(0, altitude)));
        const airmass = 1 / Math.sqrt(1 - 0.96 * sinZenithDistance ** 2);
        return Math.pow(10, -0.4 * model.EXTINCTION_MAG * airmass);
    };
    const moonOutsideAtmosphere = Math.pow(10, -0.4 * (3.84 + getMoonPhaseDimming(illuminationPercent)));
    // The paper changes from one aerosol law to the other at 10°, where they
    // don't quite meet; the larger of the two is the same to within that
    // step, and never falls as the Moon comes nearer
    const aerosols = Math.max(model.MIE * Math.pow(10, -separation / 40), model.MIE_NEAR / separation ** 2);
    const air = model.RAYLEIGH * (1.06 + Math.cos(degreesToRadians(separation)) ** 2);
    return (air + aerosols) * moonOutsideAtmosphere * extinction(moonAltitude) * (1 - extinction(targetAltitude));
}

/**
 * How much moonlight brightens a sky
 * @param {number} moonlight - from getMoonlight (nanolamberts)
 * @param {number} skyMag - The sky without the Moon (mag/arcsec²)
 * @returns {number} Magnitudes, 0 with no moonlight
 */
function getMoonBrightening(moonlight, skyMag) {
    return 2.5 * Math.log10(1 + moonlight / skyMagnitudeToNanolamberts(skyMag));
}

/**
 * Whether the moon is above the horizon at any moment in a window.
 * Uses the same horizon threshold as calculateMoonRiseSet.
 * @param {number} startJD - Window start (normally astronomical dusk)
 * @param {number} endJD - Window end (normally astronomical dawn)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees, West is negative)
 * @param {number} elevation - Observer elevation (meters)
 * @returns {boolean}
 */
function isMoonUpDuring(startJD, endJD, latitude, longitude, elevation) {
    const horizonDepression = calculateHorizonDepression(elevation);
    const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    const steps = Math.ceil((endJD - startJD) / stepSize);

    for (let i = 0; i <= steps; i++) {
        const jd = Math.min(startJD + i * stepSize, endJD);
        const moonPos = getMoonPosition(jd);
        if (getAltitude(jd, moonPos.ra, moonPos.dec, latitude, longitude) >= horizonDepression) {
            return true;
        }
    }
    return false;
}

/**
 * The moon's position at even steps through a window, and whether it is up
 * at each, by the same horizon threshold as isMoonUpDuring (Issue #428).
 * Target-independent, so one table serves every target scored that night.
 * @param {number} startJD - Window start
 * @param {number} endJD - Window end
 * @param {number} stepJD - Days between samples
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees, West is negative)
 * @param {number} elevation - Observer elevation (meters)
 * @returns {Array<{jd:number, ra:number, dec:number, altitude:number, up:boolean}>}
 */
function getMoonSamples(startJD, endJD, stepJD, latitude, longitude, elevation) {
    const horizonDepression = calculateHorizonDepression(elevation);
    const samples = [];
    for (let jd = startJD; jd <= endJD; jd += stepJD) {
        const { ra, dec } = getMoonPosition(jd);
        const altitude = getAltitude(jd, ra, dec, latitude, longitude);
        samples.push({ jd, ra, dec, altitude, up: altitude >= horizonDepression });
    }
    return samples;
}

/**
 * How little the Moon troubles a target, averaged over Moon samples: a
 * Moon-down sample scores 1, a Moon-up one less by the magnitudes its light
 * brightens the dark sky at the target, down to 0 at
 * MOON_SCORE_ZERO_BRIGHTENING_MAG (Issue #528). The Optimizer, Yearly
 * Observability and the Moon dial's Interference all use it (Issue #522).
 * With a narrowband filter, a target that shines in emission lines loses only
 * MOON_NARROWBAND_SHARE of the brightening (Issue #527).
 * @param {Array} moonSamples - from getMoonSamples, those in the target's window
 * @param {number} illuminationPercent - The night's Moon, 0-100 (getNightMoonPhase)
 * @param {number|Function} raHours - Target RA (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees, West is negative)
 * @param {Object} [imaging]
 * @param {string} [imaging.filter] - 'broadband' or 'narrowband' (SettingsManager.getMoonFilter)
 * @param {string|null} [imaging.targetType] - Target type, a key of OBJECT_TYPES
 * @returns {number} 0-1; 1 with no samples
 */
function getMoonScore(moonSamples, illuminationPercent, raHours, decDeg, latitude, longitude,
    { filter = 'broadband', targetType = null } = {}) {
    if (moonSamples.length === 0) return 1;
    const share = filter === 'narrowband' && APP_CONFIG.MOON_NARROWBAND_TYPES.includes(targetType)
        ? APP_CONFIG.MOON_NARROWBAND_SHARE : 1;
    let sum = 0;
    for (const m of moonSamples) {
        if (!m.up) {
            sum += 1;
            continue;
        }
        const { ra, dec } = positionAt(raHours, decDeg, m.jd);
        const moonlight = getMoonlight(illuminationPercent, getAngularSeparation(ra, dec, m.ra, m.dec),
            m.altitude, getAltitude(m.jd, ra, dec, latitude, longitude));
        sum += Math.max(0, 1 - share * getMoonBrightening(moonlight, APP_CONFIG.DARK_SKY_MAG) / APP_CONFIG.MOON_SCORE_ZERO_BRIGHTENING_MAG);
    }
    return sum / moonSamples.length;
}

/**
 * Ecliptic coordinates of an equatorial position (J2000 obliquity).
 * @param {number} raHours - Right ascension (hours)
 * @param {number} decDeg - Declination (degrees)
 * @returns {Object} { longitude: degrees 0-360, latitude: degrees }
 */
function getEclipticCoordinates(raHours, decDeg) {
    const obliquity = degreesToRadians(OBLIQUITY_J2000_DEG);
    const ra = hoursToRadians(raHours);
    const dec = degreesToRadians(decDeg);
    const lambda = Math.atan2(
        Math.sin(ra) * Math.cos(obliquity) + Math.tan(dec) * Math.sin(obliquity),
        Math.cos(ra)
    );
    const beta = Math.asin(
        Math.sin(dec) * Math.cos(obliquity) - Math.cos(dec) * Math.sin(obliquity) * Math.sin(ra)
    );
    return {
        longitude: (radiansToDegrees(lambda) + 360) % 360,
        latitude: radiansToDegrees(beta)
    };
}

/**
 * How far the moon is east of a target in ecliptic longitude. Negative while
 * the moon is approaching (it moves east about 13° a day), positive once it
 * has passed; it runs smoothly through 0 and ±180 over a lunar month.
 * @param {number} jd - Julian Date
 * @param {number|Function} raHours - Target right ascension (hours), or a moving target's track (positionAt)
 * @param {number|null} decDeg - Target declination (degrees)
 * @returns {number} Degrees, -180 to 180
 */
function getMoonLongitudeOffset(jd, raHours, decDeg) {
    const moonPos = getMoonPosition(jd);
    const target = positionAt(raHours, decDeg, jd);
    const offset = getEclipticCoordinates(moonPos.ra, moonPos.dec).longitude -
        getEclipticCoordinates(target.ra, target.dec).longitude;
    return ((offset + 540) % 360) - 180;
}

/**
 * Calculate horizon depression due to elevation
 * @param {number} elevationMeters - Observer elevation in meters
 * @returns {number} Horizon depression in degrees
 */
function calculateHorizonDepression(elevationMeters) {
    // Moon rise/set threshold for GEOCENTRIC altitude: refraction + semidiameter
    // + topocentric parallax folded in per Meeus ch.15: h0 = 0.7275*parallax - 0.5667
    // ≈ +0.125 deg for mean lunar parallax 0.9507 deg (replaces the solar-style
    // -0.833 deg threshold, which omitted the moon's parallax entirely).
    const moonRiseSetThreshold = 0.125;

    // Geometric horizon dip: sqrt(2h/R) RADIANS, converted to degrees.
    // (Previous code took sqrt(2h) with h in km and treated the raw result
    // as degrees — dimensionally wrong, ~40-50% too large at typical elevations.)
    const EARTH_RADIUS_M = 6371000;
    // Guard: some locations may have no elevation set. Below sea level there is
    // no dip below the surrounding land, so the dip is that of sea level (issue #267).
    const h = Math.max(elevationMeters ?? 0, 0);
    const geometricDepression = -radiansToDegrees(Math.sqrt(2 * h / EARTH_RADIUS_M));

    // Combined effect
    return moonRiseSetThreshold + geometricDepression;
}


/**
 * Calculate moon rise and set times within a search window
 * Uses horizon depression due to observer elevation
 * @param {number} searchStart - Start Julian Date
 * @param {number} searchEnd - End Julian Date
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @param {number} elevation - Observer elevation (meters)
 * @returns {Object} { moonrise: JD|null, moonset: JD|null }
 */
function calculateMoonRiseSet(searchStart, searchEnd, latitude, longitude, elevation) {
    const horizonDepression = calculateHorizonDepression(elevation);
    const step = 1 / 1440; // 1 minute
    let moonrise = null;
    let moonset = null;
    let lastAltitude = null;
    let jd = searchStart;

    while (jd <= searchEnd) {
        const moonPos = getMoonPosition(jd);
        const altitude = getAltitude(jd, moonPos.ra, moonPos.dec, latitude, longitude);

        if (lastAltitude !== null) {
            if (lastAltitude < horizonDepression && altitude >= horizonDepression && !moonrise) {
                moonrise = jd;
            }
            if (lastAltitude >= horizonDepression && altitude < horizonDepression && !moonset) {
                moonset = jd;
            }
        }

        lastAltitude = altitude;
        jd += step;
    }

    return { moonrise, moonset };
}

/**
 * Moon rise and set for a noon-to-noon night, never leaving just one of them blank.
 * The moon rises and sets ~50 min later each day, so about once a month the
 * window holds a rise but no set (or the reverse). The missing event is the
 * other end of the same moon-up period: the next set after the window, or the
 * last rise before it. Both missing (moon up or down all night) stays as is.
 * @param {number} searchStart - Window start Julian Date (noon)
 * @param {number} searchEnd - Window end Julian Date (next noon)
 * @param {number} latitude - Observer latitude (degrees)
 * @param {number} longitude - Observer longitude (degrees)
 * @param {number} elevation - Observer elevation (meters)
 * @returns {Object} { moonrise: JD|null, moonset: JD|null }
 */
function calculateMoonRiseSetForNight(searchStart, searchEnd, latitude, longitude, elevation) {
    const extension = APP_CONFIG.MOON_RISE_SET_EXTENSION_DAYS;
    const result = calculateMoonRiseSet(searchStart, searchEnd, latitude, longitude, elevation);

    if (result.moonrise && !result.moonset) {
        result.moonset = calculateMoonRiseSet(searchEnd, searchEnd + extension, latitude, longitude, elevation).moonset;
    } else if (result.moonset && !result.moonrise) {
        result.moonrise = calculateMoonRiseSet(searchStart - extension, searchStart, latitude, longitude, elevation).moonrise;
    }

    return result;
}
