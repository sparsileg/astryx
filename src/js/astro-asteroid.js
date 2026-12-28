/**
 * astro-asteroid.js
 * Which asteroids cross a field of view, how bright they are, and the
 * faintest magnitude a sub shows (Issue #531)
 *
 * Accuracy:
 * - Positions are astro-minor-planet.js's two-body ones, with its limits:
 *   good near the orbits' epoch, some arcseconds off half a year away and
 *   minutes of arc after two years (APP_CONFIG.ASTEROID_DRIFT). With JPL's
 *   orbits for the night (Issue #549), about 1".
 * - The search looks at every orbit once, at the middle of the time asked
 *   about, with a rough geocentric position and speed, and keeps those that
 *   could reach the field. Only those get the full topocentric track.
 * - Magnitudes are the H, G system's (Bowell et al. 1989), V band. The H of
 *   most faint asteroids is good to a few tenths of a magnitude, and their
 *   rotation can add as much again.
 * - The magnitude limit is an estimate, good to about half a magnitude:
 *   typical values stand in for the sensor, the seeing and the sky
 *   (APP_CONFIG.ASTEROID_LIMIT_MODEL).
 */

// asteroidOrbitTable's columns, for each asteroid: the orbit's axes times a
// and b as equatorial J2000 vectors (AU), eccentricity, mean motion
// (radians/day) and mean anomaly at J2000 (radians)
const ASTEROID_TABLE_COLUMNS = 9;
const J2000_JD = 2451545;
const ASTEROID_SEARCH_KEPLER_TOLERANCE_RAD = 1e-7;   // 0.02", for the search's rough positions
const SOLAR_PARALLAX_DEG = 8.794 / ARCSEC_PER_DEGREE; // the Earth's radius seen from 1 AU

/**
 * The orbits worked into what the search needs at any time, so a search is
 * a few multiplications an asteroid
 * @param {Object} orbits - AsteroidOrbits' columns: { count, e, a, i, node,
 *   argperi, meanAnomaly, epoch }
 * @returns {Float64Array} ASTEROID_TABLE_COLUMNS values an asteroid
 */
function asteroidOrbitTable(orbits) {
    const table = new Float64Array(orbits.count * ASTEROID_TABLE_COLUMNS);
    const rad = Math.PI / 180;
    const cosEps = Math.cos(OBLIQUITY_J2000_DEG * rad);
    const sinEps = Math.sin(OBLIQUITY_J2000_DEG * rad);
    for (let k = 0, at = 0; k < orbits.count; k++, at += ASTEROID_TABLE_COLUMNS) {
        const a = orbits.a[k];
        const e = orbits.e[k];
        const b = a * Math.sqrt(1 - e * e);
        const cosW = Math.cos(orbits.argperi[k] * rad), sinW = Math.sin(orbits.argperi[k] * rad);
        const cosN = Math.cos(orbits.node[k] * rad), sinN = Math.sin(orbits.node[k] * rad);
        const cosI = Math.cos(orbits.i[k] * rad), sinI = Math.sin(orbits.i[k] * rad);
        const py = cosW * sinN + sinW * cosI * cosN, pz = sinW * sinI;
        const qy = -sinW * sinN + cosW * cosI * cosN, qz = cosW * sinI;
        table[at] = a * (cosW * cosN - sinW * cosI * sinN);
        table[at + 1] = a * (py * cosEps - pz * sinEps);
        table[at + 2] = a * (py * sinEps + pz * cosEps);
        table[at + 3] = b * (-sinW * cosN - cosW * cosI * sinN);
        table[at + 4] = b * (qy * cosEps - qz * sinEps);
        table[at + 5] = b * (qy * sinEps + qz * cosEps);
        table[at + 6] = e;
        const motion = GAUSS_GRAVITATIONAL_CONSTANT / (a * Math.sqrt(a));
        table[at + 7] = motion;
        table[at + 8] = orbits.meanAnomaly[k] * rad + motion * (J2000_JD - orbits.epoch[k]);
    }
    return table;
}

/**
 * The asteroids that could be in a circle on the sky at some time in a
 * stretch: a rough look at every orbit, with room for what it leaves out
 * (parallax, light-time, a curved path)
 * @param {Object} orbits - AsteroidOrbits' columns, with H
 * @param {Float64Array} table - asteroidOrbitTable's
 * @param {Object} field - { ra (hours), dec (degrees), radiusDeg }
 * @param {number} startJD - UTC
 * @param {number} endJD
 * @param {number} maxMagnitude - fainter ones are left out
 * @returns {number[]} their indices
 */
function asteroidCandidates(orbits, table, field, startJD, endJD, maxMagnitude) {
    const jdTT = (startJD + endJD) / 2 + TT_MINUS_UTC_DAYS;
    const halfDays = (endJD - startJD) / 2;
    const earth = eclipticToEquatorial(getEarthHeliocentric(jdTT));
    const before = eclipticToEquatorial(getEarthHeliocentric(jdTT - TRACK_NODE_DAYS));
    const after = eclipticToEquatorial(getEarthHeliocentric(jdTT + TRACK_NODE_DAYS));
    const ex = earth.x, ey = earth.y, ez = earth.z;
    const evx = (after.x - before.x) / (2 * TRACK_NODE_DAYS);
    const evy = (after.y - before.y) / (2 * TRACK_NODE_DAYS);
    const evz = (after.z - before.z) / (2 * TRACK_NODE_DAYS);
    const c = sphericalToVector(field.ra, field.dec, 1);
    const cx = c.x, cy = c.y, cz = c.z;
    const margin = APP_CONFIG.ASTEROID_SEARCH_MARGIN_DEG;
    const pathMargin = APP_CONFIG.ASTEROID_SEARCH_PATH_MARGIN;
    const turn = 2 * Math.PI;
    const days = jdTT - J2000_JD;
    const { H } = orbits;
    const found = [];
    for (let k = 0, at = 0; k < orbits.count; k++, at += ASTEROID_TABLE_COLUMNS) {
        const e = table[at + 6];
        const motion = table[at + 7];
        let M = table[at + 8] + motion * days;
        M -= turn * Math.round(M / turn);
        let E = M + (M < 0 ? -0.85 : 0.85) * e;
        let sinE, cosE;
        for (let n = 0; n < KEPLER_MAX_ITERATIONS; n++) {
            sinE = Math.sin(E);
            cosE = Math.cos(E);
            const step = (E - e * sinE - M) / (1 - e * cosE);
            E -= step;
            if (step < ASTEROID_SEARCH_KEPLER_TOLERANCE_RAD && step > -ASTEROID_SEARCH_KEPLER_TOLERANCE_RAD) break;
        }
        const u = cosE - e;
        const x = table[at] * u + table[at + 3] * sinE;
        const y = table[at + 1] * u + table[at + 4] * sinE;
        const z = table[at + 2] * u + table[at + 5] * sinE;
        const dx = x - ex, dy = y - ey, dz = z - ez;
        const along = dx * cx + dy * cy + dz * cz;
        if (along <= 0) continue;                      // the other half of the sky
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const sunDistance = Math.sqrt(x * x + y * y + z * z);
        // At its brightest, fully lit; the phase only dims it
        if (H[k] + 5 * Math.log10(sunDistance * distance) > maxMagnitude) continue;
        const separation = Math.acos(Math.min(1, along / distance));
        const rate = motion / (1 - e * cosE);
        const vx = (table[at + 3] * cosE - table[at] * sinE) * rate - evx;
        const vy = (table[at + 4] * cosE - table[at + 1] * sinE) * rate - evy;
        const vz = (table[at + 5] * cosE - table[at + 2] * sinE) * rate - evz;
        const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);       // more than its share across the sky
        const reach = field.radiusDeg + margin + SOLAR_PARALLAX_DEG / distance
            + radiansToDegrees(pathMargin * speed * halfDays / distance);
        if (radiansToDegrees(separation) <= reach) found.push(k);
    }
    return found;
}

/**
 * An asteroid's V magnitude, by the H, G system
 * @param {number} H - Absolute magnitude
 * @param {number} G - Slope parameter
 * @param {number} sunDistance - AU
 * @param {number} distance - From the Earth (AU)
 * @param {number} sunEarthDistance - AU
 * @returns {number}
 */
function getAsteroidMagnitude(H, G, sunDistance, distance, sunEarthDistance) {
    const cosPhase = (sunDistance ** 2 + distance ** 2 - sunEarthDistance ** 2) / (2 * sunDistance * distance);
    const tanHalf = Math.tan(Math.acos(Math.max(-1, Math.min(1, cosPhase))) / 2);
    const phi1 = Math.exp(-3.33 * tanHalf ** 0.63);
    const phi2 = Math.exp(-1.87 * tanHalf ** 1.22);
    return H + 5 * Math.log10(sunDistance * distance) - 2.5 * Math.log10((1 - G) * phi1 + G * phi2);
}

/**
 * The asteroids in a circle on the sky at some time in a stretch, seen from
 * a site
 * @param {Object} orbits - AsteroidOrbits' columns
 * @param {Float64Array} table - asteroidOrbitTable's
 * @param {Object} field - { ra (hours), dec (degrees), radiusDeg }
 * @param {number} startJD - UTC
 * @param {number} endJD
 * @param {Object} observer - { latitude, longitude, elevation }
 * @param {number} maxMagnitude
 * @returns {Object[]} brightest first: { index, magnitude, arcsecPerHour,
 *   closestDeg (from the field's centre), closestJD, fromJD and toJD (in the
 *   circle), elements, approximate (near the Earth) }
 */
function findAsteroidsInField(orbits, table, field, startJD, endJD, observer, maxMagnitude) {
    const midJD = (startJD + endJD) / 2;
    const sunEarth = getEarthHeliocentric(midJD + TT_MINUS_UTC_DAYS);
    const steps = Math.max(1, Math.ceil((endJD - startJD) * 1440 / APP_CONFIG.ASTEROID_TRACK_STEP_MINUTES));
    const found = [];
    for (const index of asteroidCandidates(orbits, table, field, startJD, endJD, maxMagnitude)) {
        const elements = {
            a: orbits.a[index], e: orbits.e[index], i: orbits.i[index], node: orbits.node[index],
            argperi: orbits.argperi[index], meanAnomaly: orbits.meanAnomaly[index], epochJD: orbits.epoch[index],
        };
        const middle = getMinorPlanetPosition(elements, midJD, observer);
        const sun = getMinorPlanetHeliocentric(elements, midJD + TT_MINUS_UTC_DAYS);
        const magnitude = getAsteroidMagnitude(orbits.H[index], orbits.G[index],
            Math.hypot(sun.x, sun.y, sun.z), middle.distance, Math.hypot(sunEarth.x, sunEarth.y, sunEarth.z));
        if (magnitude > maxMagnitude) continue;

        const track = getMinorPlanetTrack(elements, observer);
        let closestDeg = Infinity;
        let closestJD, fromJD, toJD;
        for (let n = 0; n <= steps; n++) {
            const jd = startJD + (endJD - startJD) * n / steps;
            const { ra, dec } = track(jd);
            const separation = getAngularSeparation(ra, dec, field.ra, field.dec);
            if (separation < closestDeg) {
                closestDeg = separation;
                closestJD = jd;
            }
            if (separation <= field.radiusDeg) {
                fromJD ??= jd;
                toJD = jd;
            }
        }
        if (fromJD === undefined) continue;
        found.push({
            index, magnitude, closestDeg, closestJD, fromJD, toJD, elements,
            arcsecPerHour: getAngularSpeed(track, midJD),
            approximate: middle.approximate,
        });
    }
    return found.sort((a, b) => a.magnitude - b.magnitude);
}

/**
 * The faintest star one sub, or a stack of them, shows: where a star's light is
 * ASTEROID_LIMIT_MODEL.SNR times the noise of the sky and the sensor in the
 * pixels it covers
 * @param {Object} imaging - { apertureMm, arcsecPerPixel, exposureS,
 *   skyMag (mag/arcsec², with any moonlight), transmission (a filter's
 *   share of a star's light, and of the sky's), subs (stacked) }
 * @returns {number} V magnitude
 */
function getMagnitudeLimit({ apertureMm, arcsecPerPixel, exposureS, skyMag, transmission = 1, subs = 1 }) {
    const model = APP_CONFIG.ASTEROID_LIMIT_MODEL;
    const areaCm2 = Math.PI * (apertureMm / 20) ** 2;
    const zeroMagRate = model.ZERO_MAG_ELECTRONS * areaCm2 * transmission;  // electrons/s from a magnitude 0 star
    const skyRate = zeroMagRate * 10 ** (-0.4 * skyMag) * arcsecPerPixel ** 2;
    // The pixels a Gaussian star of this width is best measured over
    const pixels = 2.266 * ((model.STAR_FWHM_ARCSEC / arcsecPerPixel) ** 2 + 1);
    const noiseSquared = pixels * (skyRate * exposureS + model.READ_NOISE_ELECTRONS ** 2);
    // A stack's signal grows by the subs and its noise by their square root
    const snr2 = model.SNR ** 2 / subs;
    const star = (snr2 + Math.sqrt(snr2 ** 2 + 4 * snr2 * noiseSquared)) / 2;
    return 2.5 * Math.log10(zeroMagRate * exposureS / star);
}

/**
 * The magnitude limits for a chosen sky rather than a real night: the Moon,
 * if any, and the target at the places in the sky VISIBILITY_LIMIT gives
 * (Issue #559)
 * @param {Object} imaging - { apertureMm, arcsecPerPixel, exposureS, bortle,
 *   moonIllumination (percent, null for no Moon), transmission, subs }
 * @returns {Object} { eye, software } V magnitudes: found by eye, and just
 *   measurable by software
 */
function getVisibilityLimits({ bortle, moonIllumination, ...imaging }) {
    const typical = APP_CONFIG.VISIBILITY_LIMIT;
    const darkSky = APP_CONFIG.BORTLE_SKY_MAG[bortle - 1];
    const brightening = moonIllumination === null ? 0 : getMoonBrightening(getMoonlight(moonIllumination,
        typical.MOON_SEPARATION_DEG, typical.MOON_ALTITUDE_DEG, typical.TARGET_ALTITUDE_DEG), darkSky);
    const software = getMagnitudeLimit({ ...imaging, skyMag: darkSky - brightening });
    return { eye: software - APP_CONFIG.ASTEROID_LIMIT_EYE_MARGIN_MAG, software };
}

/**
 * The darkest sky a position has in a stretch, with moonlight
 * @param {number} raHours
 * @param {number} decDeg
 * @param {number} startJD
 * @param {number} endJD
 * @param {Object} location - { latitude, longitude, elevation, bortle }
 * @returns {number} mag/arcsec²
 */
function getDarkestSkyMag(raHours, decDeg, startJD, endJD, location) {
    const { latitude, longitude, elevation } = location;
    const darkSky = APP_CONFIG.BORTLE_SKY_MAG[(location.bortle ?? APP_CONFIG.DEFAULT_BORTLE) - 1];
    const step = Math.max((endJD - startJD) / APP_CONFIG.ASTEROID_SKY_SAMPLES, 1 / 1440);
    const brightenings = getMoonSamples(startJD, endJD, step, latitude, longitude, elevation).map(moon => {
        if (!moon.up) return 0;
        const moonlight = getMoonlight(getMoonPhase(moon.jd).illumination,
            getAngularSeparation(raHours, decDeg, moon.ra, moon.dec), moon.altitude,
            getAltitude(moon.jd, raHours, decDeg, latitude, longitude));
        return getMoonBrightening(moonlight, darkSky);
    });
    return darkSky - Math.min(...brightenings);
}
