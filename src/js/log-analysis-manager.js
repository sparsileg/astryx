/**
 * log-analysis-manager.js
 * The Log Analysis steps that don't touch the screen, shared by the Log
 * Analysis view and the desktop `analyze-logs` command (issue #293): which
 * kind of log a file is, whether a pair is from the same night, and the
 * fused night with its report context.
 */

const LogAnalysisManager = {
    /**
     * Parse a log, identified by its first line. Returns
     * { kind: 'session' | 'guide', parsed }, or null for a file that's
     * neither. Parsing performs no writes; learning from a Session Log is
     * the caller's deliberate AsiairLogParser.updateLearnedValues() call.
     */
    async parseLog(text) {
        if (AsiairLogParser.isAutorunLog(text)) return { kind: 'session', parsed: await this._parseSessionLog(text) };
        if (Phd2LogParser.isGuideLog(text)) return { kind: 'guide', parsed: Phd2LogParser.parse(text) };
        return null;
    },

    /**
     * A Session Log parsed with its night's location when that location's
     * clock changed during the log, so the change comes from its zone;
     * otherwise the parser looks for a fall-back in the log (Issue #397)
     */
    async _parseSessionLog(text) {
        const parsed = AsiairLogParser.parse(text);
        const { start, end } = parsed.wallClock;
        const location = (await this.nightImagingSession(parsed.date))?.location;
        const site = location ? DataManager.getLocation(location) : null;
        if (!site?.timeZone || !start || !end) return parsed;
        const offset = t => TimeUtils.locationOffsetHours(TimeUtils.wallClockToInstant(t, site), site);
        // A fall-back's step back can put the end before the start
        const lastHour = new Date(Math.max(end.getTime(), start.getTime()) + 3600000);
        return offset(start) === offset(lastHour) ? parsed : AsiairLogParser.parse(text, site);
    },

    /**
     * The Imaging Log session of a log's night ('YYYY-MM-DD'), or undefined
     */
    async nightImagingSession(night) {
        if (!night) return undefined;
        const allSessions = await ImagingLogManager.getAllSessions();
        return allSessions.find(s => s.date === night);
    },

    /**
     * When each log runs: { session: {start, end}, guide: {start, end} }
     * as Dates, or null when either log is missing or has no times to
     * compare. A guide log that's still open ends at its last session's
     * start.
     */
    logTimeRanges(asiairParsed, phd2Parsed) {
        const wallClock = asiairParsed?.wallClock;
        const sessions = phd2Parsed?.sessions ?? [];
        if (!wallClock?.start || !wallClock?.end || sessions.length === 0) return null;
        // On the Session Log's clock, across a clock change (Issue #397)
        const times = AsiairLogParser.guideTimes(sessions);
        const last = times.get(sessions[sessions.length - 1]);
        const guideStart = times.get(sessions[0]).start;
        const guideEnd = last.end ?? last.start;
        if (!guideStart || !guideEnd) return null;
        return {
            session: { start: wallClock.start, end: wallClock.end },
            guide: { start: guideStart, end: guideEnd },
        };
    },

    /**
     * Whether the PHD2 log's guiding overlaps the Session Log's imaging.
     * Comparing times rather than dates catches consecutive nights, and
     * still pairs a guide log that began after midnight. True when either
     * log is missing or has no times to compare.
     */
    logsFromSameNight(asiairParsed, phd2Parsed) {
        const ranges = this.logTimeRanges(asiairParsed, phd2Parsed);
        if (!ranges) return true;
        return ranges.guide.start <= ranges.session.end && ranges.guide.end >= ranges.session.start;
    },

    /**
     * The Combined Report's data (ELR.p5-1) for a Session Log, with or
     * without the PHD2 log: { fused, context }, ready for
     * SessionReportView.render() or SessionReportPdf. learned is what
     * AsiairLogParser.updateLearnedValues() returned for this Session Log.
     *
     * Also resolves which telescope/sensor/location were actually in use,
     * by matching this log's night against Astryx's own imaging-log
     * sessions (neither log records optics/site directly — design doc
     * §4.3/§9). Assumes one rig/location per night (Stan's call). Missing
     * match just leaves context.telescope/sensor/location null —
     * consumers treat that as "unavailable," not an error.
     */
    async analyze(asiairParsed, phd2Parsed, learned) {
        const context = {
            asiairParsed,
            learned,
            guideStabilityArcsec: SettingsManager.getGuideStabilityArcsec(),
            guideSettleTimeS: SettingsManager.getGuideSettleTimeS(),
        };

        const matched = await this.nightImagingSession(asiairParsed.date);
        if (matched) {
            context.matchedImagingLogSession = matched;
            context.telescopeName = matched.telescope ?? null;
            context.telescope = matched.telescope ? DataManager.getTelescope(matched.telescope) : null;
            context.sensorName = matched.sensor ?? null;
            context.sensor = matched.sensor ? DataManager.getSensor(matched.sensor) : null;
            context.locationName = matched.location ?? null;
            context.location = matched.location ? DataManager.getLocation(matched.location) : null;
        }

        // The guiding bands for this night's rig (Issue #410)
        const imagingScale = FOVCalculations.plateScale(context.telescope, context.sensor);
        const start = this._nightStart(asiairParsed);
        const { medianPx, nights } = this._learnedGuideRms(start);
        const rmsBands = Phd2LogParser.rmsBands(imagingScale, medianPx, nights);
        // ...and D11's slow-AF median for its telescope and sensor
        const learnedAf = this._learnedAfDuration(start, context.telescopeName, context.sensorName);
        context.afDuration = SessionDetectors.afDurationReference(learnedAf.medianS, learnedAf.nights);
        // ...and the calibration median for its guide rig (Issue #508)
        context.learnedCalibration = phd2Parsed ? this._learnedCalibration(start, this.guideRig(phd2Parsed.equipment)) : null;

        // Re-detect the guide anomalies against this night's subs, so each
        // one names the subs it affects, and both they and the headline
        // RMS against the rig's bands
        context.phd2Parsed = phd2Parsed
            ? {
                ...phd2Parsed,
                overall: Phd2LogParser._computeOverall(phd2Parsed.sessions, phd2Parsed.equipment, rmsBands),
                anomalies: Phd2LogParser._detectAnomalies(phd2Parsed.sessions, asiairParsed, rmsBands),
            }
            : null;

        const fused = SessionFusion.fuseNight(asiairParsed, context.phd2Parsed, rmsBands);
        SessionDetectors.runAll(fused, context);
        return { fused, context };
    },

    // The Session Log's start as the log writes it, its key among learned
    // nights (Issue #303)
    _nightStart(asiairParsed) {
        const start = asiairParsed.wallClock && asiairParsed.wallClock.start;
        return start ? TimeUtils.formatWallClock(start) : null;
    },

    // The most recent learned nights other than this one (Issue #410)
    _recentLearned(nights, start) {
        return nights.filter(n => n.start !== start)
            .sort((a, b) => TimeUtils.parseWallClock(b.start) - TimeUtils.parseWallClock(a.start))
            .slice(0, APP_CONFIG.ASIAIR_LEARNED_WINDOW_NIGHTS);
    },

    // The median settled RMS in imaging pixels of the most recent learned
    // nights other than this one, once there are enough (Issue #410)
    _learnedGuideRms(start) {
        const nights = this._recentLearned(SettingsManager.getLearnedGuideRms(), start);
        if (nights.length < APP_CONFIG.GUIDE_RMS_LEARNED_MIN_NIGHTS) return { medianPx: null, nights: 0 };
        return { medianPx: SessionFusion._median(nights.map(n => n.rmsPx)), nights: nights.length };
    },

    // The guiding median of the most recent learned nights, for the Guide
    // Settings tool (Issue #507): { medianPx, nights }, medianPx null until
    // it's in use
    usualGuideRms() {
        return this._learnedGuideRms(null);
    },

    // The median of the most recent learned nights' AF durations on this
    // telescope and sensor, this night left out, once there are enough;
    // none without both (Issue #410)
    _learnedAfDuration(start, telescope, sensor) {
        const none = { medianS: null, nights: 0 };
        if (!telescope || !sensor) return none;
        const nights = this._recentLearned(
            SettingsManager.getLearnedAfDuration().filter(n => n.telescope === telescope && n.sensor === sensor), start);
        if (nights.length < APP_CONFIG.AF_DURATION_LEARNED_MIN_NIGHTS) return none;
        return { medianS: SessionFusion._median(nights.map(n => n.afS)), nights: nights.length };
    },

    /**
     * The guide rig a PHD2 log names (Issue #508): { camera, focalLengthMm,
     * binning }, null without a camera and focal length. A log with no
     * binning is at Bin1
     */
    guideRig(equipment) {
        if (!equipment || !equipment.camera || !equipment.focalLength) return null;
        return { camera: equipment.camera, focalLengthMm: equipment.focalLength, binning: equipment.binning ?? 1 };
    },

    sameGuideRig(a, b) {
        return a.camera === b.camera && a.focalLengthMm === b.focalLengthMm && a.binning === b.binning;
    },

    // The median kMs of the most recent learned calibrations on this guide
    // rig, this night left out, once there are enough; null without (Issue #508)
    _learnedCalibration(start, rig) {
        if (!rig) return null;
        const nights = this._recentLearned(SettingsManager.getLearnedCalibration().filter(n => this.sameGuideRig(n, rig)), start);
        if (nights.length < APP_CONFIG.CALIBRATION_LEARNED_MIN_NIGHTS) return null;
        return { kMs: SessionFusion._median(nights.map(n => n.kMs)), nights: nights.length };
    },

    /**
     * The learned calibration median of the guide rig whose guide pixels
     * see a scale (arcsec, binning included) within
     * GUIDE_SETTINGS.RIG_SCALE_TOLERANCE of this one, for the Guide
     * Settings tool (Issue #507): { kMs, nights, rig }, the rig with the
     * most nights; null with none in use. The scale is what kMs follows,
     * so a rig matches whatever the log calls its camera
     */
    learnedCalibrationForScale(scaleArcsec) {
        if (!scaleArcsec) return null;
        const tolerance = APP_CONFIG.GUIDE_SETTINGS.RIG_SCALE_TOLERANCE;
        const matches = this.learnedSummary().calibrations
            .filter(r => r.inUse && r.pixelScale && Math.abs(r.pixelScale / scaleArcsec - 1) <= tolerance)
            .sort((a, b) => b.nights - a.nights);
        if (matches.length === 0) return null;
        const best = matches[0];
        return { kMs: best.kMs, nights: best.recentNights, rig: best };
    },

    /**
     * Learns the night's calibration on its guide rig (Issue #508): the
     * median, over its calibrations normalised to Dec 0, of RA steps ×
     * the step. A deliberate write by the caller, like learnGuideRms: only
     * a night whose PHD2 log names its guide camera and focal length,
     * with a calibration below CAL_NORMALISE_MAX_DEC_DEG, is learned;
     * loading it again replaces it.
     */
    async learnCalibration(context) {
        const phd2 = context.phd2Parsed;
        const rig = phd2 ? this.guideRig(phd2.equipment) : null;
        const start = this._nightStart(context.asiairParsed);
        const kMs = phd2 ? SessionRecommendations.nightCalibrationK(phd2.calibrations ?? []) : null;
        if (!rig || !start || kMs === null) return;
        await SettingsManager.addLearnedCalibration({ start, ...rig, pixelScale: phd2.equipment.pixelScale ?? null, kMs });
    },

    /**
     * Learns the night's settled guide RMS in imaging pixels, for later
     * nights' bands (Issue #410). Like updateLearnedValues, a deliberate
     * write by the caller: analyze() performs none. Only a night on a
     * known rig with a settled RMS in arcseconds is learned; loading it
     * again replaces it.
     */
    async learnGuideRms(fused, context) {
        const rms = fused.metrics && fused.metrics.guideRmsSettled;
        const scale = fused.rmsBands && fused.rmsBands.imagingScale;
        const start = this._nightStart(context.asiairParsed);
        // Guide pixels from a log with no pixel scale don't convert (Issue #441)
        if (rms == null || fused.metrics.guideRmsInPixels || !scale || !start) return;
        await SettingsManager.addLearnedGuideRms({ start, rmsPx: rms / scale });
    },

    /**
     * Learns the night's median successful AF duration for its telescope
     * and sensor, for later nights' slow-AF flag (Issue #410). A deliberate
     * write by the caller, like learnGuideRms: only a night whose Imaging
     * Log session names both, with a timed successful AF run, is learned;
     * loading it again replaces it.
     */
    async learnAfDuration(context) {
        const durations = SessionDetectors.afEvents(context.asiairParsed)
            .filter(e => e.outcome === 'success' && e.durationS)
            .map(e => e.durationS);
        const afS = SessionFusion._median(durations);
        const start = this._nightStart(context.asiairParsed);
        if (afS === null || !start || !context.telescopeName || !context.sensorName) return;
        await SettingsManager.addLearnedAfDuration({ start, telescope: context.telescopeName, sensor: context.sensorName, afS });
    },

    /**
     * What Log Analysis has learned from the user's nights, for the Learned
     * from your nights section and `astryx learned` (Issue #466):
     * { guiding, rigs, timings, calibrations, reference }. The guiding nights aren't kept per rig
     * (in imaging pixels, one median fits every rig), so guiding is one
     * entry; each rig (Imaging Log telescope + sensor) with AF nights is
     * one more, with the guiding median at its own pixel scale. Medians are
     * over the same newest nights a new night is compared against.
     */
    learnedSummary() {
        const guideMin = APP_CONFIG.GUIDE_RMS_LEARNED_MIN_NIGHTS;
        const afMin = APP_CONFIG.AF_DURATION_LEARNED_MIN_NIGHTS;
        const progress = (count, min) => ({ nights: count, inUse: count >= min, moreNights: Math.max(0, min - count) });

        const guideNights = SettingsManager.getLearnedGuideRms();
        const recentGuide = this._recentLearned(guideNights, null);
        const guiding = {
            ...progress(guideNights.length, guideMin),
            medianPx: SessionFusion._median(recentGuide.map(n => n.rmsPx)),
            newest: recentGuide[0]?.start ?? null,
        };

        const byRig = new Map();
        for (const night of SettingsManager.getLearnedAfDuration()) {
            const key = JSON.stringify([night.telescope, night.sensor]);
            if (!byRig.has(key)) byRig.set(key, []);
            byRig.get(key).push(night);
        }
        const rigs = [...byRig.values()].map(nights => {
            const { telescope, sensor } = nights[0];
            const recent = this._recentLearned(nights, null);
            const imagingScale = FOVCalculations.plateScale(DataManager.getTelescope(telescope), DataManager.getSensor(sensor));
            return {
                telescope,
                sensor,
                ...progress(nights.length, afMin),
                afMedianS: SessionFusion._median(recent.map(n => n.afS)),
                newest: recent[0]?.start ?? null,
                imagingScale,
                guideMedianArcsec: guiding.medianPx !== null && imagingScale ? guiding.medianPx * imagingScale : null,
            };
        }).sort((a, b) => `${a.telescope} ${a.sensor}`.localeCompare(`${b.telescope} ${b.sensor}`));

        // The Sequence Planner's timings, learned from the first night
        // (Issue #466): the stored average, the nights with a figure
        const learnedNights = SettingsManager.getLearnedNights();
        const timing = (key, label, valueS, defaultS) => {
            const nights = learnedNights.filter(n => n[key] != null).map(n => n.start).sort();
            return { key, label, valueS, defaultS, nights: nights.length, newest: nights.at(-1) ?? null };
        };
        const timings = [
            timing('subGapS', 'Sub Gap', SettingsManager.getLearnedSubGapS(), APP_CONFIG.DEFAULT_SUB_GAP_S),
            timing('ditherS', 'Dither Duration', SettingsManager.getLearnedDitherDurationS(), APP_CONFIG.DEFAULT_DITHER_DURATION_S),
        ];

        // Each guide rig's calibrations (Issue #508), its newest pixel scale
        const byGuideRig = new Map();
        for (const night of SettingsManager.getLearnedCalibration()) {
            const key = JSON.stringify([night.camera, night.focalLengthMm, night.binning]);
            if (!byGuideRig.has(key)) byGuideRig.set(key, []);
            byGuideRig.get(key).push(night);
        }
        const calibrations = [...byGuideRig.values()].map(nights => {
            const recent = this._recentLearned(nights, null);
            const kMs = SessionFusion._median(recent.map(n => n.kMs));
            const { camera, focalLengthMm, binning } = nights[0];
            return {
                camera, focalLengthMm, binning,
                pixelScale: recent.find(n => n.pixelScale)?.pixelScale ?? null,
                ...progress(nights.length, APP_CONFIG.CALIBRATION_LEARNED_MIN_NIGHTS),
                recentNights: recent.length,
                kMs,
                stepMs: SessionRecommendations.calibrationStepFor(kMs),
                newest: recent[0]?.start ?? null,
            };
        }).sort((a, b) => `${a.camera} ${a.focalLengthMm} ${a.binning}`.localeCompare(`${b.camera} ${b.focalLengthMm} ${b.binning}`));

        const guidePixelScale = APP_CONFIG.GUIDE_RMS_REFERENCE_PIXEL_SCALE;
        const guideArcsec = APP_CONFIG.GUIDE_RMS_REFERENCE_MEDIAN;
        return {
            guiding,
            rigs,
            timings,
            calibrations,
            reference: { guideArcsec, guidePixelScale, guidePx: guideArcsec / guidePixelScale, afS: APP_CONFIG.LOG_ANALYSIS.AF_DURATION_TYPICAL_S },
        };
    },

    /**
     * learnedSummary() as text rows, the same for the screen and
     * `astryx learned` (Issue #466): [{ label, nights, af, guiding, newest,
     * status, inUse, rig }], guiding's first (rig null); '—' where there's no figure
     */
    learnedRows(summary) {
        const none = '—';
        const newest = start => this._learnedNewest(start);
        const status = ({ inUse, moreNights }) => (inUse ? 'In use'
            : `${moreNights} more night${moreNights === 1 ? '' : 's'} before it's used`);
        const { guiding } = summary;
        return [
            {
                label: 'Guiding, all rigs (imaging px)',
                nights: guiding.nights,
                af: none,
                guiding: guiding.medianPx !== null ? `${guiding.medianPx.toFixed(2)} px` : none,
                newest: newest(guiding.newest),
                status: status(guiding),
                inUse: guiding.inUse,
                rig: null,
            },
            ...summary.rigs.map(r => ({
                label: `${r.telescope} + ${r.sensor}`,
                nights: r.nights,
                af: r.afMedianS !== null ? `${r.afMedianS.toFixed(0)} s` : none,
                guiding: r.guideMedianArcsec !== null ? `${r.guideMedianArcsec.toFixed(2)}"` : none,
                newest: newest(r.newest),
                status: status(r),
                inUse: r.inUse,
                rig: { telescope: r.telescope, sensor: r.sensor },
            })),
        ];
    },

    /**
     * learnedSummary().calibrations as text rows, for the screen and
     * `astryx learned` (Issue #508): [{ label, nights, step, newest,
     * status, inUse, guideRig }]
     */
    learnedCalibrationRows(summary) {
        const status = ({ inUse, moreNights }) => (inUse ? 'In use'
            : `${moreNights} more night${moreNights === 1 ? '' : 's'} before it's used`);
        return summary.calibrations.map(r => ({
            label: `${r.camera}, ${r.focalLengthMm} mm, Bin${r.binning}`,
            nights: r.nights,
            step: `${r.stepMs} ms`,
            newest: this._learnedNewest(r.newest),
            status: status(r),
            inUse: r.inUse,
            guideRig: { camera: r.camera, focalLengthMm: r.focalLengthMm, binning: r.binning },
        }));
    },

    // A learned night's date in the chosen Date Format, '—' with none
    _learnedNewest(start) {
        return start ? TimeUtils.formatDisplayDate(start.slice(0, 10).replace(/\//g, '-')) : '—';
    },

    /**
     * learnedSummary().timings as text rows, for the screen and `astryx
     * learned` (Issue #466): [{ label, nights, value, newest, status,
     * inUse, timing }]. A timing is in use from its first night
     */
    learnedTimingRows(summary) {
        return summary.timings.map(t => ({
            label: t.label,
            nights: t.nights,
            value: `${t.valueS} s`,
            newest: this._learnedNewest(t.newest),
            status: t.nights > 0 ? 'In use' : `Default (${t.defaultS} s)`,
            inUse: t.nights > 0,
            timing: t.key,
        }));
    },

    // The figures Log Analysis compares against until its own are in use
    // (Issue #466)
    learnedReferenceText(summary) {
        const { guideArcsec, guidePx, guidePixelScale, afS } = summary.reference;
        return `Until a figure is in use, the reference rig's: guiding median ${guideArcsec}" (${guidePx.toFixed(2)} px at ${guidePixelScale}"/px), autofocus ${afS} s.`;
    },

    // Forgets what was learned (Issue #466): the guiding nights, one rig's
    // AF nights, one timing ('subGapS' or 'ditherS'), one guide rig's
    // calibrations (Issue #508), or with none named everything, as
    // `astryx reset-learned` does
    async forgetLearned({ guiding = false, rig = null, timing = null, guideRig = null } = {}) {
        if (guiding) await SettingsManager.removeLearnedGuideRms();
        else if (rig) await SettingsManager.removeLearnedAfDuration(rig);
        else if (guideRig) await SettingsManager.removeLearnedCalibration(guideRig);
        else if (timing) await SettingsManager.removeLearnedTiming(timing);
        else await SettingsManager.resetLearnedValues();
    },
};
