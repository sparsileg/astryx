/**
 * fov-annotation.js
 * Viewfinder annotation: the catalog objects in the frame (Issue #465).
 *
 * Annotation is built from layers. A layer has one job: given a frame,
 * return the objects in it as { ra, dec, label, sizeArcmin, minArcmin,
 * posAngle, kind, mag, names } (RA in hours, Dec in degrees, sizes, angle
 * and mag null when unknown, names the designations it goes by). An object
 * with a position angle is drawn as an ellipse along it, any other as a
 * circle (Issue #467). There are two layers: the target
 * database's fixed targets, and its planets and minor planets, placed
 * where they are at the frame's time, each with its track through the
 * night (`track`, [{ ra, dec, label }]). External catalogues and the
 * user's own lists may follow, each with its own checkbox. annotate()
 * merges what the layers return, places it in the frame and orders it;
 * choose() picks which objects are marked and named.
 *
 * A frame is { raDeg, decDeg, tanWidthArcmin, tanHeightArcmin, angleDeg }:
 * its center, its extent on the tangent plane the sky image is projected
 * on, and the camera angle, as FOVCalculations takes them; and `time`,
 * { jd, location, marks: [{ jd, label }] }, when moving objects are placed
 * and the times their tracks run through.
 */

const FOVAnnotation = {

    /** The layers drawn, in order */
    layers() {
        return [this.targetDatabaseLayer, this.movingLayer];
    },

    /**
     * Where an object falls in the frame, from the projection the sky image
     * uses; null when it is outside
     * @returns {{frameX: number, frameY: number}|null} arcminutes from the
     *     frame's center, x right and y down, the camera's turn applied
     */
    placeInFrame(frame, ra, dec) {
        const offset = FOVCalculations.getTargetFrameOffset(frame, { ra, dec }, frame.angleDeg);
        return FOVCalculations.isInFrame(offset, frame) ? { frameX: offset.frameX, frameY: offset.frameY } : null;
    },

    /** Where a point falls on the frame's plane, inside the frame or not */
    offsetInFrame(frame, ra, dec) {
        const { frameX, frameY } = FOVCalculations.getTargetFrameOffset(frame, { ra, dec }, frame.angleDeg);
        return { frameX, frameY };
    },

    targetDatabaseLayer: {
        /**
         * The database's targets whose position is in the frame. A target
         * listed in several catalogues (C 55 = NGC 7009) is one object:
         * entries that name each other in Other, within
         * FOV_ANNOTATION_DUPLICATE_ARCMIN, are merged, and the label joins
         * their designations, the shortest first. The largest entry gives
         * the shape
         */
        objectsIn(frame) {
            const inFrame = DataManager.getTargets().filter(t =>
                hasFixedPosition(t) && FOVAnnotation.placeInFrame(frame, t.ra, t.dec) !== null);
            return this.mergeDuplicates(inFrame).map(group => {
                const sized = group.filter(t => parseFloat(t.size_max) > 0);
                const largest = sized.length
                    ? sized.reduce((a, b) => parseFloat(b.size_max) > parseFloat(a.size_max) ? b : a)
                    : null;
                const minArcmin = parseFloat(largest?.size_min);
                const mags = group.map(t => parseFloat(t.mag)).filter(Number.isFinite);
                const names = group.map(t => t.object).sort((a, b) => a.length - b.length);
                return {
                    ra: group[0].ra,
                    dec: group[0].dec,
                    label: names.join(' / '),
                    sizeArcmin: largest ? parseFloat(largest.size_max) : null,
                    minArcmin: minArcmin > 0 ? minArcmin : null,
                    posAngle: largest?.pos_angle ?? null,
                    kind: group[0].type,
                    mag: mags.length ? Math.min(...mags) : null,
                    names
                };
            });
        },

        /**
         * Group entries that are one object: twins in the target database
         * (Issue #477) that are drawn at the same place
         * @param {Object[]} targets - catalogue records
         * @returns {Object[][]} groups, in the order their first entry came
         */
        mergeDuplicates(targets) {
            const root = new Map(targets.map(t => [t.object, t.object]));
            const find = name => {
                while (root.get(name) !== name) name = root.get(name);
                return name;
            };
            const twins = new Map();
            for (const target of targets) {
                const key = DataManager.twinKey(target);
                twins.set(key, [...(twins.get(key) ?? []), target]);
            }
            for (const target of targets) {
                for (const twin of twins.get(DataManager.twinKey(target))) {
                    if (twin === target) continue;
                    const apartArcmin = getAngularSeparation(target.ra, target.dec, twin.ra, twin.dec) * 60;
                    if (apartArcmin <= APP_CONFIG.FOV_ANNOTATION_DUPLICATE_ARCMIN) {
                        root.set(find(twin.object), find(target.object));
                    }
                }
            }
            const groups = new Map();
            for (const target of targets) {
                const key = find(target.object);
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(target);
            }
            return [...groups.values()];
        }
    },

    movingLayer: {
        // The planets and minor planets placed at the last frame's time:
        // the same for every frame of a view, so worked out once
        _time: null,
        _placed: [],

        /**
         * The planets, and the minor planets whose orbit is saved, whose
         * position at the frame's time is in the frame, each named by its
         * designation and common name (Issue #465); a current target that
         * is an asteroid from the check too (Issue #532). One far from its
         * orbit's epoch has `monthsPastEpoch` (Issue #552)
         */
        objectsIn(frame) {
            if (!frame.time) return [];
            if (frame.time !== this._time) {
                this._time = frame.time;
                this._placed = this.place(frame.time);
            }
            return this._placed.filter(obj => FOVAnnotation.placeInFrame(frame, obj.ra, obj.dec) !== null);
        },

        place({ jd, location, marks }) {
            const current = VisibilityTargets.currentTarget;
            const targets = DataManager.getTargets().filter(t => !hasFixedPosition(t));
            if (MinorPlanetOrbits.isFromCheck(current)) targets.push(current);
            return targets.flatMap(t => {
                const position = MinorPlanetOrbits.positionOf(t, location);
                if (!position) return [];
                const { ra, dec } = position.ra(jd);
                const mag = parseFloat(t.mag);
                return [{
                    ra,
                    dec,
                    label: t.common ? `${t.common} (${t.object})` : t.object,
                    sizeArcmin: null,
                    minArcmin: null,
                    posAngle: null,
                    kind: t.type,
                    mag: Number.isFinite(mag) ? mag : null,
                    names: [t.object],
                    asteroidNumber: MinorPlanetOrbits.needsOrbit(t) ? MinorPlanetOrbits.designation(t) : null,
                    monthsPastEpoch: MinorPlanetOrbits.monthsPastEpoch(t, jd),
                    track: marks.map(mark => ({ label: mark.label, ...position.ra(mark.jd) }))
                }];
            });
        }
    },

    /**
     * The objects every layer finds in the frame, placed in it, the most
     * important first: the current target, then the planets and minor
     * planets, then by size (largest first), then by brightness. Which of
     * them are marked and named is the user's choice, made with choose()
     * @param {Object} frame
     * @param {string|null} currentName - the current target's designation
     * @returns {Object[]} each layer object with frameX, frameY and current,
     *     and with a position angle and both sizes, axis: its major axis's
     *     direction in the frame (radians from x toward y, Issue #467); a
     *     track's points with frameX and frameY too, in the frame or not
     */
    annotate(frame, currentName) {
        const objects = this.layers()
            .flatMap(layer => layer.objectsIn(frame))
            .map(obj => ({
                ...obj,
                ...this.placeInFrame(frame, obj.ra, obj.dec),
                ...(obj.track && { track: obj.track.map(point => ({ ...point, ...this.offsetInFrame(frame, point.ra, point.dec) })) }),
                axis: obj.posAngle !== null && obj.sizeArcmin !== null && obj.minArcmin !== null
                    ? FOVCalculations.getAxisAngles(frame, obj, obj.posAngle, frame.angleDeg).frame
                    : null,
                current: obj.names.includes(currentName)
            }));
        const unknownLast = (a, b) => (a === null) - (b === null);
        return objects.sort((a, b) => (b.current - a.current) || (Boolean(b.track) - Boolean(a.track))
            || unknownLast(a.sizeArcmin, b.sizeArcmin) || (b.sizeArcmin - a.sizeArcmin)
            || unknownLast(a.mag, b.mag) || (a.mag - b.mag)
            || a.label.localeCompare(b.label));
    },

    /**
     * An asteroid's track over the frame (Issue #531), its ends marked and
     * always named; null when none of it is in the frame
     * @param {Object} frame
     * @param {{name: string, track: Object[]}} asteroid - track: [{ ra, dec,
     *   label }] in time order
     */
    asteroidIn(frame, { name, track }) {
        const placed = track.map(point => ({ ...point, ...this.offsetInFrame(frame, point.ra, point.dec) }));
        // The name goes by the middle, or the point in the frame nearest it
        const middle = (placed.length - 1) / 2;
        const [anchor] = placed.map((point, i) => ({ point, off: Math.abs(i - middle) }))
            .filter(({ point }) => this.placeInFrame(frame, point.ra, point.dec) !== null)
            .sort((a, b) => a.off - b.off);
        if (!anchor) return null;
        const { frameX, frameY } = anchor.point;
        return { label: name, sizeArcmin: null, minArcmin: null, axis: null, frameX, frameY, track: placed,
            endsMarked: true, labeled: true, current: false };
    },

    /*
     * How many to circle and how many to name is a step, 0 to
     * FOV_ANNOTATION_STEPS: step 0 is one object (the current target),
     * the last is all of them, and those between part the total equally.
     * A step, not a count, is what the user picks and the app remembers,
     * since the total changes with every frame. Nothing here knows the
     * Viewfinder: any annotated image can offer the same choice
     */

    /** The count a step stands for, out of total objects: at least one when there is one */
    countAt(step, total) {
        const one = Math.min(1, total);
        if (step === 0) return one;
        return Math.max(one, Math.round(total * step / APP_CONFIG.FOV_ANNOTATION_STEPS));
    },

    /**
     * The choices to offer for a total, one per distinct count, smallest
     * first; a count two steps share goes to the lower step, but the total
     * is always the last step's ("All")
     * @param {number} total
     * @param {number} [maxStep] - no choice past this step's count (names
     *     go no further than the circles)
     * @returns {{step: number, count: number, all: boolean}[]}
     */
    choices(total, maxStep = APP_CONFIG.FOV_ANNOTATION_STEPS) {
        const all = APP_CONFIG.FOV_ANNOTATION_STEPS;
        const byCount = new Map();
        for (let step = 0; step <= all; step++) {
            const count = this.countAt(step, total);
            if (!byCount.has(count) || step === all) byCount.set(count, step);
        }
        const limit = this.countAt(maxStep, total);
        return [...byCount].filter(([count]) => count <= limit)
            .map(([count, step]) => ({ step, count, all: count === total }));
    },

    /**
     * The object nearest a target among annotate()'s, the target itself
     * left out (Issue #469)
     * @returns {{label: string, arcmin: number}|null} null when there's none
     */
    closestTo(objects, target) {
        let closest = null;
        for (const obj of objects) {
            if (obj.current) continue;
            const arcmin = getAngularSeparation(target.ra, target.dec, obj.ra, obj.dec) * 60;
            if (!closest || arcmin < closest.arcmin) closest = { label: obj.label, arcmin };
        }
        return closest;
    },

    /**
     * annotate()'s objects without the asteroid whose track the view was
     * opened on: that track is the better one, from its own night's orbit.
     * As the current target it stays (Issue #552)
     * @param {string} asteroidName - as JPL lists it, "1 Ceres"
     */
    withoutAsteroid(objects, asteroidName) {
        const number = MinorPlanetOrbits.asteroidNumber(asteroidName);
        return number === null ? objects : objects.filter(obj => obj.current || obj.asteroidNumber !== number);
    },

    /**
     * The warning for the minor planets drawn far from their orbits' epochs,
     * the current target left out, which has its own (Issue #552)
     * @param {Object[]} objects - as drawn
     * @returns {{text: string, full: string}|null} full names each of them
     */
    approximateNote(objects) {
        const far = objects.filter(obj => obj.monthsPastEpoch && !obj.current);
        if (!far.length) return null;
        const lines = far.map(obj => `${obj.label}: position approximate, ${obj.monthsPastEpoch} months from the orbit's epoch`);
        if (far.length === 1) return { text: lines[0], full: lines[0] };
        const others = far.length - 1;
        const months = Math.max(...far.map(obj => obj.monthsPastEpoch));
        return {
            text: `${far[0].label} and ${others} ${others === 1 ? 'other' : 'others'}: positions approximate, up to ${months} months from their orbits' epochs`,
            full: lines.join('\n')
        };
    },

    /** Whether an object is drawn like the current target: it, or a planet or minor planet (Issue #469) */
    isEmphasized(obj) {
        return obj.current || Boolean(obj.track);
    },

    /**
     * The objects to draw: the first circleStep's worth circled, the first
     * nameStep's worth of those `labeled`, for the canvas to name where a
     * name fits. The current target and the planets and minor planets are
     * always circled and named, whatever the steps (Issue #469); annotate()
     * puts them first
     * @param {Object[]} objects - from annotate()
     */
    choose(objects, circleStep, nameStep) {
        const always = objects.filter(obj => this.isEmphasized(obj)).length;
        const circles = Math.max(this.countAt(circleStep, objects.length), always);
        const names = Math.max(Math.min(this.countAt(nameStep, objects.length), circles), always);
        return objects.slice(0, circles).map((obj, i) => ({ ...obj, labeled: i < names }));
    }
};
