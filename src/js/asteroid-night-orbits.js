/**
 * asteroid-night-orbits.js
 * JPL's own answer for a night too far from the saved orbits' epoch (Issue
 * #549): which asteroids were in the field, from its Small-Body
 * Identification service, and each one's orbit that night, from Horizons.
 * Both include the planets' pull up to that night, which a two-body position
 * from the saved orbits leaves out. Desktop only
 * (src-tauri/src/commands/asteroids.rs).
 *
 * JPL is told the field, the time and the magnitude limit, never the
 * location: it answers for the Earth's center, and the search that follows
 * adds the parallax.
 */

const AsteroidNightOrbits = {

    // The last field asked about, so another magnitude limit, or another try,
    // asks only for what's missing: { key, limit, found, orbits (by name) }
    _last: null,

    /**
     * The asteroids in a field at some time in a stretch, and a little
     * around it, with their orbits at its middle
     * @param {Object} field - { ra (hours), dec, radiusDeg, limit (magnitude) }
     * @param {number} startJD - UTC
     * @param {number} endJD
     * @param {Object} callbacks - onWait({ text, share }): what it waits for,
     *   share from 0 to 1, or null when JPL doesn't say; stopped(): whether
     *   the answer is no longer wanted
     * @returns {Promise<Object|null>} columns as AsteroidOrbits.parse's, with
     *   brieflySeen (JD or null); null when stopped
     */
    async fetch(field, startJD, endJD, { onWait, stopped }) {
        const middleJD = (startJD + endJD) / 2;
        const halfHours = (endJD - startJD) * 12;
        const key = JSON.stringify([field.ra, field.dec, field.radiusDeg, startJD, endJD]);
        const limit = field.limit + APP_CONFIG.ASTEROID_NIGHT_FIELD.MAGNITUDE_MARGIN;
        if (this._last?.key !== key) this._last = { key, limit: -Infinity, found: [], orbits: new Map() };
        const last = this._last;

        if (last.limit < limit) {
            const found = await this._whileWaiting(
                window.__TAURI__.core.invoke('identify_asteroids', { skyBox: this._skyBox(field, middleJD, halfHours, limit) }),
                seconds => onWait({ text: `Asking JPL which asteroids were in the field. This can take a minute. ${seconds} s`, share: null }),
                stopped);
            if (!found) return null;
            Object.assign(last, { found, limit });
        }

        const near = last.found.filter(asteroid => this._couldReach(asteroid, field, halfHours));
        for (const [n, { name }] of near.entries()) {
            onWait({ text: `Getting the asteroids' orbits from JPL: ${n} of ${near.length}`, share: n / near.length });
            // One at a time: Horizons turns away several at once
            if (!last.orbits.has(name)) {
                last.orbits.set(name, await window.__TAURI__.core.invoke('fetch_asteroid_elements', {
                    number: MinorPlanetOrbits.asteroidNumber(name), designation: name, jd: middleJD + TT_MINUS_UTC_DAYS,
                }));
            }
            if (stopped()) return null;
        }
        return this._columns(near.map(({ name }) => ({ ...last.orbits.get(name), name })), middleJD);
    },

    /** The box around the field, for the parallax and an asteroid that crosses it before or after the middle */
    _skyBox({ ra, dec, radiusDeg }, middleJD, halfHours, limit) {
        const { MARGIN_DEG, ARCSEC_PER_HOUR } = APP_CONFIG.ASTEROID_NIGHT_FIELD;
        const radius = radiusDeg + MARGIN_DEG + ARCSEC_PER_HOUR * halfHours / ARCSEC_PER_DEGREE;
        const rad = Math.PI / 180;
        return {
            time: jdToDate(middleJD).toISOString().slice(0, 19).replace('T', '_'),
            raHours: ra,
            decDeg: dec,
            // A circle that reaches a pole has every right ascension
            halfRaDeg: Math.abs(dec) + radius >= 90 ? 180 : Math.asin(Math.sin(radius * rad) / Math.cos(dec * rad)) / rad,
            halfDecDeg: radius,
            maxMagnitude: limit,
        };
    },

    /** Whether an asteroid JPL found in the box can be in the circle at some time */
    _couldReach({ raHours, decDeg, arcsecPerHour }, { ra, dec, radiusDeg }, halfHours) {
        return getAngularSeparation(raHours, decDeg, ra, dec)
            <= radiusDeg + APP_CONFIG.ASTEROID_NIGHT_FIELD.MARGIN_DEG + arcsecPerHour * halfHours / ARCSEC_PER_DEGREE;
    },

    /** The orbits as columns, as the search takes them */
    _columns(asteroids, epochJD) {
        const column = field => asteroids.map(asteroid => asteroid[field]);
        const columns = { count: asteroids.length, epochJD, name: index => asteroids[index].name };
        for (const field of ['epoch', 'e', 'a', 'i', 'node', 'argperi', 'meanAnomaly', 'H', 'G', 'brieflySeen']) {
            columns[field] = column(field);
        }
        return columns;
    },

    /**
     * An answer, with a call each second it's waited for; null once it's no
     * longer wanted, without waiting for it
     */
    _whileWaiting(answer, onSecond, stopped) {
        return new Promise((resolve, reject) => {
            const startMs = Date.now();
            onSecond(0);
            const timer = setInterval(() => {
                if (!stopped()) {
                    onSecond(Math.round((Date.now() - startMs) / 1000));
                    return;
                }
                clearInterval(timer);
                resolve(null);
            }, 1000);
            answer.then(resolve, reject).finally(() => clearInterval(timer));
        });
    },
};
