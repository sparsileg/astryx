/**
 * minor-planet-orbits.js
 * Minor planet orbits from the Minor Planet Center, fetched when a minor
 * planet is looked at and saved for a week (Issue #462). An orbit that can't
 * be refreshed is used as saved, with a note; with none saved, there's no
 * position. Saved in localStorage, which both the web app and the desktop
 * app's webview keep.
 *
 * The MPC's get-orb API takes a GET with a JSON body, which a webview's
 * fetch can't send, so the desktop app asks through its fetch_mpc_orbit
 * command and the web app can't ask at all yet.
 *
 * The views place a target with positionOf, at once from the saved orbit,
 * and call refresh to fetch a missing or week-old one, calculating again
 * when it brings a new orbit (Issue #462 step 2).
 *
 * An asteroid from the asteroid check, made the current target, isn't in the
 * target database: its record carries its orbit from JPL as `elements`
 * (Issue #532), and nothing is fetched for it.
 */

const MinorPlanetOrbits = {

    // Fetches under way by designation, and the last fetch's note and
    // failure time, for the views (Issue #462)
    _fetching: new Map(),
    _notes: new Map(),
    _failedAt: new Map(),

    /** Whether a target is a minor planet, whose position needs an orbit */
    needsOrbit(target) {
        return !hasFixedPosition(target) && !isMajorPlanet(target);
    },

    /** Whether a target is an asteroid from the check, not the target database (Issue #532) */
    isFromCheck(target) {
        return Boolean(target?.elements);
    },

    /**
     * The number at the start of an asteroid's name in JPL's list, "4" of
     * "4 Vesta"; null for a provisional designation, "2019 AB12"
     */
    asteroidNumber(name) {
        if (/^\d{4} ([A-Z]{2}\d*|P-L|T-[123])$/.test(name)) return null;
        return name.match(/^\d+(?= |$)/)?.[0] ?? null;
    },

    /**
     * The target for an asteroid the check found: the target database's
     * record when it's there, else one that carries its orbit (Issue #532)
     * @param {Object} asteroid - { name, elements }
     */
    targetForAsteroid({ name, elements }) {
        const number = this.asteroidNumber(name);
        const known = number && DataManager.getTargets().find(t => this.needsOrbit(t) && this.designation(t) === number);
        return known || this.recordFromCheck(name, elements);
    },

    /** The record of an asteroid from the check, with no fixed position */
    recordFromCheck(name, elements) {
        return { object: name, common: '', type: APP_CONFIG.MINOR_PLANET_TYPE, ra: null, dec: null, elements };
    },

    /** A minor planet's orbit: the one it carries, or the one saved; null with neither */
    _orbitOf(target) {
        return target.elements ?? this._load(this.designation(target))?.orbit ?? null;
    },

    /**
     * A target's position for the astro-*.js functions (getTargetPosition),
     * topocentric from a location. A minor planet uses its saved orbit,
     * however old (refresh fetches a newer one).
     * @param {Object} target - a catalogue record
     * @param {Object|null} location - { latitude, longitude, elevation }
     * @returns {Object|null} { ra, dec }; null for a minor planet with no orbit
     */
    positionOf(target, location) {
        const orbit = this.needsOrbit(target) ? this._orbitOf(target) : null;
        return getTargetPosition(target, location ?? null, orbit);
    },

    /**
     * Fetch the orbit of each minor planet among targets that has none saved,
     * or one a week old, unless its last fetch failed less than
     * APP_CONFIG.MINOR_PLANET_ORBIT_RETRY_MS ago.
     * @param {Object[]} targets - catalogue records, any type
     * @returns {Promise<boolean>} whether a fetch was made, so a view
     *   calculates again with its orbit, or says why there's none
     */
    async refresh(targets) {
        const now = Date.now();
        const fetches = [];
        for (const target of targets) {
            if (!this.needsOrbit(target) || this.isFromCheck(target)) continue;
            const designation = this.designation(target);
            const saved = this._load(designation);
            if (saved && now - saved.fetchedAt < APP_CONFIG.MINOR_PLANET_ORBIT_CACHE_MS) continue;
            if (now - (this._failedAt.get(designation) ?? -Infinity) < APP_CONFIG.MINOR_PLANET_ORBIT_RETRY_MS) continue;
            if (!this._fetching.has(designation)) {
                this._fetching.set(designation, this.get(target).then(({ note }) => {
                    this._fetching.delete(designation);
                    this._notes.set(designation, note);
                    if (note) this._failedAt.set(designation, Date.now());
                }));
            }
            fetches.push(this._fetching.get(designation));
        }
        await Promise.all(fetches);
        return fetches.length > 0;
    },

    /**
     * The warning a view shows for a minor planet inside
     * APP_CONFIG.MINOR_PLANET_CLOSE_APPROACH_AU at a time, or null
     * @param {number|Function} ra - positionOf's ra: a moving target's track
     */
    closeApproachNote(ra, jd) {
        if (typeof ra !== 'function') return null;
        const { approximate, distance } = ra(jd);
        return approximate
            ? `${distance.toFixed(3)} AU from the Earth: its position is approximate this close; check it against JPL Horizons.`
            : null;
    },

    /**
     * How many months a time is from a minor planet's orbit's epoch, when
     * that's more than APP_CONFIG.MINOR_PLANET_EPOCH_WARN_MONTHS and its
     * position is approximate, or null (Issue #552)
     */
    monthsPastEpoch(target, jd) {
        const orbit = this.needsOrbit(target) ? this._orbitOf(target) : null;
        if (!orbit) return null;
        const months = Math.abs(jd - orbit.epochJD) / APP_CONFIG.DAYS_PER_MONTH;
        return months > APP_CONFIG.MINOR_PLANET_EPOCH_WARN_MONTHS ? Math.round(months) : null;
    },

    /**
     * The warning a view shows for a minor planet placed more than
     * APP_CONFIG.MINOR_PLANET_EPOCH_WARN_MONTHS from its saved orbit's
     * epoch, or null (Issue #469). After the epoch, it names the date of the
     * MPC's next one, until that date (Issue #473); JPL's orbits are updated
     * by hand (Issue #532)
     */
    epochNote(target, jd) {
        const months = this.monthsPastEpoch(target, jd);
        if (months === null) return null;
        const orbit = this._orbitOf(target);
        const note = `Position approximate: ${months} months from the orbit's epoch`;
        // After the epoch, name the MPC's next one while it's still to come (Issue #473)
        const next = jdToDate(orbit.epochJD + APP_CONFIG.MPC_EPOCH_INTERVAL_DAYS);
        if (this.isFromCheck(target) || jd < orbit.epochJD || next.getTime() <= Date.now()) return `${note}.`;
        return `${note}; epoch scheduled to be updated ${TimeUtils.formatDisplayDate(next.toISOString().slice(0, 10))}.`;
    },

    /** What a view shows for a minor planet positionOf can't place */
    noPositionText(target) {
        const designation = this.designation(target);
        if (this._fetching.has(designation)) return 'Fetching the orbit…';
        const note = this._notes.get(designation);
        return note ? `No orbit: ${note}` : 'No orbit yet';
    },

    /** The MPC designation for a catalogue minor planet: "MP 4" is 4 */
    designation(target) {
        return target.object.match(/\d+$/)?.[0] ?? target.common;
    },

    /**
     * The orbit for a target, fresh or saved.
     * @returns {Promise<Object>} { orbit, fetchedAt (ms), note }: orbit is
     *   null when there's none; note says why, or that a saved one is used
     */
    async get(target) {
        const designation = this.designation(target);
        const saved = this._load(designation);
        if (saved && Date.now() - saved.fetchedAt < APP_CONFIG.MINOR_PLANET_ORBIT_CACHE_MS) {
            return { ...saved, note: null };
        }
        let problem;
        try {
            const orbit = this.parse(await this._request(designation));
            if (orbit) {
                const fresh = { orbit, fetchedAt: Date.now() };
                this._save(designation, fresh);
                return { ...fresh, note: null };
            }
            problem = `The Minor Planet Center has no orbit for ${designation}`;
        } catch (e) {
            console.warn(`MinorPlanetOrbits: fetching ${designation} failed:`, e);
            problem = `The Minor Planet Center couldn't be reached (${e.message ?? e})`;
        }
        if (saved) {
            return { ...saved, note: `${problem}: using the orbit saved ${this.formatUTC(saved.fetchedAt)}` };
        }
        return { orbit: null, fetchedAt: null, note: `${problem}, and none is saved` };
    },

    /**
     * The elements in a get-orb response (an array whose first item holds
     * mpc_orb), or null when it has none Astryx can use
     * @returns {Object|null} { name, orbitType, a, e, i, node, argperi,
     *   meanAnomaly (AU, degrees), epochJD (TT) }
     */
    parse(response) {
        const orb = response?.[0]?.mpc_orb?.[0];
        const kep = orb?.KEP;
        if (!kep || orb.epoch_data?.timeform !== 'MJD' || orb.epoch_data.timesystem !== 'TDT'
            || orb.system_data?.refsys !== 'Ecliptic') return null;
        const value = name => kep.coefficient_values[kep.coefficient_names.indexOf(name)];
        const elements = {
            a: value('a'), e: value('e'), i: value('i'), node: value('node'),
            argperi: value('argperi'), meanAnomaly: value('mean_anomaly'),
            epochJD: orb.epoch_data.epoch + MJD_OFFSET,
        };
        if (!Object.values(elements).every(Number.isFinite) || elements.a <= 0
            || elements.e < 0 || elements.e >= 1) return null;
        return {
            name: orb.designation_data?.name ?? '',
            orbitType: orb.categorization?.orbit_type_str ?? '',
            ...elements,
        };
    },

    /** "2026-12-03 17:12 UTC" */
    formatUTC(ms) {
        return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    },

    async _request(designation) {
        if (!window.__TAURI__) {
            throw new Error('the web app can\'t ask it for orbits yet; the desktop app can');
        }
        return JSON.parse(await window.__TAURI__.core.invoke('fetch_mpc_orbit', { designation }));
    },

    _load(designation) {
        try {
            return JSON.parse(localStorage.getItem(APP_CONFIG.MINOR_PLANET_ORBIT_KEY_PREFIX + designation));
        } catch (e) {
            return null;
        }
    },

    _save(designation, record) {
        try {
            localStorage.setItem(APP_CONFIG.MINOR_PLANET_ORBIT_KEY_PREFIX + designation, JSON.stringify(record));
        } catch (e) {
            console.warn('MinorPlanetOrbits: failed to save an orbit:', e);
        }
    },
};
