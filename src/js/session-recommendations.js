/**
 * session-recommendations.js
 * Turns a night's FusedSession + raw parser data into Recommendation[]
 * (design doc §8): four groups (Astryx settings, ASIAir config, PHD2
 * config, Process/hardware), each entry carrying observed, recommended,
 * evidence, confidence, and expected impact — including "no change
 * needed" recommendations, which are still produced, not omitted.
 *
 * Two groups' example items are deliberately NOT implemented here, per
 * direct instruction: cable routing and flat exposure. AF Interval and
 * Frames per Dither have no *configured* value in either log, only
 * trigger/outcome per event — buildDitherSettleTimeoutInfo and
 * buildFramesPerDitherInfo below infer effective (not configured) values
 * for the same underlying settings, shown as information rather than a
 * recommendation. Flip Pause and Flip Offset are handled outside this
 * file's Recommendation model entirely — see buildMeridianVerification.
 */

const SessionRecommendations = {

    // -------------------------------------------------------------------------
    // Entry point
    // -------------------------------------------------------------------------

    build(fs, context) {
        if (!fs || fs.kind !== 'science') return [];
        const recs = [];
        recs.push(...this._buildAstryxSettings(fs, context));
        recs.push(...this._buildAsiairConfig(fs, context));
        recs.push(...this._buildPhd2Config(fs, context));
        recs.push(...this._buildProcessHardware(fs, context));
        return recs;
    },

    _makeRec({ group, setting, observed, recommended, changeNeeded, evidence, confidence, expectedImpact }) {
        return { group, setting, observed, recommended, changeNeeded, evidence, confidence, expectedImpact };
    },

    // -------------------------------------------------------------------------
    // Group 1 — Astryx settings (measured performance, or copied for the
    // one hybrid item)
    // -------------------------------------------------------------------------

    // Sub Gap, Dither Duration: computed from CLEAN BLOCKS ONLY, per the
    // design doc's own rule — a sample is only used if every sub involved
    // has tier === 'clean' (fusion's own tiering already encodes "not
    // aborted, settled, no guide failures, RMS within normal band," so
    // it's the right existing signal to gate on rather than re-deriving a
    // separate cleanliness check). AF/Cal/Flip Duration are direct event-
    // duration measurements, gated by their own outcome === success
    // already, not by surrounding sub tier — those aren't "from a block"
    // the way sub-gap/dither timing is.
    _buildAstryxSettings(fs, context) {
        const recs = [];
        if (!context || !context.asiairParsed) return recs;
        const asiairParsed = context.asiairParsed;

        recs.push(this._subGapRec(fs, asiairParsed, context.learned));
        recs.push(this._ditherDurationRec(fs, asiairParsed, context.learned));
        recs.push(this._afDurationRec(asiairParsed));
        recs.push(this._calDurationRec(asiairParsed));
        recs.push(this._flipDurationRec(asiairParsed));

        return recs.filter(Boolean);
    },

    // Measured by AsiairLogParser.measureSubGap, the same calculation the
    // learned value uses, kept to pairs of clean-tier subs here (issue #281).
    _subGapRec(fs, asiairParsed, learned) {
        // By sequenceNo: image numbers restart in each run (Issue #321)
        const tierBySeq = new Map(fs.subs.map(s => [s.sequenceNo, s.tier]));
        const subGap = AsiairLogParser.measureSubGap(asiairParsed.runs,
            sub => tierBySeq.get(sub.sequenceNo) === 'clean');
        const stored = SettingsManager.getLearnedSubGapS();
        if (!subGap) {
            return this._makeRec({
                group: 'behavior', setting: 'Sub Gap',
                observed: 'no clean-block samples this session', recommended: this._learnedValueText(asiairParsed, 'subGap', learned), changeNeeded: false,
                evidence: 'Every consecutive sub pair this session involved at least one non-clean sub.',
                confidence: 'measured', expectedImpact: 'none',
            });
        }

        const { meanS: mean, n } = subGap;
        const note = subGap.ditherEverySub
            ? 'clean blocks, dither-every-sub — isolated by subtracting mean dither duration'
            : 'clean blocks, no dither between';
        const changeNeeded = stored != null && Math.abs(mean - stored) > APP_CONFIG.LOG_ANALYSIS.SUB_GAP_CHANGE_S;
        return this._makeRec({
            group: 'behavior', setting: 'Sub Gap',
            observed: `${mean.toFixed(1)}s (n=${n}, ${note})`,
            recommended: this._learnedValueText(asiairParsed, 'subGap', learned),
            changeNeeded,
            evidence: `Mean sub-to-sub gap from clean blocks only, ${n} sample(s) (${note}).`,
            confidence: 'measured',
            expectedImpact: changeNeeded ? 'Sequence-plan time estimates for this rig drift by roughly the difference per sub, compounding over a full night.' : 'none — stored value already tracks this session\'s behavior',
        });
    },

    _ditherDurationRec(fs, asiairParsed, learned) {
        const samples = [];
        for (const run of asiairParsed.runs.filter(r => r.kind === 'light')) {
            const dithers = run.events.filter(e => e.type === 'dither' && e.outcome === 'done' && e.durationS != null);
            const runSubs = fs.subs.filter(s => s.target === run.target).sort((a, b) => a.sequenceNo - b.sequenceNo);
            for (const d of dithers) {
                // affectedImg is only populated for non-'done' outcomes
                // (asiair-log-parser.js) — for a clean dither, identify the
                // following sub by time proximity instead: the earliest sub
                // starting at or after the dither's settle end.
                const next = runSubs.find(s => s.startedAt && s.startedAt.getTime() >= d.end.getTime());
                if (next && next.tier === 'clean') samples.push(d.durationS);
            }
        }
        if (samples.length === 0) {
            return this._makeRec({
                group: 'behavior', setting: 'Dither Duration',
                observed: 'no clean-block samples this session', recommended: this._learnedValueText(asiairParsed, 'dither', learned), changeNeeded: false,
                evidence: 'No dither this session both settled cleanly and was immediately followed by a clean sub.',
                confidence: 'measured', expectedImpact: 'none',
            });
        }
        const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
        const stored = SettingsManager.getLearnedDitherDurationS();
        const changeNeeded = stored != null && Math.abs(mean - stored) > APP_CONFIG.LOG_ANALYSIS.DITHER_DURATION_CHANGE_S;
        return this._makeRec({
            group: 'behavior', setting: 'Dither Duration',
            observed: `${mean.toFixed(1)}s (n=${samples.length}, clean blocks only)`,
            recommended: this._learnedValueText(asiairParsed, 'dither', learned),
            changeNeeded,
            evidence: `Mean settle duration of dithers that both completed 'done' and were followed by a clean sub, ${samples.length} sample(s).`,
            confidence: 'measured',
            expectedImpact: changeNeeded ? 'Sequence-plan time estimates drift by roughly the difference per dither.' : 'none — stored value already tracks this session\'s behavior',
        });
    },

    // The stored average, what it was before this log, and this log's
    // figure that went into it (issues #294, #295). That figure is
    // measured over all light subs (AsiairLogParser.measureSubGap, applied
    // by updateLearnedValues), so it can differ slightly from the
    // clean-tier figure in the Observed column. learned is what
    // updateLearnedValues returned; without it, only the stored value shows.
    _learnedValueText(asiairParsed, which, learned) {
        const r = asiairParsed.recommendations;
        const subGap = which === 'subGap';
        const fmt = seconds => `${seconds.toFixed(APP_CONFIG.ASIAIR_LEARNED_DECIMALS)}s`;
        const stored = subGap ? SettingsManager.getLearnedSubGapS() : SettingsManager.getLearnedDitherDurationS();
        const applied = subGap ? r.observedSubGapS : r.observedDitherDurationS;
        const count = subGap ? r.subGapSampleCount : r.ditherSampleCount;
        const met = subGap ? r.subGapMeetsMinSamples : r.ditherMeetsMinSamples;
        const change = subGap ? learned?.subGap : learned?.dither;
        const windowNights = APP_CONFIG.ASIAIR_LEARNED_WINDOW_NIGHTS;
        if (learned?.alreadyLearned) return `${fmt(stored)} (this log is already in the average)`;
        if (!met) return `${fmt(stored)} (not updated: ${count} clean sample${count === 1 ? '' : 's'}, minimum ${APP_CONFIG.ASIAIR_MIN_CLEAN_SAMPLES})`;
        if (!change) return fmt(stored);
        if (!change.inWindow) return `${fmt(stored)} (this log's ${fmt(applied)} is older than the last ${windowNights} nights)`;
        const nights = change.nights === windowNights
            ? `the last ${windowNights} nights`
            : `${change.nights} night${change.nights === 1 ? '' : 's'}`;
        return `${fmt(change.to)} (was ${fmt(change.from)}; this log's ${fmt(applied)} included, average of ${nights})`;
    },

    _afDurationRec(asiairParsed) {
        const afEvents = asiairParsed.runs.filter(r => r.kind === 'light')
            .flatMap(r => r.events).filter(e => e.type === 'autofocus' && e.outcome === 'success' && e.durationS != null);
        if (afEvents.length === 0) return null;
        const mean = afEvents.reduce((s, e) => s + e.durationS, 0) / afEvents.length;
        return this._makeRec({
            group: 'sequencePlanning', setting: 'AF Duration',
            observed: `${(mean / 60).toFixed(2)}m avg (n=${afEvents.length})`,
            recommended: `${Math.ceil(mean / 60)}m`,
            changeNeeded: false,
            evidence: `Mean duration of ${afEvents.length} successful AF event(s) this session, including guide re-select and settle.`,
            confidence: 'measured',
            expectedImpact: 'Sequence-plan AF time budget for this session.',
        });
    },

    _calDurationRec(asiairParsed) {
        const calEvents = asiairParsed.runs.filter(r => r.kind === 'light')
            .flatMap(r => r.events).filter(e => e.type === 'guide_calibration' && e.outcome === 'done' && e.durationS != null);
        if (calEvents.length === 0) return null;
        const mean = calEvents.reduce((s, e) => s + e.durationS, 0) / calEvents.length;
        return this._makeRec({
            group: 'sequencePlanning', setting: 'Guide Calibration Duration',
            observed: `${(mean / 60).toFixed(2)}m avg (n=${calEvents.length})`,
            recommended: `${Math.ceil(mean / 60)}m`,
            changeNeeded: false,
            evidence: `Mean duration of ${calEvents.length} successful calibration(s) this session, including settle.`,
            confidence: 'measured',
            expectedImpact: 'Sequence-plan calibration time budget for this session.',
        });
    },

    _flipDurationRec(asiairParsed) {
        const flips = asiairParsed.runs.filter(r => r.kind === 'light')
            .flatMap(r => r.events).filter(e => e.type === 'meridian_flip' && e.outcome === 'succeeded' && e.flipStartedAt && e.flipEndedAt);
        if (flips.length === 0) return null;
        const durations = flips.map(f => (f.flipEndedAt.getTime() - f.flipStartedAt.getTime()) / 1000);
        const mean = durations.reduce((s, v) => s + v, 0) / durations.length;
        return this._makeRec({
            group: 'sequencePlanning', setting: 'Flip Duration',
            observed: `${(mean / 60).toFixed(2)}m avg (n=${flips.length})`,
            recommended: `${Math.ceil(mean / 60)}m`,
            changeNeeded: false,
            evidence: `Mean duration of ${flips.length} successful meridian flip(s) this session (flip start to end, not including the pre-flip pause).`,
            confidence: 'measured',
            expectedImpact: 'Sequence-plan flip time budget for this session.',
        });
    },

    // #244: derived properly. configuredWaitS (the log's "Wait Xmin Ys to
    // Meridian Flip") spans Begin-line-to-GOTO, i.e. Flip Pause + Flip
    // Offset COMBINED (confirmed against Stan's own ASIAir timeline
    // writeup — pauseStartedAt is the Stop-Tracking moment T−X,
    // flipStartedAt is the GOTO moment T+Y). Real transit time T, computed
    // via astro-core/astro-target against the night's matched imaging-log
    // location (utilities-view.js), lets X and Y fall out independently:
    //   X (Flip Pause)  = T − pauseStartedAt
    //   Y (Flip Offset) = flipStartedAt − T
    // Falls back to the old copied-and-labeled-as-combined behavior when
    // no location is available for the night (context.location null).
    _meridianFlipsWithRuns(asiairParsed) {
        const results = [];
        for (const run of asiairParsed.runs.filter(r => r.kind === 'light')) {
            for (const event of run.events) {
                if (event.type === 'meridian_flip' && event.configuredWaitS != null) {
                    results.push({ event, run });
                }
            }
        }
        return results;
    },

    // Returns { transitMs, xS, yS } or null if the transit can't be
    // computed (missing location/coords/timestamps, or astro-core/
    // astro-target not loaded). Search window is ±6h around the
    // stop-tracking event — RA doesn't move enough in a night to need
    // wider, and this keeps findTargetTransit's scan cheap.
    _deriveMeridianTiming(event, run, location) {
        if (!location || location.longitude == null) return null;
        if (!run.coords || run.coords.raHours == null) return null;
        if (!event.pauseStartedAt || !event.flipStartedAt) return null;
        if (typeof findTargetTransit !== 'function' || typeof dateToJD !== 'function' || typeof jdToDate !== 'function') return null;

        // The log's times are wall clock at the location (Issue #303), on
        // the evening's clock across a clock change (Issue #397)
        const pauseMs = AsiairLogParser.toInstant(event.pauseStartedAt, location).getTime();
        const flipMs = AsiairLogParser.toInstant(event.flipStartedAt, location).getTime();
        const centerJD = dateToJD(new Date(pauseMs));
        const windowDays = 6 / 24;
        const transitJD = findTargetTransit(centerJD - windowDays, centerJD + windowDays,
            run.coords.raHours, location.longitude);
        if (transitJD == null) return null;

        const transitMs = jdToDate(transitJD).getTime();
        return {
            transitMs,
            xS: (transitMs - pauseMs) / 1000,
            yS: (flipMs - transitMs) / 1000,
        };
    },

    _fmtMinSec(s) {
        const sign = s < 0 ? '-' : '';
        const abs = Math.round(Math.abs(s));
        return `${sign}${Math.floor(abs / 60)}m${abs % 60}s`;
    },

    // #245: Flip Pause/Offset are fixed ASIAir dial settings, not
    // conditions that vary night to night — there's nothing to
    // "recommend" (Stan: these can't really be derived/changed based on
    // logs, only verified). Moved out of Recommendations into a plain
    // verification table for Data Quality — see buildMeridianVerification
    // below. Kept as a public method (not prefixed _) since
    // session-report-view.js calls it directly, bypassing build()'s
    // four-group Recommendation shape entirely.
    //
    // pauseStartedAt is the "Stop Tracking" line, right after the last sub
    // ends (flipStartedAt − pauseStartedAt reproduces configuredWaitS).
    // ASIAir stops early when the next sub wouldn't finish before the pause
    // point (transit − Flip Pause), so T−X can include a sub-fit wait on top
    // of the Flip Pause: 2026-09-06 stopped 4m44s early with 300 s subs.
    // That wait gets its own row (_subFitWaitS) instead of showing up as a
    // Flip Pause delta. Issue #276.
    buildMeridianVerification(context) {
        const timing = this._meridianVerificationTiming(context);
        if (!timing) return [];
        const { derived, pauseSettingS, offsetSettingS, subFitWaitS } = timing;
        const rows = [];

        if (Number.isFinite(derived.xS)) {
            const pauseS = derived.xS - (subFitWaitS ?? 0);
            rows.push({
                setting: 'Flip Pause',
                observed: this._fmtMinSec(pauseS),
                astryxSetting: this._fmtMinSec(pauseSettingS),
                delta: this._fmtMinSec(pauseS - pauseSettingS),
            });
        }
        if (subFitWaitS != null) {
            rows.push({
                setting: 'Wait for a sub',
                observed: this._fmtMinSec(subFitWaitS),
                astryxSetting: '—',
                delta: '—',
            });
        }
        if (Number.isFinite(derived.yS)) {
            rows.push({
                setting: 'Flip Offset',
                observed: this._fmtMinSec(derived.yS),
                astryxSetting: this._fmtMinSec(offsetSettingS),
                delta: this._fmtMinSec(derived.yS - offsetSettingS),
            });
        }
        return rows;
    },

    // The first flip's derived timing plus the settings it's checked
    // against, or null when the transit can't be worked out.
    _meridianVerificationTiming(context) {
        if (!context || !context.asiairParsed) return null;
        const flips = this._meridianFlipsWithRuns(context.asiairParsed);
        if (flips.length === 0) return null;
        const { event, run } = flips[0];
        const derived = this._deriveMeridianTiming(event, run, context.location);
        if (!derived) return null;

        const pauseSettingS = SettingsManager.getSetting('seqPlanMeridianFlipPause', APP_CONFIG.SEQ_PLAN_DEFAULT_FLIP_PAUSE_MINUTES) * 60;
        const offsetSettingS = (SettingsManager.getSetting('seqPlanMeridianFlipOffset', APP_CONFIG.SEQ_PLAN_DEFAULT_FLIP_OFFSET_MINUTES)) * 60;
        const subExposureS = this._lastSubExposureS(run, event.pauseStartedAt);
        return { derived, subExposureS, pauseSettingS, offsetSettingS, subFitWaitS: this._subFitWaitS(derived, subExposureS, pauseSettingS) };
    },

    // Exposure of the run's last sub to start before `at`, or null. A run can
    // change exposure partway (issue #281), so the run's first exposure
    // isn't necessarily the one that was being taken.
    _lastSubExposureS(run, at) {
        if (!at) return null;
        const before = run.blocks.flatMap(b => b.subs).filter(s => s.startedAt && s.startedAt < at);
        return before.length > 0 ? before[before.length - 1].exposureS : null;
    },

    // Time between the last sub's end and the Flip Pause starting, when it's
    // shorter than one sub (the next sub wouldn't have fit); null otherwise,
    // including when ASIAir's Flip Pause doesn't match the Astryx setting.
    _subFitWaitS(derived, subExposureS, pauseSettingS) {
        if (!Number.isFinite(derived.xS) || !subExposureS) return null;
        const waitS = derived.xS - pauseSettingS;
        return waitS > 0 && waitS < subExposureS ? waitS : null;
    },

    // Explains the 'Wait for a sub' row, or '' when there isn't one.
    meridianSubFitWaitText(context) {
        const timing = this._meridianVerificationTiming(context);
        if (!timing || timing.subFitWaitS == null) return '';
        return `Wait for a sub: imaging stopped ${this._fmtMinSec(timing.subFitWaitS)} before the Flip Pause began, ` +
            `because another ${timing.subExposureS} s sub wouldn't have finished in time. ` +
            'This wait depends on where the subs happen to end, so it changes from flip to flip.';
    },

    // Why a night with a flip has no verification table, or '' when the
    // table is shown or there was no flip.
    meridianVerificationMissingText(context) {
        if (!context || !context.asiairParsed) return '';
        if (this._meridianFlipsWithRuns(context.asiairParsed).length === 0) return '';
        if (this.buildMeridianVerification(context).length > 0) return '';
        return context.location
            ? 'Meridian Flip Verification: the target\'s transit time could not be worked out for this flip.'
            : 'Meridian Flip Verification needs the night\'s location: add this night to the Imaging Log with its location.';
    },

    // #246: informational only, not a Recommendation — Stan's explicit
    // call ("not ready to use as a recommendation, but good information to
    // know"). Every observed `Settle Timeout` in the corpus landed at
    // exactly the same duration per night (threshold-calibration.md §2:
    // 63s = 60s configured timeout + ~3s reporting overhead), so this
    // just surfaces that consistency check for the night in hand — it
    // doesn't compare against anything stored in Astryx, since there's no
    // Astryx setting for ASIAir's own dither-settle-timeout dial.
    buildDitherSettleTimeoutInfo(context) {
        if (!context || !context.asiairParsed) return null;
        const timeouts = [];
        for (const run of context.asiairParsed.runs.filter(r => r.kind === 'light')) {
            for (const event of run.events) {
                if (event.type === 'dither' && event.outcome === 'timeout' && event.durationS != null) {
                    timeouts.push(Math.round(event.durationS));
                }
            }
        }
        if (timeouts.length === 0) return null;
        const unique = [...new Set(timeouts)].sort((a, b) => a - b);
        return {
            count: timeouts.length,
            consistent: unique.length === 1,
            text: unique.length === 1
                ? `~${unique[0]}s, consistent across ${timeouts.length} timeout event${timeouts.length > 1 ? 's' : ''} this night`
                : `varies (${unique.join('s, ')}s) across ${timeouts.length} timeout events this night`,
        };
    },

    // #246: informational only, same reasoning as the settle-timeout note
    // above. ASIAir never logs the *configured* frames-per-dither value
    // directly (only per-dither trigger events), but the *effective*
    // spacing is countable: subs whose startedAt falls between one dither
    // and the next. Dithers don't split ImagingBlocks (asiair-log-parser.js
    // _extractImagingBlocks continues collecting subs straight through a
    // dither), so this counts against raw sub timestamps per run, not
    // block boundaries. The very first interval (subs before the run's
    // first dither) is included, which can understate/overstate cadence
    // slightly if the run starts mid-sequence — acceptable for an
    // informational figure, not precise enough to recommend a change from.
    buildFramesPerDitherInfo(context) {
        if (!context || !context.asiairParsed) return null;
        const counts = [];
        for (const run of context.asiairParsed.runs.filter(r => r.kind === 'light')) {
            const subs = run.blocks.flatMap(b => b.subs).filter(s => !s.aborted).sort((a, b) => a.startedAt - b.startedAt);
            // Dither events carry start, not startedAt (Issue #320)
            const dithers = run.events.filter(e => e.type === 'dither' && e.start).sort((a, b) => a.start - b.start);
            if (subs.length === 0 || dithers.length === 0) continue;

            let cursor = 0;
            for (const dither of dithers) {
                let n = 0;
                while (cursor < subs.length && subs[cursor].startedAt < dither.start) {
                    n++;
                    cursor++;
                }
                if (n > 0) counts.push(n);
            }
        }
        if (counts.length === 0) return null;
        const unique = [...new Set(counts)].sort((a, b) => a - b);
        return {
            count: counts.length,
            consistent: unique.length === 1,
            text: unique.length === 1
                ? `${unique[0]} sub(s) between dithers, consistent across ${counts.length} interval${counts.length > 1 ? 's' : ''} this night`
                : `varies (${unique.join(', ')} subs) across ${counts.length} intervals this night`,
        };
    },

    // -------------------------------------------------------------------------
    // Guiding Settings — each guide setting judged against what one night's
    // logs show. Rendered as its own section, not through build()'s groups,
    // because each row carries "what tonight showed" alongside the setting.
    // Guide Stability and settle time come from context (entered on the Log
    // Analysis screen); neither log records them.
    // -------------------------------------------------------------------------

    buildGuidingSettings(context) {
        if (!context || !context.phd2Parsed) return null;
        const phd2 = context.phd2Parsed;
        const eq = phd2.equipment || {};
        const C = APP_CONFIG.GUIDE_SETTINGS_ANALYSIS;
        const stats = this._guideFrameStats(phd2);
        const rows = [];
        const summary = [];

        const calRow = this._calibrationStepRow(phd2.calibrations || [], C, context.learnedCalibration ?? null);
        if (calRow) rows.push(calRow);
        if (stats) {
            rows.push(this._maxDurationRow(stats, C));
            rows.push(this._minMoveRow(eq, stats, C));
            rows.push(this._aggressionRow('RA Aggression', eq.raAggression, stats.persistRa, C));
            rows.push(this._aggressionRow('Dec Aggression', eq.decAggression, stats.persistDec, C));
        }
        // A log with no pixel scale has its RMS in guide pixels (Issue #441)
        const inPixels = eq.pixelScale === null;
        const balance = this._balanceRow(phd2.overall, inPixels, C);
        if (balance) rows.push(balance.row);
        const stabilityRow = this._guideStabilityRow(context, inPixels ? null : phd2.overall, C);
        if (stabilityRow) rows.push(stabilityRow);
        if (eq.exposureMs != null) {
            rows.push({ setting: 'Guide Exposure', yours: `${(eq.exposureMs / 1000).toFixed(1)} s`,
                tonight: '—', assessment: '—', changeNeeded: false, confidence: 'copied' });
        }
        const valid = rows.filter(Boolean);
        if (valid.length === 0) return null;

        if (balance) summary.push(balance.sentence);
        if (stats && stats.resolutionLimited) {
            summary.push('Most of tonight\'s guide error was smaller than the correction threshold, so the guide camera\'s resolution, not the settings, is the main limit on guiding.');
        }
        const changes = valid.filter(r => r.changeNeeded);
        summary.push(changes.length > 0
            ? `Worth a look: ${changes.map(r => r.setting).join(', ')}.`
            : 'No setting changes suggested for tonight.');
        if (changes.some(r => r.confidence === 'inferred')) {
            summary.push('Inferred suggestions are tests: try one for a few nights and compare the reports.');
        }

        return { rows: valid, summary };
    },

    // Settled, error-free frames of every full guide session, per axis:
    // persistence (lag-1 correlation of the error), seeing jitter (frame-to-
    // frame change ÷ √2, in px), share of frames with no pulse, and pulses at
    // the Max RA/Dec duration cap (counted over all frames).
    _guideFrameStats(phd2) {
        const T = APP_CONFIG.PHD2_GUIDE_THRESHOLDS;
        const C = APP_CONFIG.GUIDE_SETTINGS_ANALYSIS;
        const acc = { n: 0, persistRa: 0, persistDec: 0, jitterRa: 0, jitterDec: 0, zeroRa: 0, zeroDec: 0, capHits: 0, allFrames: 0 };
        let maxRaMs = null, maxDecMs = null;

        for (const s of phd2.sessions || []) {
            if (s.frames.length < T.SHORT_SESSION) continue;
            const sEq = s.equipment || {};
            maxRaMs = maxRaMs ?? sEq.maxRaDurationMs;
            maxDecMs = maxDecMs ?? sEq.maxDecDurationMs;
            for (const f of s.frames) {
                acc.allFrames++;
                if ((sEq.maxRaDurationMs != null && f.raDurationMs >= sEq.maxRaDurationMs) ||
                    (sEq.maxDecDurationMs != null && f.decDurationMs >= sEq.maxDecDurationMs)) acc.capHits++;
            }
            const fr = s.frames.filter(f => f.settled && f.error === 0 && Number.isFinite(f.raRaw) && Number.isFinite(f.decRaw));
            if (fr.length < T.SHORT_SESSION) continue;
            const pRa = this._lag1(fr.map(f => f.raRaw));
            const pDec = this._lag1(fr.map(f => f.decRaw));
            if (pRa == null || pDec == null) continue;
            const n = fr.length;
            acc.n += n;
            acc.persistRa += pRa * n;
            acc.persistDec += pDec * n;
            acc.jitterRa += this._jitter(fr.map(f => f.raRaw)) * n;
            acc.jitterDec += this._jitter(fr.map(f => f.decRaw)) * n;
            acc.zeroRa += fr.filter(f => !f.raDurationMs).length;
            acc.zeroDec += fr.filter(f => !f.decDurationMs).length;
        }
        if (acc.n === 0) return null;

        const jitterPx = (acc.jitterRa + acc.jitterDec) / (2 * acc.n);
        const minMove = phd2.equipment && phd2.equipment.raMinMove;
        return {
            frames: acc.n,
            allFrames: acc.allFrames,
            persistRa: acc.persistRa / acc.n,
            persistDec: acc.persistDec / acc.n,
            jitterPx,
            zeroRaPct: 100 * acc.zeroRa / acc.n,
            zeroDecPct: 100 * acc.zeroDec / acc.n,
            capHits: acc.capHits,
            maxRaMs,
            maxDecMs,
            resolutionLimited: minMove != null && jitterPx < minMove && minMove <= Math.min(...C.MIN_MOVE_OPTIONS_PX),
        };
    },

    _lag1(values) {
        if (values.length < 3) return null;
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        let num = 0, den = 0;
        for (let i = 0; i < values.length; i++) {
            const d = values[i] - mean;
            den += d * d;
            if (i < values.length - 1) num += d * (values[i + 1] - mean);
        }
        return den > 0 ? num / den : null;
    },

    _jitter(values) {
        let sum = 0;
        for (let i = 1; i < values.length; i++) sum += (values[i] - values[i - 1]) ** 2;
        return Math.sqrt(sum / (values.length - 1) / 2);
    },

    /**
     * A night's complete calibrations, each with its RA (West) step count
     * and, normalised to Dec 0, the count it would have taken there:
     * RA steps scale as 1 ÷ cos(Dec), so raSteps × cos(Dec) is the same
     * at any target (Issue #508). kMs, that count × the step, stays the
     * same whatever the step too: it changes only with the guide rate,
     * the guide scale or the mount. A calibration too near the pole, or
     * with no Dec, isn't normalised (stepsAtDec0 and kMs null).
     * [{ stepMs, decDeg, raSteps, stepsAtDec0, kMs }]
     */
    calibrationsAtDec0(calibrations, C = APP_CONFIG.GUIDE_SETTINGS_ANALYSIS) {
        return calibrations
            .filter(c => c.outcome === 'complete' && c.stepMs != null)
            .map(c => {
                const raSteps = Math.max(0, ...c.steps.filter(s => s.direction === 'West').map(s => s.step));
                const normalised = c.decDeg != null && Math.abs(c.decDeg) <= C.CAL_NORMALISE_MAX_DEC_DEG;
                const stepsAtDec0 = normalised ? raSteps * Math.cos(degreesToRadians(c.decDeg)) : null;
                return { stepMs: c.stepMs, decDeg: c.decDeg, raSteps, stepsAtDec0, kMs: normalised ? stepsAtDec0 * c.stepMs : null };
            })
            .filter(c => c.raSteps > 0);
    },

    /** The median kMs of a night's normalised calibrations, null with none (Issue #508) */
    nightCalibrationK(calibrations) {
        return SessionFusion._median(this.calibrationsAtDec0(calibrations).filter(c => c.kMs !== null).map(c => c.kMs));
    },

    /** The step that takes about CAL_TARGET_STEPS RA steps at Dec 0 for a kMs, rounded (Issue #508) */
    calibrationStepFor(kMs, C = APP_CONFIG.GUIDE_SETTINGS_ANALYSIS) {
        return Math.round(kMs / C.CAL_TARGET_STEPS / C.CAL_STEP_ROUND_MS) * C.CAL_STEP_ROUND_MS;
    },

    /**
     * The Calibration Step row (Issue #508): the night judged by its RA
     * step counts normalised to Dec 0, whichever targets it calibrated
     * on; with the rig's learned median (learned: { kMs, nights }), a
     * night far from it is flagged, and the suggestion follows the
     * median while the night agrees with it
     */
    _calibrationStepRow(calibrations, C, learned = null) {
        const cals = this.calibrationsAtDec0(calibrations, C);
        if (cals.length === 0) return null;

        const steps = n => Math.round(n);
        const tonight = cals.map(c => {
            if (c.decDeg == null) return String(c.raSteps);
            const dec = Math.round(c.decDeg);
            const atDec0 = c.stepsAtDec0 !== null && dec !== 0 ? ` (≈${steps(c.stepsAtDec0)} at Dec 0°)` : '';
            return `${c.raSteps} at Dec ${dec}°${atDec0}`;
        });
        const row = (assessment, changeNeeded) => ({
            setting: 'Calibration Step',
            yours: [...new Set(cals.map(c => `${c.stepMs} ms`))].join(', '),
            tonight: `RA steps: ${tonight.join(', ')}`,
            assessment, changeNeeded, confidence: 'measured',
        });

        const judged = cals.filter(c => c.kMs !== null);
        if (judged.length === 0) {
            return row(`Can't judge: RA takes many more steps near the pole, so only a calibration below Dec ${C.CAL_NORMALISE_MAX_DEC_DEG}° shows whether the step is right`, false);
        }
        const nightK = SessionFusion._median(judged.map(c => c.kMs));
        const atDec0 = SessionFusion._median(judged.map(c => c.stepsAtDec0));

        // Each step moved the star learned.kMs ÷ nightK times as far as on
        // the rig's other nights. The step itself doesn't change kMs
        if (learned) {
            const farther = learned.kMs / nightK;
            if (farther > C.CAL_LEARNED_CHANGE_FACTOR || farther < 1 / C.CAL_LEARNED_CHANGE_FACTOR) {
                return row(`Each step moved the star about ${farther.toFixed(1)}× as far as on your last ${learned.nights} nights with this guide camera and focal length. That points to a changed guide rate (a halving or doubling most likely), or something slipped or the mount isn't moving as it should`, true);
            }
        }
        const suggested = this.calibrationStepFor(learned ? learned.kMs : nightK, C);
        const usual = learned ? `; your usual is ${suggested} ms over ${learned.nights} nights` : '';
        if (atDec0 < C.CAL_MIN_STEPS) {
            return row(`Too few steps for an accurate calibration: about ${steps(atDec0)} at Dec 0°. Try about ${suggested} ms${usual}`, true);
        }
        if (atDec0 > C.CAL_MAX_STEPS) {
            return row(`More steps than needed: about ${steps(atDec0)} at Dec 0°. About ${suggested} ms would calibrate faster${usual}`, true);
        }
        return row(`Good: about ${steps(atDec0)} steps at Dec 0°, close to PHD2's ~${C.CAL_TARGET_STEPS}-step target; higher targets take more, as 1 ÷ cos(Dec)`, false);
    },

    _maxDurationRow(stats, C) {
        if (stats.maxRaMs == null && stats.maxDecMs == null) return null;
        const yours = stats.maxRaMs === stats.maxDecMs
            ? `${stats.maxRaMs} ms`
            : `RA ${stats.maxRaMs ?? '—'} / Dec ${stats.maxDecMs ?? '—'} ms`;
        const hitPct = 100 * stats.capHits / stats.allFrames;
        const changeNeeded = hitPct > C.MAX_DURATION_HIT_PCT;
        return {
            setting: 'Max RA / Dec Duration', yours,
            tonight: `${stats.capHits} of ${stats.allFrames.toLocaleString()} pulses hit the limit`,
            assessment: changeNeeded
                ? 'Corrections are being cut short; raise it, or check the mount if the hits come in bursts'
                : 'Good: not limiting corrections',
            changeNeeded, confidence: 'measured',
        };
    },

    _minMoveRow(eq, stats, C) {
        const minMove = eq.raMinMove;
        if (minMove == null) return null;
        const lowest = Math.min(...C.MIN_MOVE_OPTIONS_PX);
        const highest = Math.max(...C.MIN_MOVE_OPTIONS_PX);
        const scaleText = eq.pixelScale != null ? ` (${(minMove * eq.pixelScale).toFixed(2)}")` : '';
        const yours = eq.decMinMove != null && eq.decMinMove !== minMove
            ? `RA ${minMove} / Dec ${eq.decMinMove} px`
            : `${minMove} px${scaleText}`;

        let assessment, changeNeeded = false, confidence = 'measured';
        if (stats.jitterPx < minMove && minMove > lowest) {
            assessment = `Small errors go uncorrected; try ${lowest} px`;
            changeNeeded = true;
            confidence = 'inferred';
        } else if (stats.jitterPx < minMove) {
            assessment = 'Good: already ASIAir\'s lowest setting';
        } else if (stats.jitterPx > C.SEEING_CHASE_FACTOR * minMove && minMove < highest) {
            assessment = `Guiding is chasing seeing; try ${highest} px`;
            changeNeeded = true;
            confidence = 'inferred';
        } else {
            assessment = 'Good';
        }
        return {
            setting: 'Corrected Trigger Accuracy', yours,
            tonight: `${Math.round(stats.zeroRaPct)}% of RA and ${Math.round(stats.zeroDecPct)}% of Dec frames needed no correction; seeing jitter ${stats.jitterPx.toFixed(2)} px`,
            assessment, changeNeeded, confidence,
        };
    },

    _aggressionRow(setting, aggressionPct, persistence, C) {
        if (aggressionPct == null) return null;
        let assessment, changeNeeded = false;
        if (persistence > C.PERSISTENCE_HIGH) {
            assessment = `Errors linger from frame to frame, so corrections may lag; try ${Math.min(100, aggressionPct + C.AGGRESSION_STEP_PCT)}%`;
            changeNeeded = true;
        } else if (persistence < C.PERSISTENCE_LOW) {
            assessment = `Errors flip from frame to frame, so corrections overshoot; try ${Math.max(0, aggressionPct - C.AGGRESSION_STEP_PCT)}%`;
            changeNeeded = true;
        } else {
            assessment = 'Good';
        }
        return {
            setting, yours: `${Math.round(aggressionPct)}%`,
            tonight: `Error persistence ${persistence.toFixed(2)}`,
            assessment, changeNeeded, confidence: 'inferred',
        };
    },

    // Settled RA vs Dec RMS for the night. Returns the row plus the summary
    // sentence, so the two can't disagree.
    _balanceRow(overall, inPixels, C) {
        if (!overall || overall.raRms == null || !overall.decRms) return null;
        const ratio = overall.raRms / overall.decRms;
        const tonight = `RA ${Phd2LogParser.fmtRms(overall.raRms, inPixels)}, Dec ${Phd2LogParser.fmtRms(overall.decRms, inPixels)}`;
        const row = { setting: 'RA / Dec Balance', yours: '—', tonight, changeNeeded: false, confidence: 'measured' };
        let sentence;
        if (ratio > C.RA_DEC_BIAS_RATIO) {
            row.assessment = 'RA error is notably larger; check periodic error and RA balance, and see the RA Aggression row';
            row.changeNeeded = true;
            row.confidence = 'inferred';
            sentence = 'RA error was notably larger than Dec, which points to periodic error, RA balance or RA aggression.';
        } else if (ratio < 1 / C.RA_DEC_BIAS_RATIO) {
            row.assessment = 'Dec error is notably larger; check Dec backlash and Dec balance';
            row.changeNeeded = true;
            row.confidence = 'inferred';
            sentence = 'Dec error was notably larger than RA, which usually means Dec backlash or Dec balance.';
        } else {
            row.assessment = 'Good: well balanced';
            sentence = 'RA and Dec errors were well balanced.';
        }
        return { row, sentence };
    },

    _guideStabilityRow(context, overall, C) {
        const arcsec = context.guideStabilityArcsec;
        const holdS = context.guideSettleTimeS;
        if (arcsec == null || !context.asiairParsed) return null;
        const dithers = context.asiairParsed.runs
            .filter(r => r.kind === 'light')
            .flatMap(r => r.events)
            .filter(e => e.type === 'dither' && e.durationS != null);
        const yours = `${arcsec}" for ${holdS} s`;
        if (dithers.length === 0) {
            return { setting: 'Guide Stability', yours, tonight: 'No dithers this session', assessment: '—', changeNeeded: false, confidence: 'measured' };
        }
        const settled = dithers.filter(e => e.outcome === 'done').map(e => e.durationS).sort((a, b) => a - b);
        const timeouts = dithers.filter(e => e.outcome === 'timeout').length;
        const pick = (q) => settled[Math.max(0, Math.ceil(q * settled.length) - 1)];
        const timesText = settled.length > 0
            ? `Dither settle ${Math.round(pick(0.5))} s median, ${Math.round(pick(0.9))} s for 90%; `
            : '';
        const rms = overall && overall.totRms;

        // Suggest only what tonight's RMS supports: the ratio × RMS floor,
        // and only when the setting is under it
        const floor = rms != null
            ? Math.ceil(C.STABILITY_RMS_RATIO_MIN * rms / C.STABILITY_ROUND_ARCSEC) * C.STABILITY_ROUND_ARCSEC
            : null;
        const tryText = floor != null && arcsec < floor
            ? `; try at least ${floor}" (about ${C.STABILITY_RMS_RATIO_MIN} × the RMS)`
            : '';

        let assessment, changeNeeded = false;
        if (timeouts > 0) {
            assessment = `Settling timed out ${timeouts} time${timeouts > 1 ? 's' : ''}; ${arcsec}" may be too tight${rms != null ? ` for tonight's ${rms.toFixed(2)}" guiding` : ''}${tryText}`;
            changeNeeded = true;
        } else if (rms != null && arcsec < C.STABILITY_RMS_RATIO_MIN * rms) {
            assessment = `Tight for tonight's ${rms.toFixed(2)}" guiding; settles may run long${tryText}`;
        } else {
            assessment = 'Good';
        }
        return {
            setting: 'Guide Stability', yours,
            tonight: `${timesText}${timeouts} of ${dithers.length} timed out`,
            assessment, changeNeeded, confidence: 'measured',
        };
    },

    // -------------------------------------------------------------------------
    // Group 2 — ASIAir config (copied, not learned — these are settings
    // ASIAir itself is configured with, echoed here so they're visible
    // alongside everything else rather than needing a separate lookup).
    // -------------------------------------------------------------------------

    // #245: Flip Offset moved to Data Quality (buildMeridianVerification)
    // — see that method's comment. Nothing else populates this group yet
    // (AF Interval/Frames per Dither have no log signal at all — see file
    // header), so it returns empty for now.
    _buildAsiairConfig(fs, context) {
        return [];
    },

    // -------------------------------------------------------------------------
    // Group 3 — PHD2 config (copied, with a recommended delta where a
    // Finding gives a concrete reason to suggest one)
    // -------------------------------------------------------------------------

    // #244: reads phd2Parsed.equipment directly now that _extractEquipment
    // captures searchRegionPx/starMassTolerancePct/aggression/minMove at
    // the top level — the sessions[0] workaround is no longer needed.
    // Minimum move and aggression are judged in buildGuidingSettings
    // rather than echoed here.
    _buildPhd2Config(fs, context) {
        if (!context || !context.phd2Parsed) return [];
        const eq = context.phd2Parsed.equipment || {};
        const recs = [];

        if (eq.searchRegionPx != null) {
            const d1 = fs.findings.filter(f => f.code === 'D1_GUIDE_STAR_SWAP');
            const d15 = fs.findings.filter(f => f.code === 'D15_LOCK_POSITION_EDGE');
            const changeNeeded = d1.length > 0 || d15.length > 0;
            const parts = [];
            if (d1.length > 0) parts.push(`${d1.length} guide-star-swap`);
            if (d15.length > 0) parts.push(`${d15.length} near-edge-lock`);
            recs.push(this._makeRec({
                group: 'phd2', setting: 'Search Region',
                observed: `${eq.searchRegionPx}px`,
                recommended: changeNeeded ? `smaller than ${eq.searchRegionPx}px` : `${eq.searchRegionPx}px (as configured)`,
                changeNeeded,
                evidence: changeNeeded
                    ? `${parts.join(', ')} finding(s) this session — points at the search region being large enough to catch a second star or crowd the sensor edge.`
                    : 'No guide-star-swap or near-edge-lock findings this session at this search region.',
                confidence: changeNeeded ? 'inferred' : 'copied',
                expectedImpact: changeNeeded ? 'Fewer accidental guide-star swaps and edge-lock risk.' : 'none',
            }));
        }

        if (eq.starMassTolerancePct != null) {
            // Star lost because its mass changed (PHD2 error code 6), counted
            // per guide session.
            const massSessions = new Set((context.phd2Parsed.anomalies || [])
                .filter(a => a.type === 'error_code' && a.code === 6)
                .map(a => a.session)).size;
            const changeNeeded = massSessions >= APP_CONFIG.GUIDE_SETTINGS_ANALYSIS.STAR_MASS_CHANGE_SESSIONS;
            recs.push(this._makeRec({
                group: 'phd2', setting: 'Star Mass Tolerance',
                observed: massSessions > 0
                    ? `${eq.starMassTolerancePct}%; star lost to a mass change in ${massSessions} session(s)`
                    : `${eq.starMassTolerancePct}%`,
                recommended: changeNeeded ? `higher than ${eq.starMassTolerancePct}%` : `${eq.starMassTolerancePct}% (as configured)`,
                changeNeeded,
                evidence: changeNeeded
                    ? `PHD2 dropped the guide star because its brightness changed (code 6) in ${massSessions} sessions; a higher tolerance lets it ride through thin cloud or seeing swings.`
                    : 'Read directly from the PHD2 log header.',
                confidence: changeNeeded ? 'inferred' : 'copied',
                expectedImpact: changeNeeded ? 'Fewer lost-star interruptions.' : 'none — informational',
            }));
        }

        return recs;
    },

    // -------------------------------------------------------------------------
    // Group 4 — Process / hardware (inferred from Findings; cable routing
    // and flat exposure deliberately not implemented per direct
    // instruction). Merged into the Guiding Configuration section at
    // render time (Issue #255) — tagged group: 'phd2' below, not a
    // separate group, so it renders in the same table.
    // -------------------------------------------------------------------------

    _buildProcessHardware(fs, context) {
        const recs = [];

        // Guide star selection — ties to D1 (guide-star swap) and D15
        // (lock position near frame edge).
        const d1 = fs.findings.filter(f => f.code === 'D1_GUIDE_STAR_SWAP');
        const d15 = fs.findings.filter(f => f.code === 'D15_LOCK_POSITION_EDGE');
        if (d1.length > 0 || d15.length > 0) {
            const parts = [];
            if (d1.length > 0) parts.push(`${d1.length} guide-star-swap`);
            if (d15.length > 0) parts.push(`${d15.length} near-edge-lock`);
            recs.push(this._makeRec({
                group: 'phd2', setting: 'Guide Star Selection',
                observed: `${parts.join(', ')} finding(s) this session`,
                recommended: 'Prefer a brighter, more isolated guide star further from the sensor edge on future nights with this target/field.',
                changeNeeded: true,
                evidence: 'See Session Timeline (enable "Show all events" on screen) for the individual guide-star-swap/near-edge-lock findings and their positions.',
                confidence: 'inferred',
                expectedImpact: 'Fewer guide-star-swap and edge-lock incidents on similar fields.',
            }));
        }

        // Calibration timing — ties to D10 (star lost during calibration,
        // or an orthogonality outlier).
        const d10 = fs.findings.filter(f => f.code === 'D10_STAR_LOST_DURING_CALIBRATION' || f.code === 'D10_ORTHOGONALITY_OUTLIER');
        if (d10.length > 0) {
            recs.push(this._makeRec({
                group: 'phd2', setting: 'Calibration Timing',
                observed: `${d10.length} calibration finding(s) this session`,
                recommended: 'Calibrate nearer the target\'s declination and away from twilight/low-altitude conditions.',
                changeNeeded: true,
                evidence: 'See Session Timeline (enable "Show all events" on screen) for the individual calibration findings.',
                confidence: 'inferred',
                expectedImpact: 'More reliable calibration rates and orthogonality on future nights.',
            }));
        }

        return recs;
    },

};
