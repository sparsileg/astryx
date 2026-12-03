/**
 * astro-planet.js
 * The major planets' positions, Mercury to Neptune (Issue #464)
 *
 * Accuracy:
 * - Heliocentric positions from JPL's approximate Keplerian elements with
 *   linear rates (E. M. Standish, Table 1), fitted to 1800-2050; outside
 *   those years the error grows. JPL's nominal heliocentric errors in
 *   longitude: Mercury 15", Venus 20", Mars 40", Jupiter 400", Saturn 600",
 *   Uranus 50", Neptune 10" (the elements leave out the planets' mutual
 *   perturbations, largest for Jupiter and Saturn).
 * - Seen from the Earth, against JPL Horizons on three dates in 2026-2027
 *   (tests/planet.test.js): Mercury, Venus and Uranus within 12", Mars and
 *   Neptune within 33", Jupiter 2' and Saturn 5'. PLANET_ERROR_ARCMIN holds
 *   the figure Object Detail quotes for each.
 * - The elements of Jupiter to Neptune are their systems' barycentres; the
 *   planet itself is within a fraction of an arcsecond of it.
 * - Astrometric J2000 RA/Dec, corrected for light-time, topocentric when an
 *   observer is given, with the Earth from the same table: as
 *   getAstrometricPosition in astro-minor-planet.js, with its limits.
 * - Pluto and the dwarf planets are minor planets, with orbits from the
 *   Minor Planet Center (astro-minor-planet.js).
 */

// Mean elements and rates per Julian century from J2000 (E. M. Standish,
// "Keplerian Elements for Approximate Positions of the Major Planets", JPL,
// Table 1, 1800-2050); degrees and AU, keyed by the planet's name in lower case
const PLANET_ELEMENTS = {
    mercury: {
        a: [0.38709927, 0.00000037],
        e: [0.20563593, 0.00001906],
        i: [7.00497902, -0.00594749],
        meanLongitude: [252.25032350, 149472.67411175],
        longitudeOfPerihelion: [77.45779628, 0.16047689],
        node: [48.33076593, -0.12534081],
    },
    venus: {
        a: [0.72333566, 0.00000390],
        e: [0.00677672, -0.00004107],
        i: [3.39467605, -0.00078890],
        meanLongitude: [181.97909950, 58517.81538729],
        longitudeOfPerihelion: [131.60246718, 0.00268329],
        node: [76.67984255, -0.27769418],
    },
    mars: {
        a: [1.52371034, 0.00001847],
        e: [0.09339410, 0.00007882],
        i: [1.84969142, -0.00813131],
        meanLongitude: [-4.55343205, 19140.30268499],
        longitudeOfPerihelion: [-23.94362959, 0.44441088],
        node: [49.55953891, -0.29257343],
    },
    jupiter: {
        a: [5.20288700, -0.00011607],
        e: [0.04838624, -0.00013253],
        i: [1.30439695, -0.00183714],
        meanLongitude: [34.39644051, 3034.74612775],
        longitudeOfPerihelion: [14.72847983, 0.21252668],
        node: [100.47390909, 0.20469106],
    },
    saturn: {
        a: [9.53667594, -0.00125060],
        e: [0.05386179, -0.00050991],
        i: [2.48599187, 0.00193609],
        meanLongitude: [49.95424423, 1222.49362201],
        longitudeOfPerihelion: [92.59887831, -0.41897216],
        node: [113.66242448, -0.28867794],
    },
    uranus: {
        a: [19.18916464, -0.00196176],
        e: [0.04725744, -0.00004397],
        i: [0.77263783, -0.00242939],
        meanLongitude: [313.23810451, 428.48202785],
        longitudeOfPerihelion: [170.95427630, 0.40805281],
        node: [74.01692503, 0.04240589],
    },
    neptune: {
        a: [30.06992276, 0.00026291],
        e: [0.00859048, 0.00005105],
        i: [1.77004347, 0.00035372],
        meanLongitude: [-55.12002969, 218.45945325],
        longitudeOfPerihelion: [44.96476227, -0.32241464],
        node: [131.78422574, -0.00508664],
    },
};

// About how far off a position may be, rounded up from the comparison above
const PLANET_ERROR_ARCMIN = {
    mercury: 1, venus: 1, mars: 1, jupiter: 3, saturn: 5, uranus: 1, neptune: 1,
};

/**
 * Whether a target is a major planet: a type APP_CONFIG.PLANET_TYPE record
 * whose name the elements table knows (Issue #464)
 * @param {Object} target - a catalogue record, with its type
 * @returns {boolean}
 */
function isMajorPlanet(target) {
    return (target.type ?? '').toUpperCase() === APP_CONFIG.PLANET_TYPE
        && Object.hasOwn(PLANET_ELEMENTS, (target.object ?? '').toLowerCase());
}

/**
 * A major planet's astrometric J2000 position seen from the Earth's centre,
 * or from a site on it (Issue #464)
 * @param {string} name - The planet's name, "Mars"
 * @param {number} jd - Julian Date, UTC
 * @param {Object|null} observer - { latitude, longitude, elevation } for a
 *   topocentric position; null for a geocentric one
 * @returns {Object} { ra: hours, dec: degrees, distance: AU,
 *   errorArcmin: about how far off it may be }
 */
function getPlanetPosition(name, jd, observer = null) {
    const key = name.toLowerCase();
    const elements = PLANET_ELEMENTS[key];
    return {
        ...getAstrometricPosition(jdTT => getStandishHeliocentric(elements, jdTT), jd, observer),
        errorArcmin: PLANET_ERROR_ARCMIN[key],
    };
}

/**
 * A major planet's track from a site (getAstrometricTrack in
 * astro-minor-planet.js), each position as getPlanetPosition gives it
 * (Issue #462 step 2)
 * @returns {Function} jd (UTC) => { ra, dec, distance, errorArcmin }
 */
function getPlanetTrack(name, observer) {
    const key = name.toLowerCase();
    const elements = PLANET_ELEMENTS[key];
    const track = getAstrometricTrack(jdTT => getStandishHeliocentric(elements, jdTT), observer);
    return jd => ({ ...track(jd), errorArcmin: PLANET_ERROR_ARCMIN[key] });
}
