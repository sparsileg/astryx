/**
 * close-pass-calculations.js
 * Close passes between planets, minor planets and the database's targets
 * (Issue #473): each moving object against every other, then against
 * every fixed target, night by night over the look-ahead.
 *
 * - A night is searched over its darkness (the darkest window, as Daily
 *   Visibility and the Viewfinder have it) with Visible only, or noon to
 *   noon without it.
 * - Each moving object's path through a night is checked whole, not only
 *   at its ends: its positions at the night's ends, and between them every
 *   APP_CONFIG.CLOSE_PASS_MAX_SEGMENT_DEG of its motion, joined by straight
 *   lines, so a fast mover can't skip past a target. Positions are
 *   topocentric at the location, as the Viewfinder places them.
 * - With Visible only, a pass counts at a time both objects are above Min
 *   Altitude and the horizon profile; where they aren't at the closest
 *   moment, the night is sampled every CLOSE_PASS_VISIBILITY_STEP_MIN for
 *   the closest moment they are.
 * - One row per pass: the nights a pair stays inside the separation, a
 *   missed night or two between them included (CLOSE_PASS_GAP_NIGHTS),
 *   with the closest night.
 */

const ClosePassCalculations = {

    /**
     * A night's window searched, from its date
     * @param {Object} location
     * @param {string} date - YYYY-MM-DD
     * @param {boolean} visibleOnly - its darkness; else noon to noon
     * @returns {Object|null} { date, startJD, endJD }; null with Visible
     *   only on a night with no darkness
     */
    window(location, date, visibleOnly) {
        if (visibleOnly) {
            const { duskJD, dawnJD } = DailyVisibilityCalculations.calculateTwilightTimes(date, location);
            return duskJD && dawnJD ? { date, startJD: duskJD, endJD: dawnJD } : null;
        }
        const [year, month, day] = date.split('-').map(Number);
        const isDST = SettingsManager.isDSTOnDate(new Date(year, month - 1, day, 12), location);
        return { date, ...getNoonToNoonWindow(date, location.timezone, isDST) };
    },

    /** The date some nights after another, YYYY-MM-DD */
    addNights(date, nights) {
        const [year, month, day] = date.split('-').map(Number);
        return new Date(Date.UTC(year, month - 1, day + nights)).toISOString().slice(0, 10);
    },

    /**
     * Find the close passes.
     * @param {Object} options
     * @param {Object[]} options.movers - [{ target, track }]: each planet and
     *   minor planet with a position, track as MinorPlanetOrbits.positionOf's ra
     * @param {Object[]} options.fixed - the fixed targets
     * @param {Object} options.location
     * @param {string} options.date - the first night, YYYY-MM-DD
     * @param {number} options.nights - how many nights
     * @param {number} options.separationDeg - closer than this is a pass
     * @param {boolean} options.visibleOnly
     * @param {number} options.minAltitude
     * @param {Function} [options.onProgress] - fraction done, 0 to 1
     * @param {Object} [options.signal] - stops the search once aborted
     * @returns {Promise<Object[]|null>} the passes by date (pass()), null if aborted
     */
    async find({ movers, fixed, location, date, nights, separationDeg, visibleOnly, minAltitude, onProgress, signal }) {
        const sky = this._fixedIndex(fixed);
        const horizon = location.horizon?.length ? location.horizon : null;
        const visibleAt = (jd, raHours, decDeg) =>
            isVisibleAt(jd, raHours, decDeg, location.latitude, location.longitude, minAltitude, horizon);
        const hits = new Map();     // pair key → [{ index, jd, sep }]
        const record = (key, index, hit) => {
            if (!hits.has(key)) hits.set(key, []);
            hits.get(key).push({ index, ...hit });
        };
        const windows = [];
        let lastYield = Date.now();

        for (let n = 0; n < nights; n++) {
            if (signal?.aborted) return null;
            const window = this.window(location, this.addNights(date, n), visibleOnly);
            if (window) {
                const w = windows.push(window) - 1;
                const paths = this._paths(movers, window);
                const samples = visibleOnly ? this._nightSamples(movers, window, visibleAt) : null;
                const confirm = (a, b, close) => samples
                    ? this._confirmVisible(movers[a].track, b, close.jd, samples, separationDeg, visibleAt)
                    : this._confirm(movers[a].track, this._place(b, movers), close.jd, separationDeg);

                // Each moving object against every other, then the fixed targets
                for (let a = 0; a < movers.length; a++) {
                    for (let b = a + 1; b < movers.length; b++) {
                        const close = this._closestPair(paths[a], paths[b], separationDeg);
                        const hit = close && confirm(a, { mover: b, index: a }, close);
                        if (hit) record(`${a}|m${b}`, w, hit);
                    }
                    for (const [t, close] of this._closestFixed(paths[a], sky, separationDeg)) {
                        const hit = confirm(a, { target: sky.targets[t], index: a }, close);
                        if (hit) record(`${a}|f${t}`, w, hit);
                    }
                }
            }
            onProgress?.((n + 1) / nights);
            if (Date.now() - lastYield > APP_CONFIG.CLOSE_PASS_YIELD_MS) {
                await new Promise(resolve => setTimeout(resolve, 0));
                lastYield = Date.now();
            }
        }

        const passes = [];
        for (const [key, list] of hits) {
            const [a, other] = key.split('|');
            const objectB = other[0] === 'm' ? movers[+other.slice(1)] : { target: sky.targets[+other.slice(1)] };
            for (const run of this._runs(list)) {
                passes.push(this.pass(movers[+a], objectB, run, windows, location));
            }
        }
        return passes.sort((p, q) => p.jd - q.jd || p.separationDeg - q.separationDeg);
    },

    /**
     * One pass's row
     * @returns {Object} { a, b (targets), date, jd, separationDeg, firstDate,
     *   lastDate, nights, altitude (the two are within a few degrees),
     *   moonIllumination, notes (a minor planet's position warnings) }
     */
    pass(moverA, objectB, run, windows, location) {
        const best = run.reduce((p, q) => q.sep < p.sep ? q : p);
        const notes = [moverA, objectB].flatMap(({ target, track }) => track ? [
            MinorPlanetOrbits.epochNote(target, best.jd),
            MinorPlanetOrbits.closeApproachNote(track, best.jd)
        ] : []).filter(Boolean);
        return {
            a: moverA.target,
            b: objectB.target,
            date: windows[best.index].date,
            jd: best.jd,
            separationDeg: best.sep,
            firstDate: windows[run[0].index].date,
            lastDate: windows[run.at(-1).index].date,
            nights: run.length,
            altitude: getAltitude(best.jd, moverA.track, null, location.latitude, location.longitude),
            moonIllumination: getMoonPhase(best.jd).illumination,
            notes
        };
    },

    /** The hits of one pair split into passes: runs of nights, gaps up to CLOSE_PASS_GAP_NIGHTS */
    _runs(list) {
        const runs = [[list[0]]];
        for (const hit of list.slice(1)) {
            if (hit.index - runs.at(-1).at(-1).index > APP_CONFIG.CLOSE_PASS_GAP_NIGHTS + 1) runs.push([]);
            runs.at(-1).push(hit);
        }
        return runs;
    },

    /**
     * The fixed targets sorted by Dec, with unit vectors, for the search's
     * Dec-band lookups
     */
    _fixedIndex(fixed) {
        const targets = [...fixed].sort((p, q) => p.dec - q.dec);
        const vectors = targets.map(t => this._vector(t.ra, t.dec));
        return {
            targets,
            dec: Float64Array.from(targets, t => t.dec),
            x: Float64Array.from(vectors, v => v[0]),
            y: Float64Array.from(vectors, v => v[1]),
            z: Float64Array.from(vectors, v => v[2])
        };
    },

    /**
     * Each mover's path through a window: positions at the same times for
     * every mover, the window's ends and as many evenly between as the
     * fastest needs for no line longer than CLOSE_PASS_MAX_SEGMENT_DEG
     * @returns {Object[]} per mover, { jds, points: unit vectors, decs }
     */
    _paths(movers, window) {
        const ends = movers.map(({ track }) => [track(window.startJD), track(window.endJD)]);
        const longest = Math.max(0, ...ends.map(([p, q]) => getAngularSeparation(p.ra, p.dec, q.ra, q.dec)));
        const steps = Math.max(1, Math.ceil(longest / APP_CONFIG.CLOSE_PASS_MAX_SEGMENT_DEG));
        const jds = Array.from({ length: steps + 1 }, (_, k) => window.startJD + (window.endJD - window.startJD) * k / steps);
        return movers.map(({ track }, m) => {
            const positions = jds.map((jd, k) => k === 0 ? ends[m][0] : k === steps ? ends[m][1] : track(jd));
            return { jds, points: positions.map(p => this._vector(p.ra, p.dec)), decs: positions.map(p => p.dec) };
        });
    },

    /**
     * The closest moment of two movers' paths, if inside the separation
     * @returns {Object|null} { jd, sep }
     */
    _closestPair(pathA, pathB, separationDeg) {
        let best = null;
        for (let k = 0; k + 1 < pathA.points.length; k++) {
            const [a0, a1, b0, b1] = [pathA.points[k], pathA.points[k + 1], pathB.points[k], pathB.points[k + 1]];
            const r0 = this._sub(a0, b0);
            const dr = this._sub(this._sub(a1, a0), this._sub(b1, b0));
            const t = this._clampedFraction(-this._dot(r0, dr), this._dot(dr, dr));
            const sep = this._angle(this._lerp(a0, a1, t), this._lerp(b0, b1, t));
            if (sep < separationDeg && (!best || sep < best.sep)) {
                best = { jd: pathA.jds[k] + t * (pathA.jds[k + 1] - pathA.jds[k]), sep };
            }
        }
        return best;
    },

    /**
     * The fixed targets a mover's path comes inside the separation of,
     * with its closest moment to each
     * @returns {Map} target index → { jd, sep }
     */
    _closestFixed(path, sky, separationDeg) {
        const found = new Map();
        const { dec, x, y, z } = sky;
        const limit = 2 * Math.sin(degreesToRadians(separationDeg) / 2);    // as a chord
        const limit2 = limit * limit;
        for (let k = 0; k + 1 < path.points.length; k++) {
            const [p0, p1] = [path.points[k], path.points[k + 1]];
            // The line's own length covers a bulge in Dec between its ends
            const margin = separationDeg + this._angle(p0, p1);
            const low = Math.min(path.decs[k], path.decs[k + 1]) - margin;
            const high = Math.max(path.decs[k], path.decs[k + 1]) + margin;
            const [dx, dy, dz] = this._sub(p1, p0);
            const dd = dx * dx + dy * dy + dz * dz;
            // A target farther than this from the line's middle can't be close to it
            const [mx, my, mz] = this._lerp(p0, p1, 0.5);
            const minDot = Math.cos(degreesToRadians(Math.min(180, margin))) * Math.hypot(mx, my, mz);
            for (let t = this._firstAtOrAbove(dec, low); t < dec.length && dec[t] <= high; t++) {
                if (x[t] * mx + y[t] * my + z[t] * mz < minDot) continue;
                const f = this._clampedFraction((x[t] - p0[0]) * dx + (y[t] - p0[1]) * dy + (z[t] - p0[2]) * dz, dd);
                const qx = p0[0] + f * dx;
                const qy = p0[1] + f * dy;
                const qz = p0[2] + f * dz;
                const scale = 1 / Math.hypot(qx, qy, qz);
                const cx = qx * scale - x[t];
                const cy = qy * scale - y[t];
                const cz = qz * scale - z[t];
                if (cx * cx + cy * cy + cz * cz >= limit2) continue;
                const sep = this._angle([qx, qy, qz], [x[t], y[t], z[t]]);
                if (!(found.get(t)?.sep <= sep)) {
                    found.set(t, { jd: path.jds[k] + f * (path.jds[k + 1] - path.jds[k]), sep });
                }
            }
        }
        return found;
    },

    /** The other object of a pair: a mover's track, or a fixed target */
    _place(other, movers) {
        return other.target ?? movers[other.mover].track;
    },

    /**
     * A night's moments every CLOSE_PASS_VISIBILITY_STEP_MIN, and each
     * mover's position and visibility at them, worked out when first asked
     * for, for a mover with a candidate that night: one never visible then
     * has no passes in it
     */
    _nightSamples(movers, window, visibleAt) {
        const step = APP_CONFIG.CLOSE_PASS_VISIBILITY_STEP_MIN / 1440;
        const jds = [];
        for (let jd = window.startJD; jd <= window.endJD; jd += step) jds.push(jd);
        const byMover = new Map();
        const of = m => {
            if (!byMover.has(m)) {
                const positions = jds.map(jd => movers[m].track(jd));
                byMover.set(m, { positions, visible: positions.map((p, k) => visibleAt(jds[k], p.ra, p.dec)) });
            }
            return byMover.get(m);
        };
        return { jds, of, movers, moverVisible: m => of(m).visible.includes(true) };
    },

    /**
     * A pass's moment and separation from the objects' own positions, at
     * the closest moment found
     * @param {Function} trackA - the mover's track
     * @param {Function|Object} placeB - the other's track, or a fixed target
     * @returns {Object|null} { jd, sep }, null if not inside the separation
     */
    _confirm(trackA, placeB, jd, separationDeg) {
        const a = trackA(jd);
        const b = typeof placeB === 'function' ? placeB(jd) : placeB;
        const sep = getAngularSeparation(a.ra, a.dec, b.ra, b.dec);
        return sep < separationDeg ? { jd, sep } : null;
    },

    /**
     * With Visible only: the closest moment found if both objects are
     * visible then, else the closest of the night's samples at which both are
     * @param {Object} other - { mover } or { target }
     * @returns {Object|null} { jd, sep }
     */
    _confirmVisible(trackA, other, jd, samples, separationDeg, visibleAt) {
        if (!samples.moverVisible(other.index)) return null;
        const placeB = this._place(other, samples.movers);
        const a = trackA(jd);
        const b = typeof placeB === 'function' ? placeB(jd) : placeB;
        if (visibleAt(jd, a.ra, a.dec) && visibleAt(jd, b.ra, b.dec)) {
            const sep = getAngularSeparation(a.ra, a.dec, b.ra, b.dec);
            return sep < separationDeg ? { jd, sep } : null;
        }
        // The samples both are visible at, closest first: the other's
        // visibility checked only until one passes, as it's usually the
        // mover's, a degree or two away
        const mover = samples.of(other.index);
        const partner = other.mover !== undefined ? samples.of(other.mover) : null;
        const candidates = [];
        samples.jds.forEach((at, k) => {
            if (!mover.visible[k] || (partner && !partner.visible[k])) return;
            const p = mover.positions[k];
            const q = partner ? partner.positions[k] : placeB;
            const sep = getAngularSeparation(p.ra, p.dec, q.ra, q.dec);
            if (sep < separationDeg) candidates.push({ jd: at, sep });
        });
        candidates.sort((p, q) => p.sep - q.sep);
        return candidates.find(({ jd: at }) => partner || visibleAt(at, placeB.ra, placeB.dec)) ?? null;
    },

    /** The first index in a sorted array whose value is at least x */
    _firstAtOrAbove(sorted, x) {
        let low = 0;
        let high = sorted.length;
        while (low < high) {
            const mid = (low + high) >> 1;
            if (sorted[mid] < x) low = mid + 1;
            else high = mid;
        }
        return low;
    },

    _vector(raHours, decDeg) {
        const ra = hoursToRadians(raHours);
        const dec = degreesToRadians(decDeg);
        return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    },

    _sub(p, q) {
        return [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    },

    _dot(p, q) {
        return p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    },

    _lerp(p, q, t) {
        return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])];
    },

    /** num / den in [0, 1]; 0 when den is 0 (no motion) */
    _clampedFraction(num, den) {
        return den > 0 ? Math.min(1, Math.max(0, num / den)) : 0;
    },

    /** The angle between two vectors, any length, in degrees */
    _angle(p, q) {
        const cross = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
        return radiansToDegrees(Math.atan2(Math.hypot(...cross), this._dot(p, q)));
    }
};
