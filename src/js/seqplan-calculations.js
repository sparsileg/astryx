/**
 * seqplan-calculations.js
 * Core planning algorithms for Sequence Planner
 */

const SeqPlanCalculations = {

    /**
     * Calculate dusk and dawn times only
     * Session start/end will be determined after target optimization
     * @param {string} dateStr - Date in YYYY-MM-DD format
     * @param {Object} location - Location record (latitude, longitude, timezone, timeZone)
     * @returns {Object|null} { duskJD, dawnJD }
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
        const duskJD = findAstronomicalDusk(localDate, location.latitude, location.longitude,
                                            location.timezone, isDST);
        const dawnJD = findNextAstronomicalDawn(localDate, location.latitude, location.longitude,
                                                location.timezone, isDST);

        if (!duskJD || !dawnJD) {
            return null;
        }

        return { duskJD, dawnJD };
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
     * Calculate exposure counts for each target based on allocation
     * Sequence: calibration, autofocus, imaging, [periodic AF+imaging], [flip, calibration, autofocus, imaging...]
     *
     * @param {Array} targets - Ordered targets with percentages
     * @param {Object} session - Session configuration with overhead settings
     * @returns {Array} Targets with calculated exposure counts and timing
     */
    calculateExposureCounts(targets, session) {
        const totalMinutes = (session.sessionEndJD - session.sessionStartJD) * 24 * 60;

        let currentJD = session.sessionStartJD;

        const results = [];

        for (const target of targets) {
            // Never past the session end, whatever the shares add up to (Issue #387)
            const allocatedMinutes = Math.min(totalMinutes * (target.allocatedPercent / 100),
                Math.max(0, (session.sessionEndJD - currentJD) * 1440));

            let targetOverhead = session.calibrationDuration; // Initial calibration

            if (session.autofocusEnabled && session.autofocusDuration > 0) {
                targetOverhead += session.autofocusDuration; // Initial AF

                if (session.autofocusInterval > 0) {
                    const imagingAfterInitial = allocatedMinutes - targetOverhead;
                    const periodicAfCount = Math.floor(imagingAfterInitial / session.autofocusInterval);
                    targetOverhead += periodicAfCount * session.autofocusDuration;
                }
            }

            const targetEndJD = currentJD + (allocatedMinutes / 1440);
            // The transit nearest the session, even just outside it, as
            // Marathon scheduling uses (Issue #305)
            const flipJD = this.checkMeridianFlip(
                target.nearestTransitJD, currentJD, targetEndJD,
                session.meridianFlipOffset
            );

            if (flipJD) {
                // Flip overhead: pause + flip duration + calibration + autofocus after flip
                const flipOverhead = session.meridianFlipPause +
                      session.meridianFlipDuration +
                      session.calibrationDuration +
                      (session.autofocusEnabled ? session.autofocusDuration : 0);
                targetOverhead += flipOverhead;
            }

            const imagingMinutes = allocatedMinutes - targetOverhead;

            const exposureSeconds = target.exposureTime + session.interExposureTime;
            const exposureCount = Math.max(0, Math.floor((imagingMinutes * 60) / exposureSeconds));

            results.push({
                ...target,
                allocatedMinutes: allocatedMinutes,
                targetOverhead: targetOverhead,
                imagingMinutes: imagingMinutes,
                exposureCount: exposureCount,
                imagingStartJD: currentJD,
                imagingEndJD: targetEndJD,
                meridianFlipJD: flipJD
            });

            currentJD = targetEndJD;
        }

        return results;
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
     * Generate timeline events for visualization
     * @param {Array} targets - Calculated target plans
     * @param {Object} session - Session configuration
     * @returns {Array} Timeline events for rendering
     */
    generateTimelineEvents(targets, session) {
        const events = [];

        // Snap AF trigger time to next sub boundary to avoid cutting a sub short
        const snapToSubBoundary = (triggerJD, segStartJD, subDurationJD) => {
            if (subDurationJD <= 0) return triggerJD;
            const subsElapsed = Math.ceil((triggerJD - segStartJD) / subDurationJD);
            return segStartJD + subsElapsed * subDurationJD;
        };

        let lastTarget = null;

        for (const target of targets) {
            lastTarget = target;
            let currentJD = target.imagingStartJD;

            // Initial calibration
            events.push({
                type: 'calibration',
                targetId: target.targetId,
                startJD: currentJD,
                endJD: currentJD + (session.calibrationDuration / 1440),
                description: `Cal: ${target.name}`
            });
            currentJD += session.calibrationDuration / 1440;

            // Initial autofocus
            if (session.autofocusEnabled) {
                events.push({
                    type: 'autofocus',
                    targetId: target.targetId,
                    startJD: currentJD,
                    endJD: currentJD + (session.autofocusDuration / 1440),
                    description: 'AF'
                });
                currentJD += session.autofocusDuration / 1440;
            }

            if (target.meridianFlipJD) {
                // === BEFORE FLIP ===
                const pauseBeforeJD = target.meridianFlipJD - (session.meridianFlipPause / 1440);

                let segmentStart = currentJD;
                if (session.autofocusEnabled && session.autofocusInterval > 0) {
                    const subDurationJD = (target.exposureTime + session.interExposureTime) / 86400;
                    let afStart = snapToSubBoundary(currentJD + (session.autofocusInterval / 1440), currentJD, subDurationJD);

                    while (afStart < pauseBeforeJD) {
                        events.push({
                            type: 'imaging',
                            targetId: target.targetId,
                            startJD: segmentStart,
                            endJD: afStart,
                            description: target.name,
                            ra: target.ra,
                            dec: target.dec,
                            transitJD: target.transitJD,
                            altitudeConstraint: target.altitudeConstraint,
                            horizonViolations: target.horizonViolations ?? []
                        });

                        const afEnd = afStart + (session.autofocusDuration / 1440);
                        events.push({
                            type: 'autofocus',
                            targetId: target.targetId,
                            startJD: afStart,
                            endJD: afEnd,
                            description: 'AF'
                        });

                        segmentStart = afEnd;
                        afStart = snapToSubBoundary(afEnd + (session.autofocusInterval / 1440), afEnd, subDurationJD);
                    }
                }

                // Imaging segment up to flip pause (suppress if negative duration)
                if (pauseBeforeJD > segmentStart) {
                    events.push({
                        type: 'imaging',
                        targetId: target.targetId,
                        startJD: segmentStart,
                        endJD: pauseBeforeJD,
                        description: target.name,
                        ra: target.ra,
                        dec: target.dec,
                        transitJD: target.transitJD,
                        altitudeConstraint: target.altitudeConstraint,
                        horizonViolations: target.horizonViolations ?? []
                    });
                }

                // Meridian flip event
                const flipStart = pauseBeforeJD;
                const flipEnd = target.meridianFlipJD + (session.meridianFlipDuration / 1440);

                events.push({
                    type: 'flip',
                    targetId: target.targetId,
                    startJD: flipStart,
                    endJD: flipEnd,
                    description: 'Flip'
                });

                currentJD = flipEnd;

                // === AFTER FLIP ===

                // Autofocus after flip
                if (session.autofocusEnabled) {
                    events.push({
                        type: 'autofocus',
                        targetId: target.targetId,
                        startJD: currentJD,
                        endJD: currentJD + (session.autofocusDuration / 1440),
                        description: 'AF'
                    });
                    currentJD += session.autofocusDuration / 1440;
                }

                // Calibration after flip
                events.push({
                    type: 'calibration',
                    targetId: target.targetId,
                    startJD: currentJD,
                    endJD: currentJD + (session.calibrationDuration / 1440),
                    description: `Cal: ${target.name}`
                });
                currentJD += session.calibrationDuration / 1440;

                // Imaging and periodic AF after flip
                segmentStart = currentJD;
                if (session.autofocusEnabled && session.autofocusInterval > 0) {
                    const subDurationJD = (target.exposureTime + session.interExposureTime) / 86400;
                    let afStart = snapToSubBoundary(currentJD + (session.autofocusInterval / 1440), currentJD, subDurationJD);

                    while (afStart < target.imagingEndJD) {
                        events.push({
                            type: 'imaging',
                            targetId: target.targetId,
                            startJD: segmentStart,
                            endJD: afStart,
                            description: target.name,
                            ra: target.ra,
                            dec: target.dec,
                            transitJD: target.transitJD,
                            altitudeConstraint: target.altitudeConstraint,
                            horizonViolations: target.horizonViolations ?? []
                        });

                        const afEnd = afStart + (session.autofocusDuration / 1440);
                        events.push({
                            type: 'autofocus',
                            targetId: target.targetId,
                            startJD: afStart,
                            endJD: afEnd,
                            description: 'AF'
                        });

                        segmentStart = afEnd;
                        afStart = snapToSubBoundary(afEnd + (session.autofocusInterval / 1440), afEnd, subDurationJD);
                    }
                }

                // Final imaging segment after flip
                events.push({
                    type: 'imaging',
                    targetId: target.targetId,
                    startJD: segmentStart,
                    endJD: target.imagingEndJD,
                    description: target.name,
                    ra: target.ra,
                    dec: target.dec,
                    transitJD: target.transitJD,
                    altitudeConstraint: target.altitudeConstraint,
                    horizonViolations: target.horizonViolations ?? []
                });

            } else {
                // === NO FLIP - CONTINUOUS IMAGING ===

                let segmentStart = currentJD;
                if (session.autofocusEnabled && session.autofocusInterval > 0) {
                    const subDurationJD = (target.exposureTime + session.interExposureTime) / 86400;
                    let afStart = snapToSubBoundary(currentJD + (session.autofocusInterval / 1440), currentJD, subDurationJD);

                    while (afStart < target.imagingEndJD) {
                        events.push({
                            type: 'imaging',
                            targetId: target.targetId,
                            startJD: segmentStart,
                            endJD: afStart,
                            description: target.name,
                            ra: target.ra,
                            dec: target.dec,
                            transitJD: target.transitJD,
                            altitudeConstraint: target.altitudeConstraint,
                            horizonViolations: target.horizonViolations ?? []
                        });

                        const afEnd = afStart + (session.autofocusDuration / 1440);
                        events.push({
                            type: 'autofocus',
                            targetId: target.targetId,
                            startJD: afStart,
                            endJD: afEnd,
                            description: 'AF'
                        });

                        segmentStart = afEnd;
                        afStart = snapToSubBoundary(afEnd + (session.autofocusInterval / 1440), afEnd, subDurationJD);
                    }
                }

                // Final imaging segment
                events.push({
                    type: 'imaging',
                    targetId: target.targetId,
                    startJD: segmentStart,
                    endJD: target.imagingEndJD,
                    description: target.name,
                    ra: target.ra,
                    dec: target.dec,
                    transitJD: target.transitJD,
                    altitudeConstraint: target.altitudeConstraint,
                    horizonViolations: target.horizonViolations ?? []
                });
            }
        }

        // Extend final imaging segment to complete the last sub even if it overruns session end
        if (lastTarget) {
            const lastImaging = [...events].reverse().find(e => e.type === 'imaging');
            if (lastImaging) {
                const subDurationJD = (lastTarget.exposureTime + session.interExposureTime) / 86400;
                if (subDurationJD > 0) {
                    const subsCount = Math.ceil((lastImaging.endJD - lastImaging.startJD) / subDurationJD);
                    lastImaging.endJD = lastImaging.startJD + subsCount * subDurationJD;
                }
            }
        }

        return events;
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
     * @param {number} duskJD - Astronomical dusk
     * @param {number} dawnJD - Astronomical dawn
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
     * Check if target's imaging window violates altitude constraints
     *
     * IMPORTANT (Issue found 2026-07): this checks validity at the exact
     * boundaries of the target's ASSIGNED imaging window (imagingStartJD/
     * imagingEndJD), not "first rise anywhere in the whole dusk-to-dawn
     * night." A target that's already valid at imagingStartJD but dips
     * briefly later (e.g. a transient horizon obstruction) must NOT be
     * flagged here — that dip is findHorizonViolations' job, and it
     * already reports it correctly. The previous version searched
     * findTargetRise across the whole night, which — for an
     * already-risen target that later dips and recovers — mistook the
     * recovery-from-dip crossing for "the rise," producing a bogus wide
     * 'starts_early' violation that duplicated (and mislabeled) a real,
     * narrower horizon violation. Checking validity directly at the
     * boundary first, and only searching if that boundary is actually
     * invalid, avoids ever making that mistake.
     *
     * @param {Object} target - Target with imagingStartJD and imagingEndJD
     * @param {Object} session - Session configuration with location and minAltitude
     * @returns {Object} { isValid, validStartJD, validEndJD, violationType }
     */
    checkTargetAltitudeConstraint(target, session) {
        const location = session.location;
        const minAlt = session.minAltitude;
        const horizonArray = session.location.horizon;

        let validStartJD = target.imagingStartJD;
        let validEndJD = target.imagingEndJD;
        let violationType = null;
        let isValid = true;

        // Is the target actually valid at the moment its assigned window starts?
        const validAtStart = isVisibleAt(target.imagingStartJD, target.ra, target.dec,
                                         location.latitude, location.longitude, minAlt, horizonArray);

        // Is it still valid at the moment its assigned window ends?
        const validAtEnd = isVisibleAt(target.imagingEndJD, target.ra, target.dec,
                                       location.latitude, location.longitude, minAlt, horizonArray);

        if (validAtStart && validAtEnd) {
            // Boundaries are fine. Any mid-window dip (e.g. a transient
            // horizon obstruction) is reported separately by
            // findHorizonViolations — not this function's concern.
            return { isValid: true, validStartJD, validEndJD, violationType: null };
        }

        if (!validAtStart) {
            // Search only within the assigned window itself — never the
            // whole night — so we find the true start-of-validity for
            // THIS window, not an unrelated recovery event elsewhere.
            const riseJD = findTargetRise(
                target.imagingStartJD, target.imagingEndJD,
                target.ra, target.dec,
                location.latitude, location.longitude,
                minAlt, horizonArray
            );
            if (riseJD) {
                validStartJD = riseJD;
                violationType = 'starts_early';
                isValid = false;
            } else {
                // Never valid anywhere within the assigned window
                violationType = 'never_visible';
                isValid = false;
                return { isValid, validStartJD: target.imagingEndJD, validEndJD: target.imagingEndJD, violationType };
            }
        }

        if (!validAtEnd) {
            const setJD = findTargetSet(
                target.imagingStartJD, target.imagingEndJD,
                target.ra, target.dec,
                location.latitude, location.longitude,
                minAlt, horizonArray
            );
            if (setJD) {
                validEndJD = setJD;
                violationType = violationType ? 'both' : 'ends_late';
                isValid = false;
            }
        }

        return {
            isValid,
            validStartJD,
            validEndJD,
            violationType
        };
    },

    /**
     * Find all periods where target violates horizon profile (but not min altitude)
     * @param {number} startJD - Imaging window start
     * @param {number} endJD - Imaging window end
     * @param {number} raHours - Target RA (hours)
     * @param {number} decDeg - Target Dec (degrees)
     * @param {number} latitude - Observer latitude
     * @param {number} longitude - Observer longitude
     * @param {number} minAltitude - Minimum altitude constraint
     * @param {Array} horizonArray - Horizon profile array
     * @returns {Array} Array of {startJD, endJD} violation periods
     */
    findHorizonViolations(startJD, endJD, raHours, decDeg, latitude, longitude, minAltitude, horizonArray) {
        if (!horizonArray || horizonArray.length === 0) {
            return [];
        }

        const violations = [];
        const stepSize = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
        let jd = startJD;

        let inViolation = false;
        let violationStart = null;

        while (jd <= endJD) {
            const { altitude, azimuth } = getAltAz(jd, raHours, decDeg, latitude, longitude);

            const aboveMinAlt = altitude >= minAltitude;
            const aboveHorizon = isAboveHorizon(altitude, azimuth, minAltitude, horizonArray);

            const isViolating = aboveMinAlt && !aboveHorizon;
            if (isViolating && !inViolation) {
                violationStart = jd;
                inViolation = true;
            } else if (!isViolating && inViolation) {
                violations.push({ startJD: violationStart, endJD: jd });
                inViolation = false;
                violationStart = null;
            }

            jd += stepSize;
        }

        if (inViolation && violationStart !== null) {
            violations.push({ startJD: violationStart, endJD: endJD });
        }

        return violations;
    },

    /**
     * Plan a night from scratch: find the target order, allocations, and
     * session window, then the exposures, constraint checks, and timeline.
     * @param {Array} targets - Pinned targets; each one's allocation is reset
     *     to an equal split before optimizing
     * @param {Object} session - Session configuration (SeqPlanView.buildSessionConfig);
     *     gains duskJD, dawnJD, sessionStartJD, and sessionEndJD
     * @returns {Object|null} { ordered, results, skipped, events }, or null
     *     when the night has no astronomical darkness. `ordered` is the order
     *     before allocations were optimized. `skipped` holds the targets not
     *     visible long enough to plan; only plans of more than
     *     SEQ_PLAN_MAX_REORDER_TARGETS targets skip any.
     */
    buildPlan(targets, session) {
        const timing = this.calculateSessionTiming(session.date, session.location);
        if (!timing) {
            return null;
        }
        Object.assign(session, timing, { sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD });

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

        const results = this.planResults(planned, session);
        return { ordered, results, skipped, events: this.generateTimelineEvents(results, session) };
    },

    /**
     * Re-plan a night keeping the targets' order and allocations, after a
     * change to the date, location, or overhead settings.
     * @param {Array} targets - Targets in plan order, with allocations
     * @param {Object} session - Session configuration; gains duskJD, dawnJD,
     *     sessionStartJD, and sessionEndJD
     * @returns {Object|null} { results, events }, or null when the night has
     *     no astronomical darkness
     */
    replan(targets, session) {
        const timing = this.calculateSessionTiming(session.date, session.location);
        if (!timing) {
            return null;
        }
        Object.assign(session, timing);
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
     * Exposure counts for targets in plan order, each marked with its
     * altitude constraint and any horizon obstructions while it is imaged.
     * @returns {Array} The targets with imaging windows and checks
     */
    planResults(targets, session) {
        const results = this.calculateExposureCounts(targets, session);
        results.forEach(target => {
            const constraint = this.checkTargetAltitudeConstraint(target, session);
            target.altitudeConstraint = constraint;
            target.altitudeViolation = !constraint.isValid;

            if (session.location.horizon) {
                target.horizonViolations = this.findHorizonViolations(
                    target.imagingStartJD,
                    target.imagingEndJD,
                    target.ra,
                    target.dec,
                    session.location.latitude,
                    session.location.longitude,
                    session.minAltitude,
                    session.location.horizon
                );
            } else {
                target.horizonViolations = [];
            }
        });
        return results;
    }

};
