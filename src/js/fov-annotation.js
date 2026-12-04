/**
 * fov-annotation.js
 * Viewfinder annotation: the catalog objects in the frame (Issue #465).
 *
 * Annotation is built from layers. A layer has one job: given a frame,
 * return the objects in it as { ra, dec, label, sizeArcmin, kind, mag,
 * names } (RA in hours, Dec in degrees, size and mag null when unknown,
 * names the designations it goes by). This step has one layer, the target
 * database; planets, external catalogues and the user's own lists are
 * later layers, each with its own checkbox (a layer that moves with time
 * adds the time to the frame). annotate() merges what the layers return,
 * places it in the frame and orders it; choose() picks which objects are
 * circled and named.
 *
 * A frame is { raDeg, decDeg, tanWidthArcmin, tanHeightArcmin, angleDeg }:
 * its center, its extent on the tangent plane the sky image is projected
 * on, and the camera angle, as FOVCalculations takes them.
 */

const FOVAnnotation = {

    /** The layers drawn, in order */
    layers() {
        return [this.targetDatabaseLayer];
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

    targetDatabaseLayer: {
        /**
         * The database's targets whose position is in the frame. A target
         * listed in several catalogues (C 55 = NGC 7009) is one object:
         * entries that name each other in Other, within
         * FOV_ANNOTATION_DUPLICATE_ARCMIN, are merged, and the label joins
         * their designations, the shortest first
         */
        objectsIn(frame) {
            const inFrame = DataManager.getTargets().filter(t =>
                hasFixedPosition(t) && FOVAnnotation.placeInFrame(frame, t.ra, t.dec) !== null);
            return this.mergeDuplicates(inFrame).map(group => {
                const sizes = group.map(t => parseFloat(t.size_max)).filter(size => size > 0);
                const mags = group.map(t => parseFloat(t.mag)).filter(Number.isFinite);
                const names = group.map(t => t.object).sort((a, b) => a.length - b.length);
                return {
                    ra: group[0].ra,
                    dec: group[0].dec,
                    label: names.join(' / '),
                    sizeArcmin: sizes.length ? Math.max(...sizes) : null,
                    kind: group[0].type,
                    mag: mags.length ? Math.min(...mags) : null,
                    names
                };
            });
        },

        /**
         * Group entries that are one object
         * @param {Object[]} targets - catalogue records
         * @returns {Object[][]} groups, in the order their first entry came
         */
        mergeDuplicates(targets) {
            const byName = new Map(targets.map(t => [t.object, t]));
            const root = new Map(targets.map(t => [t.object, t.object]));
            const find = name => {
                while (root.get(name) !== name) name = root.get(name);
                return name;
            };
            for (const target of targets) {
                for (const alias of (target.other ?? '').split(',')) {
                    const twin = byName.get(alias.trim());
                    if (!twin || twin === target) continue;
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

    /**
     * The objects every layer finds in the frame, placed in it, the most
     * important first: the current target, then by size (largest first),
     * then by brightness. Which of them are circled and named is the
     * user's choice, made with choose()
     * @param {Object} frame
     * @param {string|null} currentName - the current target's designation
     * @returns {Object[]} each layer object with frameX, frameY and current
     */
    annotate(frame, currentName) {
        const objects = this.layers()
            .flatMap(layer => layer.objectsIn(frame))
            .map(obj => ({
                ...obj,
                ...this.placeInFrame(frame, obj.ra, obj.dec),
                current: obj.names.includes(currentName)
            }));
        const unknownLast = (a, b) => (a === null) - (b === null);
        return objects.sort((a, b) => (b.current - a.current)
            || unknownLast(a.sizeArcmin, b.sizeArcmin) || (b.sizeArcmin - a.sizeArcmin)
            || unknownLast(a.mag, b.mag) || (a.mag - b.mag)
            || a.label.localeCompare(b.label));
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
     * The objects to draw: the first circleStep's worth circled, the first
     * nameStep's worth of those `labeled`, for the canvas to name where a
     * name fits
     * @param {Object[]} objects - from annotate()
     */
    choose(objects, circleStep, nameStep) {
        const circles = this.countAt(circleStep, objects.length);
        const names = Math.min(this.countAt(nameStep, objects.length), circles);
        return objects.slice(0, circles).map((obj, i) => ({ ...obj, labeled: i < names }));
    }
};
