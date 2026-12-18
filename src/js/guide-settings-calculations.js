/**
 * guide-settings-calculations.js
 * The Utilities Guide Settings tool's sums (Issue #507): starting points
 * for the ASIAIR's guide settings from the rig, the night's forecast and
 * its targets, following the Guiding chapter of the User Guide. Every
 * figure is in APP_CONFIG.GUIDE_SETTINGS; guide-settings-view.js gathers
 * the inputs and shows the rows.
 */

const GuideSettingsCalculations = {
    /**
     * The night's forecast summed up over its dark hours
     * @param {Object[]} hours - [{ jd, windMph, jetLevel }], jetLevel a
     *     DV_JET_LEVELS entry or null; those outside dusk to dawn are left out
     * @returns {Object|null} { maxWindMph, maxWindJD, jetLevel, jetFromJD }:
     *     the strongest 10 m wind, and the worst Jet Stream level with the
     *     first hour at it; null with no hours
     */
    nightForecast(hours, duskJD, dawnJD) {
        const night = hours.filter(h => h.jd >= duskJD && h.jd <= dawnJD);
        if (night.length === 0) return null;
        const windiest = night.reduce((a, b) => (b.windMph > a.windMph ? b : a));
        const rank = level => (level ? APP_CONFIG.DV_JET_LEVELS.indexOf(level) : -1);
        const worst = night.reduce((a, b) => (rank(b.jetLevel) > rank(a.jetLevel) ? b : a));
        return {
            maxWindMph: windiest.windMph,
            maxWindJD: windiest.jd,
            jetLevel: worst.jetLevel,
            jetFromJD: worst.jetLevel ? worst.jd : null,
        };
    },

    /**
     * kMs, RA steps at Dec 0 × the step, for a guide rig: the learned
     * median, or from the guide scale and rate, each step moving the star
     * CAL_PX_PER_STEP guide pixels (Issue #508)
     */
    calibrationK(guideScale, guideRate, learned) {
        if (learned) return learned.kMs;
        const G = APP_CONFIG.GUIDE_SETTINGS;
        const stepMs = G.CAL_PX_PER_STEP * guideScale / (G.SIDEREAL_ARCSEC_PER_S * guideRate) * 1000;
        return stepMs * APP_CONFIG.GUIDE_SETTINGS_ANALYSIS.CAL_TARGET_STEPS;
    },

    /**
     * The rows of settings to enter, each { setting, value, reason }
     * @param {Object} input
     * @param {number} input.imagingScale - "/px
     * @param {number} input.guideScale - "/px, the guide camera's binning included
     * @param {number} input.guideRate - × sidereal
     * @param {Object} input.mount - a GUIDE_SETTINGS.MOUNTS entry
     * @param {Object|null} input.learnedCalibration - { kMs, nights }
     * @param {Object|null} input.learnedRms - { medianPx, nights }, imaging pixels
     * @param {Object[]} input.targets - [{ name, decDeg, peakAltDeg, subS }]
     * @param {Object|null} input.forecast - nightForecast()'s
     * @param {Function} input.timeText - a JD as local time text
     */
    settings(input) {
        const G = APP_CONFIG.GUIDE_SETTINGS;
        const { forecast, targets, timeText } = input;

        const poorSky = !!forecast?.jetLevel && G.POOR_JET_LEVELS.includes(forecast.jetLevel.id);
        const lowTargets = targets.filter(t => t.peakAltDeg !== null && t.peakAltDeg < G.LOW_TARGET_ALT_DEG);
        const gusty = !!forecast && forecast.maxWindMph >= G.GUSTY_WIND_MPH;
        const strongWind = !!forecast && forecast.maxWindMph > G.STRONG_WIND_MPH;
        const poor = poorSky || lowTargets.length > 0;

        const why = [];
        if (poorSky) why.push(`Jet Stream ${forecast.jetLevel.label} from ${timeText(forecast.jetFromJD)}`);
        if (lowTargets.length > 0) why.push(`${lowTargets.map(t => t.name).join(', ')} peaks below ${G.LOW_TARGET_ALT_DEG}°`);
        const poorReason = why.join('; ');
        const windText = forecast ? `wind up to ${Math.round(forecast.maxWindMph)} mph at ${timeText(forecast.maxWindJD)}` : '';

        const rows = [this._calibrationRow(input)];

        rows.push({
            setting: 'Guide Exposure',
            value: `${poor ? input.mount.poorExposureS : input.mount.exposureS} s`,
            reason: poor ? `${poorReason}: a longer exposure averages the shimmer` : `${input.mount.label} mount baseline`,
        });
        const aggression = poor ? G.POOR_AGGRESSION_PCT : G.AGGRESSION_PCT;
        rows.push({
            setting: 'RA / DEC Aggression',
            value: `${aggression}% / ${aggression}%`,
            reason: poor ? `${poorReason}: lower, so guiding doesn't chase the seeing` : 'Baseline; tune it from the guide graph',
        });
        rows.push({
            setting: 'Max RA / DEC Duration',
            value: `${gusty ? G.GUSTY_MAX_DURATION_MS : G.MAX_DURATION_MS} ms`,
            reason: gusty
                ? `Gusty, ${windText}: a gust is over before a long correction lands${strongWind ? '. Expect rejected subs at long focal lengths' : ''}`
                : (forecast ? `Baseline; ${windText}` : 'Baseline'),
        });
        rows.push(this._stabilityRow(input, poor || gusty, [poorReason, gusty ? 'gusty' : ''].filter(Boolean).join('; ')));
        rows.push({ setting: 'Settle Time', value: `${G.SETTLE_TIME_S} s`, reason: 'Baseline' });
        rows.push({ setting: 'Timeout', value: `${G.TIMEOUT_S} s`, reason: 'So one bad dither can\'t stall the night' });

        // The ASIAIR takes the dither in guide pixels; the aim is in imaging pixels
        const ditherPx = Math.max(1, Math.round(G.DITHER_IMAGING_PX * input.imagingScale / input.guideScale));
        const imagingPx = Math.round(ditherPx * input.guideScale / input.imagingScale);
        rows.push({
            setting: 'Dither pixels',
            value: `${ditherPx} guide px (${imagingPx} imaging px)`,
            reason: `The ASIAIR sets it in guide pixels. About ${G.DITHER_IMAGING_PX} imaging pixels: `
                + `${G.DITHER_IMAGING_PX} × ${input.imagingScale.toFixed(2)}" ÷ ${input.guideScale.toFixed(2)}"`,
        });
        rows.push(this._ditherIntervalRow(targets));
        return rows;
    },

    // One step for the night: about CAL_TARGET_STEPS RA steps at Dec 0,
    // longer when the night's highest-Dec target would take too many
    _calibrationRow({ guideScale, guideRate, learnedCalibration, targets }) {
        const G = APP_CONFIG.GUIDE_SETTINGS;
        const kMs = this.calibrationK(guideScale, guideRate, learnedCalibration);
        const unit = APP_CONFIG.GUIDE_SETTINGS_ANALYSIS.CAL_STEP_ROUND_MS;
        const round = ms => Math.max(unit, Math.round(ms / unit) * unit);
        let stepMs = round(kMs / APP_CONFIG.GUIDE_SETTINGS_ANALYSIS.CAL_TARGET_STEPS);
        const basis = learnedCalibration
            ? `from your last ${learnedCalibration.nights} nights with this guide scale`
            : `2 × ${guideScale.toFixed(2)}" ÷ (15 × ${guideRate}×)`;
        const stepsAt = (ms, decDeg) => Math.round(kMs / ms / Math.cos(degreesToRadians(Math.min(Math.abs(decDeg), G.CAL_HIGHEST_DEC_DEG))));

        const highest = targets.reduce((a, t) => (a && Math.abs(a.decDeg) >= Math.abs(t.decDeg) ? a : t), null);
        let reason = `About ${stepsAt(stepMs, 0)} RA steps at Dec 0°, ${basis}`;
        if (highest) {
            const dec = Math.round(highest.decDeg);
            const steps = stepsAt(stepMs, highest.decDeg);
            if (steps > G.CAL_HIGHEST_TARGET_MAX_STEPS) {
                const usual = stepMs;
                const cosHigh = Math.cos(degreesToRadians(Math.min(Math.abs(highest.decDeg), G.CAL_HIGHEST_DEC_DEG)));
                stepMs = round(kMs / (G.CAL_HIGHEST_TARGET_MAX_STEPS * cosHigh));
                reason = `At ${usual} ms, ${highest.name} at Dec ${dec}° would take about ${steps} RA steps. `
                    + `${stepMs} ms keeps it near ${stepsAt(stepMs, highest.decDeg)}; a target near the equator then takes about ${stepsAt(stepMs, 0)}`;
            } else {
                reason += `; ${highest.name}, the highest at Dec ${dec}°, takes about ${steps}`;
            }
        }
        return { setting: 'Calibration Step', value: `${stepMs} ms`, reason };
    },

    // About STABILITY_RMS_FACTOR × the usual total RMS at the imaging scale,
    // rounded up as Log Analysis rounds it
    _stabilityRow({ imagingScale, learnedRms }, raised, raisedReason) {
        const G = APP_CONFIG.GUIDE_SETTINGS;
        const roundTo = APP_CONFIG.GUIDE_SETTINGS_ANALYSIS.STABILITY_ROUND_ARCSEC;
        const rmsPx = learnedRms?.medianPx ?? APP_CONFIG.GUIDE_RMS_REFERENCE_MEDIAN / APP_CONFIG.GUIDE_RMS_REFERENCE_PIXEL_SCALE;
        const rmsArcsec = rmsPx * imagingScale;
        const arcsec = Math.ceil(rmsArcsec * G.STABILITY_RMS_FACTOR * (raised ? G.STABILITY_POOR_FACTOR : 1) / roundTo) * roundTo;
        const source = learnedRms?.medianPx != null
            ? `your usual ${rmsArcsec.toFixed(2)}" RMS (${learnedRms.nights} nights)`
            : `the reference rig's ${rmsPx.toFixed(2)} px RMS, ${rmsArcsec.toFixed(2)}" at this scale`;
        return {
            setting: 'Guide Stability',
            value: `${arcsec}"`,
            reason: `About ${G.STABILITY_RMS_FACTOR} × ${source}${raised ? `, raised for ${raisedReason}` : ''}`,
        };
    },

    // Every sub for long subs; every few for short ones
    _ditherIntervalRow(targets) {
        const G = APP_CONFIG.GUIDE_SETTINGS;
        const subs = targets.map(t => t.subS).filter(s => s != null);
        const rule = `subs of ${G.DITHER_EVERY_SUB_MIN_S / 60} minutes or longer dither every sub; shorter ones every ${G.DITHER_SHORT_SUBS}`;
        if (subs.length === 0) return { setting: 'Dither interval', value: '—', reason: `No targets: ${rule}` };
        const shortest = Math.min(...subs);
        return {
            setting: 'Dither interval',
            value: shortest >= G.DITHER_EVERY_SUB_MIN_S ? 'Every sub' : `Every ${G.DITHER_SHORT_SUBS} subs`,
            reason: `Shortest planned sub ${shortest} s: ${rule}`,
        };
    },
};
