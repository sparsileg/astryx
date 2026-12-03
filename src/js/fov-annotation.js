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
 * places it in the frame, and picks which objects get a label.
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
     * important first: the current target, then those above the frame's
     * size or brightness cut-off, each group by size (largest first), then
     * by brightness. At most FOV_ANNOTATION_MAX_MARKERS; `labeled` on the
     * current target and the next FOV_ANNOTATION_MAX_LABELS, which the
     * canvas names where a name fits
     * @param {Object} frame
     * @param {string|null} currentName - the current target's designation
     * @returns {Object[]} each layer object with frameX, frameY, current
     *     and labeled
     */
    annotate(frame, currentName) {
        const longSideArcmin = Math.max(frame.tanWidthArcmin, frame.tanHeightArcmin);
        const minLabelSize = longSideArcmin * APP_CONFIG.FOV_ANNOTATION_LABEL_SIZE_FRACTION;
        const maxLabelMag = APP_CONFIG.FOV_ANNOTATION_LABEL_MAG_AT_1DEG
            - APP_CONFIG.FOV_ANNOTATION_LABEL_MAG_PER_DOUBLING * Math.log2(longSideArcmin / 60);
        const objects = this.layers()
            .flatMap(layer => layer.objectsIn(frame))
            .map(obj => ({
                ...obj,
                ...this.placeInFrame(frame, obj.ra, obj.dec),
                current: obj.names.includes(currentName),
                aboveCutOff: (obj.sizeArcmin !== null && obj.sizeArcmin >= minLabelSize)
                    || (obj.mag !== null && obj.mag <= maxLabelMag)
            }));
        const unknownLast = (a, b) => (a === null) - (b === null);
        objects.sort((a, b) => (b.current - a.current) || (b.aboveCutOff - a.aboveCutOff)
            || unknownLast(a.sizeArcmin, b.sizeArcmin) || (b.sizeArcmin - a.sizeArcmin)
            || unknownLast(a.mag, b.mag) || (a.mag - b.mag)
            || a.label.localeCompare(b.label));
        let labels = 0;
        return objects.slice(0, APP_CONFIG.FOV_ANNOTATION_MAX_MARKERS).map(({ aboveCutOff, ...obj }) => {
            const labeled = obj.current || labels < APP_CONFIG.FOV_ANNOTATION_MAX_LABELS;
            if (labeled && !obj.current) labels++;
            return { ...obj, labeled };
        });
    }
};
