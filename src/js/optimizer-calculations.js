/**
 * optimizer-calculations.js
 * Core algorithms for Target Optimizer
 *
 * Two-stage pipeline:
 *   1. scoreCandidates() scores each target independently for the night —
 *      window duration, peak altitude, transit centering, and moon
 *      separation combine into one composite score (0-100).
 *   2. generateCombinations() ranks single/pair/triplet groupings so
 *      Stan can pick a full night's targets at once. Since Astryx images
 *      one target at a time (Sequence Planner schedules back-to-back, no
 *      simultaneous imaging), a combo's real planning value depends on
 *      how much of each member's window is exclusive to it versus shared
 *      with the others — two targets with fully overlapping windows can't
 *      both get their full window's worth of imaging time in one night.
 *      _computeUsableHours() (Issues #216, #383) gives each slice of the
 *      night to the member highest then, and a combo scores the sum of
 *      each member's composite times the hours it gets, so solo, pair and
 *      triplet scores compare.
 */

const OptimizerCalculations = {

    /**
     * The composite score's weights as text, largest first, two per line,
     * for the Composite score tooltip (Issue #99)
     */
    describeWeights() {
        const labels = {
            windowDuration:   'Window',
            peakAltitude:     'Altitude',
            transitCentering: 'Centering',
            moonSeparation:   'Moon'
        };
        const parts = Object.entries(APP_CONFIG.OPTIMIZER_WEIGHTS)
            .sort((a, b) => b[1] - a[1])
            .map(([key, weight]) => `${labels[key]} ${Math.round(weight * 100)}%`);
        return `${parts.slice(0, 2).join(', ')}\n${parts.slice(2).join(', ')}`;
    },

    /**
     * Score candidate targets for a given night
     * @param {Array} candidates - Normalized candidate array from assembleCandidatePool
     * @param {Object} session - { date, location, minAltitude, duskJD, sessionStartJD, sessionEndJD (dawn) }
     * @returns {{scored: Array, eliminationCounts: Object, totalEvaluated: number}} The top N
     *   scored candidates by composite score, best first; how many were left out for each
     *   reason; and how many were checked
     */
    scoreCandidates(candidates, session) {
        const context = this._prepareScoring(session);
        const scored = [];
        const eliminated = [];
        for (const candidate of candidates) this._scoreCandidate(candidate, context, scored, eliminated);
        return this._rankScored(scored, eliminated, context, candidates.length);
    },

    /**
     * scoreCandidates in chunks, yielding to the event loop between them so
     * the page can repaint and a newer run can start (Issue #405)
     * @param {Function} onProgress - called with (checked, total) before each yield
     * @param {Function} isCancelled - true once a newer run has started
     * @returns {Promise<Object|null>} as scoreCandidates, or null when cancelled
     */
    async scoreCandidatesInChunks(candidates, session, onProgress, isCancelled) {
        const context = this._prepareScoring(session);
        const scored = [];
        const eliminated = [];
        const chunkSize = APP_CONFIG.OPTIMIZER_SCORE_CHUNK_SIZE;
        for (let i = 0; i < candidates.length; i++) {
            if (i > 0 && i % chunkSize === 0) {
                onProgress(i, candidates.length);
                await new Promise(resolve => setTimeout(resolve, 0));
                if (isCancelled()) return null;
            }
            this._scoreCandidate(candidates[i], context, scored, eliminated);
        }
        return this._rankScored(scored, eliminated, context, candidates.length);
    },

    /**
     * The night's figures every candidate is scored against
     */
    _prepareScoring(session) {
        const { location, minAltitude, duskJD, sessionStartJD, sessionEndJD } = session;
        const sessionMidJD = (sessionStartJD + sessionEndJD) / 2;
        const sessionDurationJD = sessionEndJD - sessionStartJD;

        // The night's moon illumination, sampled as every other view samples it
        // (the session runs to dawn but may start after dusk)
        const hazeReach = getMoonHazeReach(getNightMoonPhase(duskJD, sessionEndJD).illumination);

        // Moon samples on a session-anchored grid, made once for every
        // candidate (Issue #215); each candidate uses those in its own window
        const moonSamples = getMoonSamples(sessionStartJD, sessionEndJD, APP_CONFIG.OPTIMIZER_MOON_STEP_MINUTES / 1440,
            location.latitude, location.longitude, location.elevation);

        return { location, minAltitude, sessionStartJD, sessionEndJD, sessionMidJD, sessionDurationJD, hazeReach, moonSamples };
    },

    /**
     * Score one candidate, adding it to scored or eliminated
     */
    _scoreCandidate(candidate, context, scored, eliminated) {
        const { location, minAltitude, sessionStartJD, sessionEndJD, sessionMidJD, sessionDurationJD, hazeReach, moonSamples } = context;
        // Every stretch above minimum altitude and the horizon in the
        // session, from one pass (Issue #315). The window is the longest;
        // the others are only shown on the card, not scored (Issues #251, #380)
        const stretches = scanVisibility(
            sessionStartJD, sessionEndJD,
            candidate.ra, candidate.dec,
            location.latitude, location.longitude,
            minAltitude, location.horizon
        );

        // Hard elimination: check if target is visible at all during session
        if (stretches.length === 0) {
            eliminated.push({ ...candidate, eliminationReason: 'Never rises above minimum altitude and horizon' });
            return;
        }

        const longest = stretches.reduce((best, s) => (s.endJD - s.startJD > best.endJD - best.startJD ? s : best));
        const otherStretches = stretches.filter(s => s !== longest);
        const windowStartJD = longest.startJD;
        const windowEndJD   = longest.endJD;
        const windowHours   = (windowEndJD - windowStartJD) * 24;

        // Hard elimination: too short a qualifying window
        if (windowHours < APP_CONFIG.OPTIMIZER_MIN_WINDOW_HOURS) {
            eliminated.push({ ...candidate, eliminationReason: 'Window too short' });
            return;
        }

        // Transit time (used for centering score only)
        const transitJD = findTargetTransit(
            sessionStartJD, sessionEndJD,
            candidate.ra,
            location.longitude
        );

        // The exact peak in the window (Issue #428)
        const peak = getPeakAltitude(windowStartJD, windowEndJD, candidate.ra, candidate.dec,
            location.latitude, location.longitude);
        const peakAltitude = peak.altitude;
        const peakJD = peak.jd;

        // Time-weighted moon score across target's visible window: a
        // Moon-down sample scores 1, a Moon-up one its separation as a
        // share of the Moon's haze reach, the Daily Visibility dial's
        // model, so a far target scores well under a full Moon and a
        // thin crescent costs nothing (Issue #381)
        let moonScoreSamples = 0;
        let moonScoreSum = 0;
        for (const m of moonSamples) {
            if (m.jd < windowStartJD || m.jd > windowEndJD) continue;
            if (m.up) {
                const sep = getAngularSeparation(candidate.ra, candidate.dec, m.ra, m.dec);
                moonScoreSum += hazeReach > 0 ? Math.min(1, sep / hazeReach) : 1;
            } else {
                moonScoreSum += 1;
            }
            moonScoreSamples++;
        }

        const moonScore = (moonScoreSamples > 0 ? moonScoreSum / moonScoreSamples : 1.0) * 100;

        // --- Score each component 0-100 ---

        // Window duration: the minimum = 0, the full window or longer = 100
        const minHours = APP_CONFIG.OPTIMIZER_MIN_WINDOW_HOURS;
        const windowScore = Math.min(100, ((windowHours - minHours) / (APP_CONFIG.OPTIMIZER_FULL_WINDOW_HOURS - minHours)) * 100);

        // Peak altitude: minAltitude = 0, the zenith = 100
        const altitudeScore = Math.max(0, Math.min(100,
            ((peakAltitude - minAltitude) / (90 - minAltitude)) * 100
        ));

        // Transit centering: transit at session midpoint = 100, at edge = 0
        let centeringScore = 0;
        if (transitJD) {
            const distFromMid = Math.abs(transitJD - sessionMidJD);
            const maxDist = sessionDurationJD / 2;
            centeringScore = Math.max(0, (1 - distFromMid / maxDist) * 100);
        }

        // Composite weighted score
        const weights = APP_CONFIG.OPTIMIZER_WEIGHTS;
        const compositeScore = (
            windowScore      * weights.windowDuration   +
                altitudeScore    * weights.peakAltitude      +
                centeringScore   * weights.transitCentering  +
                moonScore        * weights.moonSeparation
        );

        scored.push({
            ...candidate,
            windowStartJD,
            windowEndJD,
            windowHours,
            peakAltitude,
            peakJD,
            transitJD,
            otherStretches,
            scores: {
                window:    Math.round(windowScore),
                altitude:  Math.round(altitudeScore),
                centering: Math.round(centeringScore),
                moon:      Math.round(moonScore),
                composite: Math.round(compositeScore)
            }
        });
    },

    /**
     * The top N scored, best first, with the elimination tally and each
     * kept card's Moon figure and altitude grid
     */
    _rankScored(scored, eliminated, context, totalEvaluated) {
        const { location, sessionStartJD, sessionDurationJD } = context;
        // Sort by composite score descending
        scored.sort((a, b) => b.scores.composite - a.scores.composite);

        // Tally elimination reasons
        const eliminationCounts = {};
        for (const e of eliminated) {
            eliminationCounts[e.eliminationReason] = (eliminationCounts[e.eliminationReason] ?? 0) + 1;
        }

        // Return top N candidates for combination generation
        const topN = APP_CONFIG.TOP_RANKED_TARGETS;
        const topScored = scored.slice(0, topN);
        // Each kept target's altitude through the session, for handing the
        // night out among a combination's members (Issue #383), and its Moon
        const stepJD = APP_CONFIG.OPTIMIZER_COMBO_STEP_MINUTES / 1440;
        const steps = Math.ceil(sessionDurationJD / stepJD);
        for (const c of topScored) {
            // The card's Moon figure: the closest approach in the window, as
            // the Imaging Log and Yearly find it (Issue #428); only for the
            // cards shown, as it isn't scored (Issue #405)
            c.moonSeparation = getMinMoonSeparation(c.windowStartJD, c.windowEndJD, c.ra, c.dec,
                location.latitude, location.longitude, -90);
            const altitudes = new Array(steps);
            for (let k = 0; k < steps; k++) {
                altitudes[k] = getAltitude(sessionStartJD + (k + 0.5) * stepJD, c.ra, c.dec, location.latitude, location.longitude);
            }
            c.altitudeGrid = { startJD: sessionStartJD, stepJD, altitudes };
        }
        const belowCutoff = scored.length - topScored.length;
        if (belowCutoff > 0) {
            eliminationCounts['below top ' + topN] = belowCutoff;
        }
        // Returned beside the array, since a copy of it would lose them (Issue #427)
        return { scored: topScored, eliminationCounts, totalEvaluated };
    },

    /**
     * Hand each slice of the night to the combo member best placed then
     * (Issue #383): of the members whose windows cover the slice, the
     * highest, as the Sequence Planner would image it; on a tie, the one
     * with the higher composite. A member's usable hours are the slices it
     * wins, so members that hand the night over each get their part, and
     * two members up at the same hours get no more than one alone.
     * Slices end at every member's window edges and at the altitude grid's
     * steps; each grid step's altitude is taken at its middle.
     * @param {Array} targets - combo members, from scoreCandidates (each
     *     with windowStartJD/windowEndJD, scores and altitudeGrid)
     * @returns {Array} usable hours, same order/length as targets
     */
    _computeUsableHours(targets) {
        const { startJD, stepJD } = targets[0].altitudeGrid;
        const edges = targets.flatMap(t => [t.windowStartJD, t.windowEndJD]);
        const first = Math.min(...edges);
        const last = Math.max(...edges);
        const points = new Set(edges);
        for (let k = Math.ceil((first - startJD) / stepJD); startJD + k * stepJD < last; k++) {
            if (startJD + k * stepJD > first) points.add(startJD + k * stepJD);
        }
        const sorted = Array.from(points).sort((x, y) => x - y);

        const usable = targets.map(() => 0);
        for (let i = 0; i < sorted.length - 1; i++) {
            const segStart = sorted[i];
            const segEnd = sorted[i + 1];
            const step = Math.floor(((segStart + segEnd) / 2 - startJD) / stepJD);
            let best = -1;
            targets.forEach((t, idx) => {
                if (t.windowStartJD > segStart || t.windowEndJD < segEnd) return;
                if (best < 0) { best = idx; return; }
                const altitude = t.altitudeGrid.altitudes[step];
                const bestAltitude = targets[best].altitudeGrid.altitudes[step];
                if (altitude > bestAltitude ||
                    (altitude === bestAltitude && t.scores.composite > targets[best].scores.composite)) {
                    best = idx;
                }
            });
            if (best >= 0) usable[best] += (segEnd - segStart) * 24;
        }
        return usable;
    },

    /** Σ composite × usable hours over a combo's members */
    _comboScore(targets) {
        return this._computeUsableHours(targets)
            .reduce((sum, hours, i) => sum + targets[i].scores.composite * hours, 0);
    },

    /**
     * Rank solo targets, pairs and triplets by the sum of each member's
     * composite times its usable hours (Issue #383): a solo, a pair and a
     * triplet that use the night equally well score the same, so the three
     * lists compare
     * @param {Array} scoredCandidates - from scoreCandidates
     * @returns {Object} { singles, pairs, triplets }, the best of each
     */
    generateCombinations(scoredCandidates) {
        const combos = [];

        // Size 1: each target as a solo combination, its whole window
        for (let i = 0; i < scoredCandidates.length; i++) {
            const a = scoredCandidates[i];
            combos.push({
                targets: [a],
                comboScore: this._comboScore([a])
            });
        }

        // Size 2: all pairs
        for (let i = 0; i < scoredCandidates.length; i++) {
            for (let j = i + 1; j < scoredCandidates.length; j++) {
                const a = scoredCandidates[i];
                const b = scoredCandidates[j];
                combos.push({ targets: [a, b], comboScore: this._comboScore([a, b]) });
            }
        }

        // Size 3: all triplets
        for (let i = 0; i < scoredCandidates.length; i++) {
            for (let j = i + 1; j < scoredCandidates.length; j++) {
                for (let k = j + 1; k < scoredCandidates.length; k++) {
                    const a = scoredCandidates[i];
                    const b = scoredCandidates[j];
                    const c = scoredCandidates[k];
                    combos.push({ targets: [a, b, c], comboScore: this._comboScore([a, b, c]) });
                }
            }
        }

        // Split by size, sort each group, return top results per group
        const best = size => combos.filter(c => c.targets.length === size)
            .sort((a, b) => b.comboScore - a.comboScore).slice(0, APP_CONFIG.OPTIMIZER_COMBINATIONS_PER_SIZE);
        const singles = best(1);
        const pairs = best(2);
        const triplets = best(3);

        return { singles, pairs, triplets };
    },

    // The source's targets as it holds them
    _sourceTargets(source) {
        if (source === 'todo') return ToDoManager.getToDoTargets();
        if (source === 'filter') return OptimizerView.filterTargetsPool ?? [];
        return [];
    },

    /**
     * How many of the source's targets the candidate pool leaves out as
     * having no fixed position (Issue #464)
     * @param {string} source - 'todo' or 'filter'
     * @returns {number}
     */
    countNoFixedPosition(source) {
        return this._sourceTargets(source).filter(t => !hasFixedPosition(t)).length;
    },

    /**
     * Assemble candidate pool from selected source
     * @param {string} source - 'todo' or 'filter'
     * @returns {Array} Normalized candidate array
     */
    assembleCandidatePool(source) {
        const rawTargets = this._sourceTargets(source);

        // Normalize to consistent candidate format, leaving out targets with
        // no fixed position to score (Issue #374)
        return rawTargets.filter(hasFixedPosition).map(target => ({
            id:         target.object,
            name:       target.object,
            common:     target.common ?? '',
            type:       target.type ?? '',
            ra:         target.ra,
            dec:        target.dec,
            sizeMin:    target.size_min ?? null,  // arcmin
            sizeMax:    target.size_max ?? null,  // arcmin
        }));
    }

};
