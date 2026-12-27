/**
 * astro-minor-planet.js
 * Minor planet positions from osculating orbital elements (Issue #462)
 *
 * Accuracy:
 * - Two-body (Kepler) motion from the Minor Planet Center's osculating
 *   elements: no planetary perturbations, no non-gravitational forces (the
 *   Yarkovsky term some orbits carry is ignored). Near the elements' epoch a
 *   main-belt position matches JPL Horizons to a few arcseconds; it drifts
 *   by tens of arcseconds to arcminutes over the months either side
 *   (Ceres, Vesta, and Apophis away from the Earth: 5" at the epoch, 15"
 *   six months on, 36" nine months on; tests/minor-planet.test.js). Near-Earth objects close to a planet drift
 *   much faster: inside APP_CONFIG.MINOR_PLANET_CLOSE_APPROACH_AU the
 *   position is flagged approximate, to be checked against JPL Horizons.
 * - The Earth is the Earth-Moon barycentre from JPL's approximate
 *   Keplerian elements (Standish, valid 1800-2050, ~20" in longitude),
 *   less the Moon's share, from getMoonPosition at the Moon's mean distance
 *   (good to ~300 km, which matters only for a close approach).
 * - Astrometric J2000 RA/Dec, like the catalogue: corrected for light-time,
 *   with no aberration, nutation, light deflection or refraction.
 *   Topocentric when an observer is given (the site's parallax, with its
 *   elevation, on the WGS84 ellipsoid; the site's vector ignores
 *   precession, a negligible fraction of the parallax).
 * - TT - UTC is fixed at 69.184 s (leap seconds since 2017), good while no
 *   leap second is added; it moves a main-belt position under 1".
 * - Elliptic orbits only (e < 1).
 * - A track (getAstrometricTrack, which the views sample, Issue #462 step 2)
 *   interpolates linearly between geocentric positions worked out once
 *   every TRACK_NODE_DAYS, adding the site's parallax at the time itself,
 *   with the light-time from the Earth's centre (the site changes it by
 *   0.02 s at most). That adds well under an arcsecond farther than
 *   APP_CONFIG.MINOR_PLANET_CLOSE_APPROACH_AU; closer, each position is
 *   worked out in full.
 */

const GAUSS_GRAVITATIONAL_CONSTANT = 0.01720209895;      // rad/day, k
const SPEED_OF_LIGHT_AU_PER_DAY = 173.1446326846693;
const TT_MINUS_UTC_DAYS = 69.184 / 86400;
const MJD_OFFSET = 2400000.5;                              // JD - MJD
const AU_KM = 149597870.7;
const EARTH_EQUATORIAL_RADIUS_KM = 6378.137;               // WGS84
const EARTH_FLATTENING = 1 / 298.257223563;                // WGS84
const MOON_MEAN_DISTANCE_AU = 384400 / AU_KM;
const MOON_MASS_FRACTION = 0.0121505856;                   // Moon / (Earth + Moon)
const LIGHT_TIME_ITERATIONS = 3;
const KEPLER_TOLERANCE_RAD = 1e-12;
const KEPLER_MAX_ITERATIONS = 50;
const ARCSEC_PER_DEGREE = 3600;
const TRACK_NODE_DAYS = 1 / 24;                            // a track's geocentric positions, hourly

// The Earth-Moon barycentre's mean elements and rates per Julian century
// from J2000 (E. M. Standish, "Keplerian Elements for Approximate Positions
// of the Major Planets", JPL, Table 1); degrees and AU
const EARTH_MOON_BARYCENTRE_ELEMENTS = {
    a: [1.00000261, 0.00000562],
    e: [0.01671123, -0.00004392],
    i: [-0.00001531, -0.01294668],
    meanLongitude: [100.46457166, 35999.37244981],
    longitudeOfPerihelion: [102.93768193, 0.32327364],
    node: [0, 0],
};

/**
 * Solve Kepler's equation M = E - e sin E for an elliptic orbit (Newton's
 * method from Danby's starting value, which converges for any e < 1)
 * @param {number} meanAnomaly - M in radians
 * @param {number} e - Eccentricity, 0 <= e < 1
 * @returns {number} Eccentric anomaly E in radians, in the same turn as M
 */
function solveKepler(meanAnomaly, e) {
    const turns = Math.round(meanAnomaly / (2 * Math.PI)) * 2 * Math.PI;
    const m = meanAnomaly - turns;                 // -pi..pi
    let E = m + Math.sign(Math.sin(m)) * 0.85 * e;
    for (let n = 0; n < KEPLER_MAX_ITERATIONS; n++) {
        const step = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
        E -= step;
        if (Math.abs(step) < KEPLER_TOLERANCE_RAD) break;
    }
    return E + turns;
}

/**
 * Heliocentric J2000 ecliptic position on a Keplerian orbit
 * @param {Object} el - { a (AU), e, i, node, argperi, meanAnomaly (degrees) }
 * @param {number} meanAnomalyRad - The mean anomaly at the time, radians
 * @returns {Object} { x, y, z } in AU
 */
function keplerianToEcliptic(el, meanAnomalyRad) {
    const E = solveKepler(meanAnomalyRad, el.e);
    const xOrbit = el.a * (Math.cos(E) - el.e);
    const yOrbit = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
    const w = degreesToRadians(el.argperi);
    const node = degreesToRadians(el.node);
    const inc = degreesToRadians(el.i);
    const xNode = xOrbit * Math.cos(w) - yOrbit * Math.sin(w);  // in the orbit plane, from the node
    const yNode = xOrbit * Math.sin(w) + yOrbit * Math.cos(w);
    return {
        x: xNode * Math.cos(node) - yNode * Math.cos(inc) * Math.sin(node),
        y: xNode * Math.sin(node) + yNode * Math.cos(inc) * Math.cos(node),
        z: yNode * Math.sin(inc),
    };
}

/**
 * A minor planet's heliocentric J2000 ecliptic position
 * @param {Object} elements - { a, e, i, node, argperi, meanAnomaly, epochJD (TT) }
 * @param {number} jdTT - Julian Date, TT
 * @returns {Object} { x, y, z } in AU
 */
function getMinorPlanetHeliocentric(elements, jdTT) {
    const meanMotion = GAUSS_GRAVITATIONAL_CONSTANT / Math.pow(elements.a, 1.5);
    const M = degreesToRadians(elements.meanAnomaly) + meanMotion * (jdTT - elements.epochJD);
    return keplerianToEcliptic(elements, M);
}

/**
 * A heliocentric J2000 ecliptic position from Standish's mean elements and
 * their rates per Julian century (the Earth-Moon barycentre here, the major
 * planets in astro-planet.js, Issue #464)
 * @param {Object} elements - { a, e, i, meanLongitude, longitudeOfPerihelion,
 *   node }, each [value at J2000, rate per century], AU and degrees
 * @param {number} jdTT - Julian Date, TT
 * @returns {Object} { x, y, z } in AU
 */
function getStandishHeliocentric(elements, jdTT) {
    const T = (jdTT - 2451545.0) / 36525;
    const at = ([value, rate]) => value + rate * T;
    const perihelion = at(elements.longitudeOfPerihelion);
    const node = at(elements.node);
    return keplerianToEcliptic(
        { a: at(elements.a), e: at(elements.e), i: at(elements.i), node, argperi: perihelion - node },
        degreesToRadians(at(elements.meanLongitude) - perihelion));
}

/**
 * The Earth's heliocentric J2000 ecliptic position
 * @param {number} jdTT - Julian Date, TT
 * @returns {Object} { x, y, z } in AU
 */
function getEarthHeliocentric(jdTT) {
    const barycentre = getStandishHeliocentric(EARTH_MOON_BARYCENTRE_ELEMENTS, jdTT);
    // The Earth sits off the barycentre, away from the Moon
    const moon = getMoonPosition(jdTT);
    const moonVector = equatorialToEcliptic(sphericalToVector(moon.ra, moon.dec, MOON_MEAN_DISTANCE_AU));
    return {
        x: barycentre.x - MOON_MASS_FRACTION * moonVector.x,
        y: barycentre.y - MOON_MASS_FRACTION * moonVector.y,
        z: barycentre.z - MOON_MASS_FRACTION * moonVector.z,
    };
}

/**
 * The observer's offset from the Earth's centre, J2000 ecliptic
 * @param {number} jd - Julian Date, UTC
 * @param {Object} observer - { latitude, longitude (negative west), elevation (m) }
 * @returns {Object} { x, y, z } in AU
 */
function getObserverGeocentric(jd, observer) {
    const phi = degreesToRadians(observer.latitude);
    const heightRadii = (observer.elevation ?? 0) / 1000 / EARTH_EQUATORIAL_RADIUS_KM;
    const u = Math.atan((1 - EARTH_FLATTENING) * Math.tan(phi));
    const rhoCos = Math.cos(u) + heightRadii * Math.cos(phi);
    const rhoSin = (1 - EARTH_FLATTENING) * Math.sin(u) + heightRadii * Math.sin(phi);
    const lst = hoursToRadians(getLST(jd, observer.longitude));
    const radius = EARTH_EQUATORIAL_RADIUS_KM / AU_KM;
    return equatorialToEcliptic({
        x: radius * rhoCos * Math.cos(lst),
        y: radius * rhoCos * Math.sin(lst),
        z: radius * rhoSin,
    });
}

function sphericalToVector(raHours, decDeg, distance) {
    const ra = hoursToRadians(raHours);
    const dec = degreesToRadians(decDeg);
    return {
        x: distance * Math.cos(dec) * Math.cos(ra),
        y: distance * Math.cos(dec) * Math.sin(ra),
        z: distance * Math.sin(dec),
    };
}

function equatorialToEcliptic(v) {
    const eps = degreesToRadians(OBLIQUITY_J2000_DEG);
    return {
        x: v.x,
        y: v.y * Math.cos(eps) + v.z * Math.sin(eps),
        z: -v.y * Math.sin(eps) + v.z * Math.cos(eps),
    };
}

function eclipticToEquatorial(v) {
    const eps = degreesToRadians(OBLIQUITY_J2000_DEG);
    return {
        x: v.x,
        y: v.y * Math.cos(eps) - v.z * Math.sin(eps),
        z: v.y * Math.sin(eps) + v.z * Math.cos(eps),
    };
}

/**
 * A solar system body's astrometric J2000 position seen from the Earth's
 * centre, or from a site on it (Issues #462, #464)
 * @param {Function} heliocentricAt - jdTT => its heliocentric J2000
 *   ecliptic { x, y, z } in AU
 * @param {number} jd - Julian Date, UTC
 * @param {Object|null} observer - { latitude, longitude, elevation } for a
 *   topocentric position; null for a geocentric one
 * @returns {Object} { ra: hours, dec: degrees, distance: AU }
 */
function getAstrometricPosition(heliocentricAt, jd, observer) {
    return equatorialToPosition(getAstrometricVector(heliocentricAt, jd, observer));
}

/**
 * As getAstrometricPosition, as an equatorial J2000 vector from the
 * observer to the body
 * @returns {Object} { x, y, z } in AU
 */
function getAstrometricVector(heliocentricAt, jd, observer) {
    const jdTT = jd + TT_MINUS_UTC_DAYS;
    const earth = getEarthHeliocentric(jdTT);
    const site = observer ? getObserverGeocentric(jd, observer) : { x: 0, y: 0, z: 0 };
    const from = { x: earth.x + site.x, y: earth.y + site.y, z: earth.z + site.z };

    // Where the planet was when the light left it
    let lightTime = 0;
    let d;
    for (let n = 0; n < LIGHT_TIME_ITERATIONS; n++) {
        const p = heliocentricAt(jdTT - lightTime);
        d = { x: p.x - from.x, y: p.y - from.y, z: p.z - from.z };
        lightTime = Math.hypot(d.x, d.y, d.z) / SPEED_OF_LIGHT_AU_PER_DAY;
    }
    return eclipticToEquatorial(d);
}

/** RA/Dec and distance of an equatorial vector: { ra: hours, dec: degrees, distance: AU } */
function equatorialToPosition(eq) {
    const distance = Math.hypot(eq.x, eq.y, eq.z);
    let ra = radiansToDegrees(Math.atan2(eq.y, eq.x)) / 15;
    if (ra < 0) ra += 24;
    return { ra, dec: radiansToDegrees(Math.asin(eq.z / distance)), distance };
}

/**
 * A solar system body's track from a site, for sampling at many times
 * (Issue #462 step 2): the same positions as getAstrometricPosition, within
 * the limits in this file's header, for a fraction of the work. Geocentric
 * positions are worked out once every TRACK_NODE_DAYS and kept.
 * @param {Function} heliocentricAt - jdTT => its heliocentric J2000
 *   ecliptic { x, y, z } in AU
 * @param {Object|null} observer - { latitude, longitude, elevation }, or
 *   null for positions from the Earth's centre
 * @returns {Function} jd (UTC) => { ra: hours, dec: degrees, distance: AU }
 */
function getAstrometricTrack(heliocentricAt, observer) {
    const nodes = new Map();
    const node = k => {
        let v = nodes.get(k);
        if (!v) {
            v = getAstrometricVector(heliocentricAt, k * TRACK_NODE_DAYS, null);
            nodes.set(k, v);
        }
        return v;
    };
    return jd => {
        const k = Math.floor(jd / TRACK_NODE_DAYS);
        const f = jd / TRACK_NODE_DAYS - k;
        const a = node(k);
        const b = node(k + 1);
        const geo = { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: a.z + f * (b.z - a.z) };
        if (Math.hypot(geo.x, geo.y, geo.z) < APP_CONFIG.MINOR_PLANET_CLOSE_APPROACH_AU) {
            return getAstrometricPosition(heliocentricAt, jd, observer);
        }
        if (!observer) return equatorialToPosition(geo);
        const site = eclipticToEquatorial(getObserverGeocentric(jd, observer));
        return equatorialToPosition({ x: geo.x - site.x, y: geo.y - site.y, z: geo.z - site.z });
    };
}

/**
 * A minor planet's astrometric J2000 position seen from the Earth's centre,
 * or from a site on it (Issue #462)
 * @param {Object} elements - { a, e, i, node, argperi, meanAnomaly, epochJD (TT) }
 * @param {number} jd - Julian Date, UTC
 * @param {Object|null} observer - { latitude, longitude, elevation } for a
 *   topocentric position; null for a geocentric one
 * @returns {Object} { ra: hours, dec: degrees, distance: AU,
 *   approximate: true inside APP_CONFIG.MINOR_PLANET_CLOSE_APPROACH_AU }
 */
function getMinorPlanetPosition(elements, jd, observer = null) {
    const position = getAstrometricPosition(jdTT => getMinorPlanetHeliocentric(elements, jdTT), jd, observer);
    return { ...position, approximate: position.distance < APP_CONFIG.MINOR_PLANET_CLOSE_APPROACH_AU };
}

/**
 * A minor planet's track from a site (getAstrometricTrack), each position
 * as getMinorPlanetPosition gives it (Issue #462 step 2)
 * @returns {Function} jd (UTC) => { ra, dec, distance, approximate }
 */
function getMinorPlanetTrack(elements, observer) {
    const track = getAstrometricTrack(jdTT => getMinorPlanetHeliocentric(elements, jdTT), observer);
    return jd => {
        const position = track(jd);
        return { ...position, approximate: position.distance < APP_CONFIG.MINOR_PLANET_CLOSE_APPROACH_AU };
    };
}

/**
 * How fast a track crosses the background stars, over the hour centred on a time
 * @param {Function} track - jd => { ra, dec }, from getAstrometricTrack
 * @param {number} jd - Julian Date (UT)
 * @returns {number} Arcseconds an hour
 */
function getAngularSpeed(track, jd) {
    const before = track(jd - 1 / 48);
    const after = track(jd + 1 / 48);
    return getAngularSeparation(before.ra, before.dec, after.ra, after.dec) * ARCSEC_PER_DEGREE;
}

/**
 * The angle a sphere spans in the sky (Issue #548)
 * @param {number} diameterKm - Its diameter
 * @param {number} distanceAU - The observer's distance from its centre
 * @returns {number} Arcseconds
 */
function getAngularDiameter(diameterKm, distanceAU) {
    return 2 * Math.asin(diameterKm / 2 / (distanceAU * AU_KM)) * 180 / Math.PI * ARCSEC_PER_DEGREE;
}
