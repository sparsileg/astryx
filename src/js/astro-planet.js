/**
 * astro-planet.js
 * The major planets' positions, Mercury to Neptune (Issue #464)
 *
 * Accuracy:
 * - Mercury, Venus, Mars, Uranus and Neptune: heliocentric positions from
 *   JPL's approximate Keplerian elements with linear rates (E. M. Standish,
 *   Table 1), fitted to 1800-2050; outside those years the error grows.
 *   JPL's nominal heliocentric errors in longitude: Mercury 15", Venus 20",
 *   Mars 40", Uranus 50", Neptune 10".
 * - Jupiter and Saturn: the elements leave out the two planets' pull on
 *   each other, which puts them up to 10' and 17' off over 1980-2060. Their
 *   positions come instead from VSOP87 (Bretagnon & Francou 1988, version
 *   B: heliocentric, J2000 ecliptic), shortened to the terms whose size
 *   over a century either side of 2000 is above 1e-5 rad (2") in longitude
 *   and latitude and 1e-4 AU in distance: 58 terms for Jupiter, 89 for
 *   Saturn (Issue #464). Schlyter's dozen perturbation terms were tried
 *   first: they correct a different set of elements, and on these they
 *   made Saturn worse.
 * - Seen from the Earth, against JPL Horizons: Mercury, Venus and Uranus
 *   within 12", Mars and Neptune within 33" on three dates in 2026-2027;
 *   Jupiter and Saturn within 14" every 73 days 1980-2060
 *   (tests/planet.test.js). PLANET_ERROR_ARCMIN holds the figure Object
 *   Detail quotes for each.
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
// Table 1, 1800-2050); degrees and AU, keyed by the planet's name in lower
// case. Jupiter and Saturn use PLANET_VSOP87 instead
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

// VSOP87B series for Jupiter and Saturn, shortened as the header says
// (IMCCE, ftp.imcce.fr/pub/ephem/planets/vsop87, VSOP87B.jup and .sat).
// For each of L, B (radians) and R (AU), the terms [A, B, C] by power of
// t, Julian millennia of TDB from J2000: sum of t^n * A * cos(B + C * t)
const PLANET_VSOP87 = {
    jupiter: {
        L: [
            [
                [0.59954691494, 0, 0],
                [0.09695898719, 5.06191793158, 529.6909650946],
                [0.00573610142, 1.44406205629, 7.1135470008],
                [0.00306389205, 5.41734730184, 1059.3819301892],
                [0.00097178296, 4.14264726552, 632.7837393132],
                [0.00072903078, 3.64042916389, 522.5774180938],
                [0.00064263975, 3.41145165351, 103.0927742186],
                [0.00039806064, 2.29376740788, 419.4846438752],
                [0.00038857767, 1.27231755835, 316.3918696566],
                [0.00027964629, 1.7845459182, 536.8045120954],
                [0.0001358973, 5.7748104079, 1589.0728952838],
                [0.00008246349, 3.5822792584, 206.1855484372],
                [0.00008768704, 3.63000308199, 949.1756089698],
                [0.00007368042, 5.0810119427, 735.8765135318],
                [0.0000626315, 0.02497628807, 213.299095438],
                [0.00006114062, 4.51319998626, 1162.4747044078],
                [0.00004905396, 1.32084470588, 110.2063212194],
                [0.00005305285, 1.30671216791, 14.2270940016],
                [0.00005305441, 4.18625634012, 1052.2683831884],
                [0.00004647248, 4.69958103684, 3.9321532631],
                [0.00003045023, 4.31676431084, 426.598190876],
                [0.00002609999, 1.56667394063, 846.0828347512],
                [0.00002028191, 1.06376530715, 3.1813937377],
                [0.00001764763, 2.14148655117, 1066.49547719],
                [0.00001722972, 3.88036268267, 1265.5674786264],
                [0.00001920945, 0.97168196472, 639.897286314],
                [0.00001633223, 3.58201833555, 515.463871093],
                [0.00001431999, 4.29685556046, 625.6701923124],
            ],
            [
                [529.69096508814, 0, 0],
                [0.00489503243, 4.2208293947, 529.6909650946],
                [0.00228917222, 6.02646855621, 7.1135470008],
                [0.00030099479, 4.54540782858, 1059.3819301892],
                [0.0002072092, 5.45943156902, 522.5774180938],
                [0.00012103653, 0.16994816098, 536.8045120954],
            ],
        ],
        B: [
            [
                [0.02268615702, 3.55852606721, 529.6909650946],
                [0.00109971634, 3.90809347197, 1059.3819301892],
                [0.00110090358, 0, 0],
                [0.00008101428, 3.60509572885, 522.5774180938],
                [0.00006043996, 4.25883108339, 1589.0728952838],
                [0.00006437782, 0.30627119215, 536.8045120954],
                [0.0000110688, 2.9853440952, 1162.4747044078],
            ],
            [
                [0.00078203446, 1.52377859742, 529.6909650946],
            ],
        ],
        R: [
            [
                [5.20887429326, 0, 0],
                [0.25209327119, 3.49108639871, 529.6909650946],
                [0.00610599976, 3.84115365948, 1059.3819301892],
                [0.00282029458, 2.57419881293, 632.7837393132],
                [0.00187647346, 2.07590383214, 522.5774180938],
                [0.00086792905, 0.71001145545, 419.4846438752],
                [0.00072062974, 0.21465724607, 536.8045120954],
                [0.00065517248, 5.9799588479, 316.3918696566],
                [0.00029134542, 1.67759379655, 103.0927742186],
                [0.00030135335, 2.16132003734, 949.1756089698],
                [0.00023453271, 3.54023522184, 735.8765135318],
                [0.00022283743, 4.19362594399, 1589.0728952838],
                [0.00023947298, 0.2745803748, 7.1135470008],
                [0.00013032614, 2.96042965363, 1162.4747044078],
                [0.00012749023, 2.71550286592, 1052.2683831884],
            ],
            [
                [0.0127180152, 2.64937512894, 529.6909650946],
            ],
        ],
    },
    saturn: {
        L: [
            [
                [0.87401354025, 0, 0],
                [0.11107659762, 3.96205090159, 213.299095438],
                [0.01414150957, 4.58581516874, 7.1135470008],
                [0.00398379389, 0.52112032699, 206.1855484372],
                [0.00350769243, 3.30329907896, 426.598190876],
                [0.00206816305, 0.24658372002, 103.0927742186],
                [0.000792713, 3.84007056878, 220.4126424388],
                [0.00023990355, 4.66976924553, 110.2063212194],
                [0.00016573588, 0.43719228296, 419.4846438752],
                [0.00014906995, 5.76903183869, 316.3918696566],
                [0.0001582029, 0.93809155235, 632.7837393132],
                [0.00014609559, 1.56518472, 3.9321532631],
                [0.00013160301, 4.44891291899, 14.2270940016],
                [0.00015053543, 2.71669915667, 639.897286314],
                [0.00013005299, 5.98119023644, 11.0457002639],
                [0.00010725067, 3.12939523827, 202.2533951741],
                [0.00005863206, 0.23656938524, 529.6909650946],
                [0.00005227757, 4.20783365759, 3.1813937377],
                [0.00006126317, 1.76328667907, 277.0349937414],
                [0.00005019687, 3.17787728405, 433.7117378768],
                [0.0000459255, 0.61977744975, 199.0720014364],
                [0.00004005867, 2.24479718502, 63.7358983034],
                [0.00002953796, 0.98280366998, 95.9792272178],
                [0.0000387367, 3.22283226966, 138.5174968707],
                [0.00002461186, 2.03163875071, 735.8765135318],
                [0.00003269484, 0.77492638211, 949.1756089698],
                [0.00001758145, 3.2658010994, 522.5774180938],
                [0.00001640172, 5.5050445305, 846.0828347512],
                [0.00001391327, 4.02333150505, 323.5054166574],
                [0.00001580648, 4.37265307169, 309.2783226558],
                [0.00001123498, 2.83726798446, 415.5524906121],
                [0.00001017275, 3.71700135395, 227.5261894396],
                [0.00001087229, 4.1834325756, 2.4476805548],
            ],
            [
                [213.2990952169, 0, 0],
                [0.01297370862, 1.82834923978, 213.299095438],
                [0.00564345393, 2.88499717272, 7.1135470008],
                [0.00093734369, 1.06311793502, 426.598190876],
                [0.00107674962, 2.27769131009, 206.1855484372],
                [0.00040244455, 2.04108104671, 220.4126424388],
                [0.00019941774, 1.2795439047, 103.0927742186],
                [0.00010511678, 2.7488034213, 14.2270940016],
            ],
            [
                [0.0011644133, 1.17988132879, 7.1135470008],
            ],
        ],
        B: [
            [
                [0.04330678039, 3.60284428399, 213.299095438],
                [0.00240348302, 2.85238489373, 426.598190876],
                [0.00084745939, 0, 0],
                [0.00030863357, 3.48441504555, 220.4126424388],
                [0.00034116062, 0.57297307557, 206.1855484372],
                [0.0001473407, 2.11846596715, 639.897286314],
                [0.00009916667, 5.79003188904, 419.4846438752],
                [0.00006993564, 4.7360468972, 7.1135470008],
                [0.00004807588, 5.43305312061, 316.3918696566],
                [0.00004788392, 4.96512926584, 110.2063212194],
                [0.00003432125, 2.732557466, 433.7117378768],
                [0.00001506129, 6.01304519391, 103.0927742186],
                [0.00001060298, 5.6309929646, 529.6909650946],
            ],
            [
                [0.00198927992, 4.93901017903, 213.299095438],
                [0.00036947916, 3.14159265359, 0],
                [0.00017966989, 0.5197943111, 426.598190876],
                [0.00010919721, 1.79463271368, 220.4126424388],
                [0.00013320265, 2.26481519893, 206.1855484372],
            ],
        ],
        R: [
            [
                [9.55758135486, 0, 0],
                [0.52921382865, 2.39226219573, 213.299095438],
                [0.01873679867, 5.2354960466, 206.1855484372],
                [0.01464663929, 1.64763042902, 426.598190876],
                [0.00821891141, 5.93520042303, 316.3918696566],
                [0.00547506923, 5.0153261898, 103.0927742186],
                [0.0037168465, 2.27114821115, 220.4126424388],
                [0.00361778765, 3.13904301847, 7.1135470008],
                [0.00140617506, 5.70406606781, 632.7837393132],
                [0.00108974848, 3.29313390175, 110.2063212194],
                [0.00069006962, 5.94099540992, 419.4846438752],
                [0.00061053367, 0.94037691801, 639.897286314],
                [0.00048913294, 1.55733638681, 202.2533951741],
                [0.00034143772, 0.19519102597, 277.0349937414],
                [0.00032401773, 5.47084567016, 949.1756089698],
                [0.00020936596, 0.46349251129, 735.8765135318],
                [0.000208393, 1.52102476129, 433.7117378768],
                [0.00020746751, 5.33255457763, 199.0720014364],
                [0.00015298404, 3.0594381494, 529.6909650946],
                [0.00014296484, 2.60433479142, 323.5054166574],
                [0.00011993338, 5.98050967385, 846.0828347512],
                [0.00011380257, 1.7310542704, 522.5774180938],
                [0.00012884624, 1.64890652873, 138.5174968707],
            ],
            [
                [0.0618298134, 0.2584351148, 213.299095438],
                [0.00506577242, 0.71114625261, 206.1855484372],
                [0.00341394029, 5.79635741658, 426.598190876],
                [0.00188491195, 0.47215589652, 220.4126424388],
                [0.00186261486, 3.14159265359, 0],
                [0.00143891146, 1.40744822888, 7.1135470008],
            ],
        ],
    },
};

// Each planet's heliocentric J2000 ecliptic position, jdTT => { x, y, z } AU
const PLANET_HELIOCENTRIC = {
    mercury: jdTT => getStandishHeliocentric(PLANET_ELEMENTS.mercury, jdTT),
    venus: jdTT => getStandishHeliocentric(PLANET_ELEMENTS.venus, jdTT),
    mars: jdTT => getStandishHeliocentric(PLANET_ELEMENTS.mars, jdTT),
    jupiter: jdTT => getVsop87Heliocentric(PLANET_VSOP87.jupiter, jdTT),
    saturn: jdTT => getVsop87Heliocentric(PLANET_VSOP87.saturn, jdTT),
    uranus: jdTT => getStandishHeliocentric(PLANET_ELEMENTS.uranus, jdTT),
    neptune: jdTT => getStandishHeliocentric(PLANET_ELEMENTS.neptune, jdTT),
};

// About how far off a position may be, rounded up from the comparison above
const PLANET_ERROR_ARCMIN = {
    mercury: 1, venus: 1, mars: 1, jupiter: 1, saturn: 1, uranus: 1, neptune: 1,
};

/**
 * A heliocentric position from a VSOP87B series (Issue #464)
 * @param {Object} series - { L, B, R }, as PLANET_VSOP87 holds them
 * @param {number} jdTT - Julian Date, TT (as TDB, which differs by ms)
 * @returns {Object} { x, y, z } in AU, J2000 ecliptic
 */
function getVsop87Heliocentric(series, jdTT) {
    const t = (jdTT - 2451545.0) / 365250;
    const sum = powers => powers.reduce((total, terms, n) =>
        total + t ** n * terms.reduce((part, [a, b, c]) => part + a * Math.cos(b + c * t), 0), 0);
    const longitude = sum(series.L);
    const latitude = sum(series.B);
    const radius = sum(series.R);
    return {
        x: radius * Math.cos(latitude) * Math.cos(longitude),
        y: radius * Math.cos(latitude) * Math.sin(longitude),
        z: radius * Math.sin(latitude),
    };
}

/**
 * Whether a target is a major planet: a type APP_CONFIG.PLANET_TYPE record
 * whose name PLANET_HELIOCENTRIC knows (Issue #464)
 * @param {Object} target - a catalogue record, with its type
 * @returns {boolean}
 */
function isMajorPlanet(target) {
    return (target.type ?? '').toUpperCase() === APP_CONFIG.PLANET_TYPE
        && Object.hasOwn(PLANET_HELIOCENTRIC, (target.object ?? '').toLowerCase());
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
    return {
        ...getAstrometricPosition(PLANET_HELIOCENTRIC[key], jd, observer),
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
    const track = getAstrometricTrack(PLANET_HELIOCENTRIC[key], observer);
    return jd => ({ ...track(jd), errorArcmin: PLANET_ERROR_ARCMIN[key] });
}
