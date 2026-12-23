/**
 * seqplan-calculations.js
 * Core planning algorithms for Sequence Planner
 */

// A block within this fraction of a sub of holding one more holds it:
// floating-point JD arithmetic must not lose a whole sub
const SUB_FIT_TOLERANCE = 1e-6;

const SeqPlanCalculations = {

    /**
     * The night's darkest window (findDarkestWindow): astronomical dusk to
     * dawn, or nautical, or sunset to sunrise (Issue #384). Session
     * start/end will be determined after target optimization
     * @param {string} dateStr - Date in YYYY-MM-DD format
     * @param {Object} location - Location record (latitude, longitude, timezone, timeZone)
     * @returns {Object|null} { duskJD, dawnJD, darkness }, or null when the
     *     sun doesn't set
     */
    calculateSessionTiming(dateStr, location) {
        const dateParts = dateStr.split('-');
        const localDate = new Date(
            parseInt(dateParts[0]),
            parseInt(dateParts[1]) - 1,
            parseInt(dateParts[2]),
            12, 0, 0
        );

        // location objects don't carry an isDST property — compute it the
        // same way every other caller does (todo-view, best-months, yearly)
        const isDST = SettingsManager.isDSTOnDate(localDate, location);
        return findDarkestWindow(localDate, location.latitude, location.longitude, location.timezone, isDST);
    },

    /**
     * Check if meridian flip occurs during target imaging window. The flip
     * is at transit + offset, so that moment must be in the window, wherever
     * the transit itself falls (Issue #305)
     * @param {number} transitJD - Pre-calculated transit time (JD)
     * @param {number} startJD - Window start (Julian Date)
     * @param {number} endJD - Window end (Julian Date)
     * @param {number} offsetMinutes - Offset from meridian (± minutes)
     * @returns {number|null} JD of flip point, or null if no flip
     */
    checkMeridianFlip(transitJD, startJD, endJD, offsetMinutes) {
        if (!transitJD) {
            return null;
        }

        const offsetJD = offsetMinutes / 1440;
        const flipJD = transitJD + offsetJD;

        if (flipJD >= startJD && flipJD <= endJD) {
            return flipJD;
        }
        return null;
    },

    /**
     * Each target's turn, and what it holds: its imaging minutes, overhead
     * and sub count are worked out from the turn's own events
     * (layoutTurn), so the Imaging Plan, the sliders and the timeline
     * always agree (Issue #386)
     *
     * @param {Array} targets - Ordered targets with percentages
     * @param {Object} session - Session configuration with overhead settings
     * @returns {Array} Targets with calculated exposure counts and timing
     */
    calculateExposureCounts(targets, session) {
        const totalMinutes = (session.sessionEndJD - session.sessionStartJD) * 24 * 60;

        let currentJD = session.sessionStartJD;
        const turns = targets.map(target => {
            // Never past the session end, whatever the shares add up to (Issue #387)
            const allocatedMinutes = Math.min(totalMinutes * (target.allocatedPercent / 100),
                Math.max(0, (session.sessionEndJD - currentJD) * 1440));
            const turn = { ...target, allocatedMinutes, imagingStartJD: currentJD, imagingEndJD: currentJD + allocatedMinutes / 1440 };
            currentJD = turn.imagingEndJD;
            return turn;
        });

        const layouts = this.layoutNight(turns, session);
        return turns.map((turn, i) => {
            const { events, meridianFlipJD, stopsForFlip } = layouts[i];
            const subJD = this.subDurationJD(turn, session);
            const imaging = events.filter(e => e.type === 'imaging');
            const minutes = list => list.reduce((sum, e) => sum + (e.endJD - e.startJD) * 1440, 0);
            return {
                ...turn,
                targetOverhead: minutes(events.filter(e => e.type !== 'imaging')),
                imagingMinutes: minutes(imaging),
                exposureCount: imaging.reduce((sum, e) => sum + this.wholeSubs(e, subJD), 0),
                meridianFlipJD,
                stopsForFlip
            };
        });
    },

    /** One sub and the gap after it, in days */
    subDurationJD(target, session) {
        return (target.exposureTime + session.interExposureTime) / 86400;
    },

    /** The whole subs an imaging block holds */
    wholeSubs(block, subJD) {
        return Math.floor((block.endJD - block.startJD) / subJD + SUB_FIT_TOLERANCE);
    },

    /**
     * Lay out every target's turn (layoutTurn), then let the night's last
     * sub run to its end, past dawn if need be. Not past the last target's
     * setting: a sub counts only while its target is visible
     * @param {Array} targets - Targets with imagingStartJD/imagingEndJD, in night order
     * @param {Object} session - Session configuration
     * @returns {Array} Per target, layoutTurn's result
     */
    layoutNight(targets, session) {
        const layouts = targets.map(target => this.layoutTurn(target, target.imagingStartJD, target.imagingEndJD, session));
        const last = targets.length - 1;
        const lastImaging = last >= 0 ? layouts[last].events.filter(e => e.type === 'imaging').pop() : null;
        // Not when imaging stopped at the flip pause: the mount can't go on
        const subJD = last >= 0 ? this.subDurationJD(targets[last], session) : 0;
        if (lastImaging && session.sessionEndJD >= session.dawnJD && Math.abs(lastImaging.endJD - targets[last].imagingEndJD) < SUB_FIT_TOLERANCE * subJD) {
            lastImaging.endJD = lastImaging.startJD + Math.ceil((lastImaging.endJD - lastImaging.startJD) / subJD - SUB_FIT_TOLERANCE) * subJD;
        }
        return layouts;
    },

    /**
     * What a target does in its turn, every event inside it (Issue #386):
     * calibration, autofocus if on, then imaging with periodic autofocus,
     * and around a meridian flip the pause, the flip, autofocus and
     * calibration again.
     * - Imaging runs only while the target is above the minimum altitude and
     *   the horizon profile; the rest of the turn is idle. After a gap longer
     *   than the autofocus interval the target is started afresh, with its
     *   own calibration and autofocus.
     * - A flip that falls in such a gap isn't made.
     * - A flip whose pause would start before the opening calibration and
     *   autofocus are done isn't made: the mount starts on the post-flip side.
     * - A flip too late for a sub after it isn't made either: imaging stops
     *   at the pause and the rest of the turn is idle (stopsForFlip).
     * - A periodic autofocus is run only if a sub fits after it before the
     *   flip pause or the turn's end; it waits for the sub in progress.
     * - A turn without room for a single sub holds nothing.
     * @param {Object} target - Target (exposureTime, nearestTransitJD)
     * @param {number} startJD - Turn start
     * @param {number} endJD - Turn end
     * @param {Object} session - Session configuration, with its stretches (findStretches)
     * @returns {Object} { events: [{ type, startJD, endJD }], meridianFlipJD, stopsForFlip }
     */
    layoutTurn(target, startJD, endJD, session) {
        const runs = [];
        for (const stretch of this.clipStretches(session.stretches.get(target.targetId).visible, startJD, endJD)) {
            const run = runs[runs.length - 1];
            if (run && stretch.startJD - run[run.length - 1].endJD <= session.autofocusInterval / 1440) {
                run.push(stretch);
            } else {
                runs.push([stretch]);
            }
        }
        const layouts = runs.map(run => this.layoutRun(target, run, session));
        return {
            events: layouts.flatMap(layout => layout.events),
            meridianFlipJD: layouts.find(layout => layout.meridianFlipJD !== null)?.meridianFlipJD ?? null,
            stopsForFlip: layouts[layouts.length - 1]?.stopsForFlip ?? false
        };
    },

    /**
     * One run of a turn (layoutTurn): from the target's start, through any
     * short gaps in its visibility, to where it's lost
     * @param {Object} target - Target (exposureTime, nearestTransitJD)
     * @param {Array} stretches - The run's visible stretches, in time order
     * @param {Object} session - Session configuration
     * @returns {Object} { events, meridianFlipJD, stopsForFlip }; no events
     *     when the run can't hold a sub
     */
    layoutRun(target, stretches, session) {
        const startJD = stretches[0].startJD;
        const endJD = stretches[stretches.length - 1].endJD;
        const subJD = this.subDurationJD(target, session);
        const calibrationJD = session.calibrationDuration / 1440;
        const autofocusJD = session.autofocusEnabled ? session.autofocusDuration / 1440 : 0;
        const events = [];
        const add = (type, from, to) => events.push({ type, startJD: from, endJD: to });

        // Imaging while visible in from..to, with an autofocus every interval,
        // each one after the sub in progress (whole subs before it) and with a
        // sub after it. The interval runs on through a gap in the visibility
        const image = (from, to) => {
            let lastAutofocusJD = from;
            for (const stretch of this.clipStretches(stretches, from, to)) {
                let blockStart = stretch.startJD;
                if (autofocusJD > 0 && session.autofocusInterval > 0) {
                    const intervalJD = session.autofocusInterval / 1440;
                    const nextAutofocus = () => blockStart +
                        Math.max(0, Math.ceil((intervalJD - (blockStart - lastAutofocusJD)) / subJD - SUB_FIT_TOLERANCE)) * subJD;
                    for (let afStart = nextAutofocus(); afStart + autofocusJD + subJD <= stretch.endJD + SUB_FIT_TOLERANCE * subJD; afStart = nextAutofocus()) {
                        if (afStart > blockStart) add('imaging', blockStart, afStart);
                        add('autofocus', afStart, afStart + autofocusJD);
                        blockStart = lastAutofocusJD = afStart + autofocusJD;
                    }
                }
                const block = { startJD: blockStart, endJD: stretch.endJD };
                if (this.wholeSubs(block, subJD) > 0) add('imaging', blockStart, stretch.endJD);
            }
        };

        const openEndJD = startJD + calibrationJD + autofocusJD;
        add('calibration', startJD, startJD + calibrationJD);
        if (session.autofocusEnabled) add('autofocus', startJD + calibrationJD, openEndJD);

        // The transit nearest the session, even just outside it, as
        // Marathon scheduling uses (Issue #305)
        let meridianFlipJD = this.checkMeridianFlip(target.nearestTransitJD, startJD, endJD, session.meridianFlipOffset);
        let stopsForFlip = false;
        if (meridianFlipJD !== null) {
            const pauseJD = meridianFlipJD - session.meridianFlipPause / 1440;
            const flipEndJD = meridianFlipJD + session.meridianFlipDuration / 1440;
            // The guide star and focus need the target in view
            const refocusJD = this.clipStretches(stretches, flipEndJD, endJD)[0]?.startJD ?? endJD;
            const resumeJD = refocusJD + autofocusJD + calibrationJD;
            if (pauseJD < openEndJD) {
                meridianFlipJD = null;
                image(openEndJD, endJD);
            } else if (resumeJD + subJD > endJD + SUB_FIT_TOLERANCE * subJD) {
                meridianFlipJD = null;
                stopsForFlip = true;
                image(openEndJD, pauseJD);
            } else {
                image(openEndJD, pauseJD);
                add('flip', pauseJD, flipEndJD);
                if (session.autofocusEnabled) add('autofocus', refocusJD, refocusJD + autofocusJD);
                add('calibration', refocusJD + autofocusJD, resumeJD);
                image(resumeJD, endJD);
            }
        } else {
            image(openEndJD, endJD);
        }

        if (!events.some(e => e.type === 'imaging' && this.wholeSubs(e, subJD) > 0)) {
            return { events: [], meridianFlipJD: null, stopsForFlip: false };
        }
        return { events, meridianFlipJD, stopsForFlip };
    },

    /**
     * One target's events, cut from the whole night's, so Session Detail and
     * its PDF match the Imaging Plan and Timeline: only the night's last
     * target has its final block stretched to whole subs (Issue #389)
     * @param {Array} targets - Calculated target plans, in night order
     * @param {Object} session - Session configuration
     * @param {string} targetId
     * @returns {Array} That target's timeline events
     */
    targetEvents(targets, session, targetId) {
        return this.generateTimelineEvents(targets, session).filter(e => e.targetId === targetId);
    },

    /**
     * Generate timeline events for visualization (layoutNight)
     * @param {Array} targets - Calculated target plans
     * @param {Object} session - Session configuration
     * @returns {Array} Timeline events for rendering
     */
    generateTimelineEvents(targets, session) {
        return this.layoutNight(targets, session).flatMap(({ events }, i) => {
            const target = targets[i];
            return events.map(e => e.type === 'imaging'
                ? {
                    ...e, targetId: target.targetId, description: target.name,
                    ra: target.ra, dec: target.dec, transitJD: target.transitJD,
                    altitudeViolations: target.altitudeViolations,
                    horizonViolations: target.horizonViolations
                }
                : {
                    ...e, targetId: target.targetId,
                    description: { calibration: `Cal: ${target.name}`, autofocus: 'AF', flip: 'Flip' }[e.type]
                });
        });
    },

    /**
     * A custom start time as a JD: the first time from
     * SEQ_PLAN_MAX_EARLY_START_MINUTES before dusk that the clock at the
     * location reads HH:MM, so "01:30" means after midnight and a time a
     * little before dusk is used as typed. The Sequence Planner and Target
     * Optimizer both start sessions with this.
     * On a clock-change night a time after the change is read with the
     * offset in force then: each candidate is tried with the standard and
     * the daylight offset and kept only where the location's clock has
     * that offset, so a fall-back night's repeated hour is its first
     * reading and a spring-forward night's skipped hour is refused (Issue #385).
     * @param {string} customStartTime - Local time (HH:MM)
     * @param {number} duskJD - Dusk of the night's darkest window
     * @param {number} dawnJD - Dawn of the night's darkest window
     * @param {Object} location - Location data (timezone, timeZone)
     * @returns {number|null} JD, or null if the clock doesn't read that time
     *     between the earliest allowed start and dawn
     */
    resolveCustomStartJD(customStartTime, duskJD, dawnJD, location) {
        const [hours, minutes] = customStartTime.split(':').map(Number);
        const earliestJD = duskJD - APP_CONFIG.SEQ_PLAN_MAX_EARLY_START_MINUTES / 1440;
        const duskLocal = new Date(jdToDate(duskJD).getTime() + TimeUtils.locationOffsetHours(jdToDate(duskJD), location) * 3600000);
        const candidates = [];
        for (const dayOffset of [-1, 0, 1]) {
            const wallClockMs = Date.UTC(duskLocal.getUTCFullYear(), duskLocal.getUTCMonth(), duskLocal.getUTCDate() + dayOffset, hours, minutes);
            for (const offsetHours of [location.timezone, location.timezone + 1]) {
                const instant = new Date(wallClockMs - offsetHours * 3600000);
                if (TimeUtils.locationOffsetHours(instant, location) !== offsetHours) continue;
                const jd = dateToJD(instant);
                if (jd >= earliestJD) candidates.push(jd);
            }
        }
        const startJD = Math.min(...candidates);
        return startJD <= dawnJD ? startJD : null;
    },

    /**
     * Calculate session start/end based on target altitude constraints
     * @param {Array} optimizedTargets - Targets in optimized order
     * @param {number} duskJD - Dusk time
     * @param {number} dawnJD - Dawn time
     * @param {Object} location - Location data (with its horizon profile)
     * @param {number} minAltitude - Minimum altitude constraint
     * @param {string} startTimeMode - 'dusk' or 'custom'
     * @param {string} customStartTime - Custom start time (HH:MM)
     * @returns {Object} { sessionStartJD, sessionEndJD }
     */
    calculateSessionWindow(optimizedTargets, duskJD, dawnJD, location, minAltitude,
                           startTimeMode, customStartTime) {

        let initialStartJD = duskJD;

        if (startTimeMode === 'custom' && customStartTime) {
            initialStartJD = this.resolveCustomStartJD(customStartTime, duskJD, dawnJD, location) ?? duskJD;
        }

        let sessionStartJD = initialStartJD;

        if (optimizedTargets.length > 0) {
            const firstTarget = optimizedTargets[0];

            // The horizon profile counts too, as it does for the end (Issue #388)
            if (!isVisibleAt(initialStartJD, firstTarget.ra, firstTarget.dec,
                             location.latitude, location.longitude, minAltitude, location.horizon)) {
                const riseJD = findTargetRise(
                    initialStartJD,
                    dawnJD,
                    firstTarget.ra,
                    firstTarget.dec,
                    location.latitude,
                    location.longitude,
                    minAltitude,
                    location.horizon
                );

                if (riseJD) {
                    sessionStartJD = riseJD;
                } else {
                    Log.debug(`First target ${firstTarget.name} never rises above ${minAltitude}° and the horizon profile`);
                }
            }
        }

        let sessionEndJD = dawnJD;

        if (optimizedTargets.length > 0) {
            const lastTarget = optimizedTargets[optimizedTargets.length - 1];

            const setJD = findTargetSet(
                sessionStartJD,
                dawnJD,
                lastTarget.ra,
                lastTarget.dec,
                location.latitude,
                location.longitude,
                minAltitude,
                location.horizon
            );

            if (setJD) {
                sessionEndJD = setJD;
            } else {
                sessionEndJD = dawnJD;
            }
        }

        return { sessionStartJD, sessionEndJD };
    },

    /**
     * Per-minute visibility of each target from dusk to dawn (above minimum
     * altitude, and the horizon profile if used), stored as prefix sums so
     * the visible minutes in any window are one subtraction
     * @param {Array} targets - Targets in the plan
     * @param {Object} session - Session configuration with duskJD/dawnJD
     * @returns {Object} { startJD, step, steps, visibleBefore: Map(targetId -> Uint16Array) }
     */
    buildVisibility(targets, session) {
        const step = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
        const startJD = Math.min(session.duskJD, this.customStartJD(session) ?? session.duskJD);
        const steps = Math.ceil((session.dawnJD - startJD) / step);
        const { latitude, longitude } = session.location;
        const horizonArray = session.location.horizon;
        const visibleBefore = new Map();

        for (const target of targets) {
            // prefix[i] = visible samples among indices 0..i-1
            const prefix = new Uint16Array(steps + 2);
            for (let i = 0; i <= steps; i++) {
                const jd = startJD + i * step;
                const visible = isVisibleAt(jd, target.ra, target.dec, latitude, longitude, session.minAltitude, horizonArray);
                prefix[i + 1] = prefix[i] + (visible ? 1 : 0);
            }
            visibleBefore.set(target.targetId, prefix);
        }

        return { startJD, step, steps, visibleBefore };
    },

    /**
     * The session's custom start as a JD (see resolveCustomStartJD), or null
     * when it starts at dusk or the custom time is after dawn
     */
    customStartJD(session) {
        if (session.startTimeMode !== 'custom' || !session.customStartTime) return null;
        return this.resolveCustomStartJD(session.customStartTime, session.duskJD, session.dawnJD, session.location);
    },

    /**
     * When each target is visible from the session's earliest start to dawn,
     * from one scan of the night (scanVisibility), so the sub counts, the
     * ranking of plans, the warnings and the timeline all agree
     * @param {Array} targets - Targets in the plan
     * @param {Object} session - Session configuration with duskJD/dawnJD
     * @returns {Map} targetId -> { visible, aboveMinAlt }, each an array of
     *     { startJD, endJD } in time order. `visible` is above the minimum
     *     altitude and the horizon profile, `aboveMinAlt` whatever the profile
     */
    findStretches(targets, session) {
        const startJD = this.customStartJD(session) ?? session.duskJD;
        const { latitude, longitude, horizon } = session.location;
        const scan = (target, horizonArray) => scanVisibility(startJD, session.dawnJD, target.ra, target.dec,
            latitude, longitude, session.minAltitude, horizonArray);
        return new Map(targets.map(target =>
            [target.targetId, { visible: scan(target, horizon), aboveMinAlt: scan(target, null) }]));
    },

    /** The parts of the stretches inside startJD..endJD */
    clipStretches(stretches, startJD, endJD) {
        return stretches
            .map(s => ({ startJD: Math.max(s.startJD, startJD), endJD: Math.min(s.endJD, endJD) }))
            .filter(s => s.endJD > s.startJD);
    },

    /** The parts of startJD..endJD outside the stretches, but for slivers too short for the scan to tell */
    gapsBetween(stretches, startJD, endJD) {
        const inside = this.clipStretches(stretches, startJD, endJD);
        const starts = [startJD, ...inside.map(s => s.endJD)];
        const ends = [...inside.map(s => s.startJD), endJD];
        return starts.map((start, i) => ({ startJD: start, endJD: ends[i] }))
            .filter(gap => gap.endJD - gap.startJD > APP_CONFIG.TARGET_SEARCH_STEP_SIZE / 2);
    },

    /**
     * The parts of a target's turn it can't be imaged in, wherever in the
     * turn they fall
     * @param {Object} target - Target with imagingStartJD and imagingEndJD
     * @param {Object} session - Session configuration, with its stretches (findStretches)
     * @returns {Object} { altitudeViolations, horizonViolations }: below the
     *     minimum altitude, and above it but behind the horizon profile, each
     *     an array of { startJD, endJD }
     */
    hiddenStretches(target, session) {
        const { visible, aboveMinAlt } = session.stretches.get(target.targetId);
        const { imagingStartJD, imagingEndJD } = target;
        return {
            altitudeViolations: this.gapsBetween(aboveMinAlt, imagingStartJD, imagingEndJD),
            horizonViolations: this.clipStretches(aboveMinAlt, imagingStartJD, imagingEndJD)
                .flatMap(s => this.gapsBetween(visible, s.startJD, s.endJD))
        };
    },

    /**
     * Plan a night from scratch: find the target order, allocations, and
     * session window, then the exposures, constraint checks, and timeline.
     * @param {Array} targets - Pinned targets; each one's allocation is reset
     *     to an equal split before optimizing
     * @param {Object} session - Session configuration (SeqPlanView.buildSessionConfig);
     *     gains duskJD, dawnJD, darkness, sessionStartJD, and sessionEndJD
     * @returns {Object|null} { ordered, results, skipped, events }, or null
     *     when the sun doesn't set. `ordered` is the order
     *     before allocations were optimized. `skipped` holds the targets not
     *     visible long enough to plan, or whose best turn holds no sub.
     */
    buildPlan(targets, session) {
        const timing = this.calculateSessionTiming(session.date, session.location);
        if (!timing) {
            return null;
        }
        Object.assign(session, timing, { sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD });
        session.stretches = this.findStretches(targets, session);

        // Start from an equal split so earlier slider changes don't carry over
        const equalPercent = 100 / targets.length;
        targets.forEach(target => {
            target.allocatedPercent = equalPercent;
        });

        let ordered = SeqPlanOptimizer.optimizeTargetOrder(targets, session);
        let planned;
        let skipped = [];
        if (targets.length > APP_CONFIG.SEQ_PLAN_MAX_REORDER_TARGETS) {
            ({ ordered, planned, skipped } = SeqPlanOptimizer.scheduleTargets(ordered, session));
        } else {
            this.applySessionWindow(ordered, session);
            planned = SeqPlanOptimizer.optimizePlan(ordered, session);
        }
        // Optimizing can change the order, and so the window
        this.applySessionWindow(planned, session);
        let results = this.planResults(planned, session);

        // A target whose best turn holds no sub isn't planned (Issue #386):
        // the rest are planned again without it, or, over the reorder limit,
        // the target before it (or after, for the first) takes its turn
        for (let empty; results.length > 1 && (empty = results.find(t => t.exposureCount === 0));) {
            skipped = [...skipped, targets.find(t => t.targetId === empty.targetId)];
            const rest = ordered.filter(t => t.targetId !== empty.targetId)
                .map(t => ({ ...t, allocatedPercent: 100 / (ordered.length - 1) }));
            if (targets.length > APP_CONFIG.SEQ_PLAN_MAX_REORDER_TARGETS) {
                const index = planned.findIndex(t => t.targetId === empty.targetId);
                const heir = index > 0 ? index - 1 : 1;
                planned = planned.map((t, i) => (i === heir ? { ...t, allocatedPercent: t.allocatedPercent + empty.allocatedPercent } : t))
                    .filter((t, i) => i !== index);
            } else {
                this.applySessionWindow(rest, session);
                planned = SeqPlanOptimizer.optimizePlan(rest, session);
            }
            ordered = rest;
            this.applySessionWindow(planned, session);
            results = this.planResults(planned, session);
        }

        return { ordered, results, skipped, events: this.generateTimelineEvents(results, session) };
    },

    /**
     * Re-plan a night keeping the targets' order and allocations, after a
     * change to the date, location, or overhead settings.
     * @param {Array} targets - Targets in plan order, with allocations
     * @param {Object} session - Session configuration; gains duskJD, dawnJD,
     *     darkness, sessionStartJD, and sessionEndJD
     * @returns {Object|null} { results, events }, or null when the sun
     *     doesn't set
     */
    replan(targets, session) {
        const timing = this.calculateSessionTiming(session.date, session.location);
        if (!timing) {
            return null;
        }
        Object.assign(session, timing);
        session.stretches = this.findStretches(targets, session);
        this.applySessionWindow(targets, session);
        const results = this.planResults(targets, session);
        return { results, events: this.generateTimelineEvents(results, session) };
    },

    /**
     * Set the session's start and end for targets imaged in this order
     * (see calculateSessionWindow).
     */
    applySessionWindow(targets, session) {
        const window = this.calculateSessionWindow(targets, session.duskJD, session.dawnJD,
            session.location, session.minAltitude, session.startTimeMode, session.customStartTime);
        session.sessionStartJD = window.sessionStartJD;
        session.sessionEndJD = window.sessionEndJD;
    },

    /**
     * Exposure counts for targets in plan order, each with the parts of its
     * turn it can't be imaged in (hiddenStretches).
     * @returns {Array} The targets with imaging windows and checks
     */
    planResults(targets, session) {
        return this.calculateExposureCounts(targets, session)
            .map(target => ({ ...target, ...this.hiddenStretches(target, session) }));
    }

};
