/**
 * log-thresholds.test.js
 * Where the session analysis's thresholds come from, and the sub tiers they
 * set (Issue #440 items 5 and 6).
 *
 * Every LOG_ANALYSIS and PHD2_GUIDE_THRESHOLDS value is either checked
 * against the line of docs/Log-Project-Memory/threshold-calibration.md it
 * was taken from, or listed as not taken from it. A new value, or a changed
 * one, has to touch both this table and the document.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/session-fusion.js']);
const { APP_CONFIG, SessionFusion } = get(context, '({ APP_CONFIG, SessionFusion })');

const CALIBRATION = fs.readFileSync(path.join(__dirname, '..', 'docs', 'Log-Project-Memory', 'threshold-calibration.md'), 'utf8');
const pct = v => `${+(v * 100).toFixed(1)}%`;

// Each value as threshold-calibration.md states it
const FROM_CALIBRATION = {
    LOG_ANALYSIS: {
        RMS_EXCELLENT_ARCSEC: v => `| Guiding excellent | < ${v.toFixed(2)}" settled |`,
        RMS_ELEVATED_ARCSEC: v => `| Guiding elevated | > ${v.toFixed(2)}" settled |`,
        RMS_HIGH_ARCSEC: v => `| Guiding high | > ${v.toFixed(1)}" settled |`,
        RA_DEC_RATIO_NORMAL_MIN: v => `| RA/Dec ratio normal | ${v} – `,
        SETTLE_FAILURE_NORMAL_FRACTION: v => `| Settle failure normal | ≤ ${pct(v)} |`,
        SETTLE_FAILURE_ANOMALOUS_FRACTION: v => `| Settle failure anomalous | > ${pct(v)} |`,
        SUB_CYCLE_OVERHEAD_S: v => `| Sub cycle overhead | ${v}s |`,
        AF_DURATION_TYPICAL_S: v => `| AF duration typical | ${v}s |`,
        AF_FAILURE_ELEVATED_FRACTION: v => `| AF failure elevated | > ${pct(v)} |`,
        PHD2_DROP_RATE_ELEVATED_FRACTION: v => `| PHD2 drop rate elevated | > ${pct(v)} |`,
        PHD2_DROP_RATE_ANOMALOUS_FRACTION: v => `| PHD2 drop rate anomalous | > ${pct(v)} |`,
        STAR_SWAP_DISPLACEMENT_CV_MAX: v => `| Star-swap CV | < ${v} |`,
        CADENCE_IRREGULARITY_ANOMALOUS_COUNT: v => `| Cadence irregularity | > ${v} per session |`,
        STAR_SWAP_MASS_FRACTION: v => `star mass < ${pct(v)} of session median`,
        STAR_SWAP_MIN_DISPLACEMENT_PX: v => `displacement > ${v} px`,
        STAR_SWAP_MIN_FRAMES: v => `≥${v} frames with star mass`,
    },
    PHD2_GUIDE_THRESHOLDS: {
        RMS_EXCELLENT: v => `| Excellent | < ${v.toFixed(2)}" |`,
        RMS_ELEVATED: v => `| Elevated | ${v.toFixed(2)}" – `,
        RMS_HIGH: v => `| High | > ${v.toFixed(1)}" |`,
        RMS_CRITICAL: v => `| Critical | > ${v.toFixed(1)}" |`,
    },
};

// Values not taken from threshold-calibration.md: reasonable ceilings,
// design choices or first-pass values, each explained where it's defined
const NOT_FROM_CALIBRATION = {
    LOG_ANALYSIS: [
        'WALL_CLOCK_UNACCOUNTED_FRACTION', 'FRAME_DURATION_TOLERANCE_FRACTION',
        'TIER_MARGINAL_MULTIPLIER', 'TIER_REJECT_MULTIPLIER',
        'CLOUD_WINDOW_S', 'CLOUD_MIN_FAILURES', 'CLOUD_COOLING_SEARCH_MIN',
        'CADENCE_IRREGULAR_FACTOR', 'ORTHOGONALITY_OUTLIER_DEG',
        // 1.5 × 109 s ≈ 163 s; the document's "Slow AF" flag is > 150s
        'AF_DURATION_OUTLIER_FACTOR',
        'AF_STAR_SIZE_GROWTH_FACTOR', 'STAR_NUMBER_DECLINE_FRACTION', 'FOCUS_DRIFT_MIN_POINTS',
        'EDGE_DISTANCE_FLAG_PX', 'DITHER_BIAS_FRACTION', 'SNR_DEEP_NIGHT_SUN_ALT_DEG',
        'SNR_ANOMALOUS_FRACTION', 'CAL_ORTHO_ELEVATED_DEG', 'CAL_ORTHO_CHANGE_DEG',
        'CAL_RATE_SWING_PCT', 'UNMATCHED_SAMPLE_COUNT', 'SUB_GAP_CHANGE_S',
        'DITHER_DURATION_CHANGE_S', 'PHD2_ERROR_CODE_WARNING_COUNT',
        'ASIAIR_ABORTED_SUB_FRACTION', 'ASIAIR_DEFAULT_EXPOSURE_S',
    ],
    PHD2_GUIDE_THRESHOLDS: ['PEAK_SPIKE', 'SNR_LOW', 'SNR_JUMP_FACTOR', 'SHORT_SESSION'],
};

test('Each analysis threshold matches threshold-calibration.md, or is listed as not taken from it (Issue #440)', () => {
    for (const [group, sources] of Object.entries(FROM_CALIBRATION)) {
        const values = APP_CONFIG[group];
        assert.deepStrictEqual(Object.keys(values).sort(),
            [...Object.keys(sources), ...NOT_FROM_CALIBRATION[group]].sort(),
            `every ${group} value is accounted for, once`);
        for (const [key, statement] of Object.entries(sources)) {
            const expected = statement(values[key]);
            assert.ok(CALIBRATION.includes(expected), `${group}.${key} = ${values[key]}: "${expected}" not in threshold-calibration.md`);
        }
    }
});

test('The two RMS band sets agree with each other (Issue #440)', () => {
    const { LOG_ANALYSIS: la, PHD2_GUIDE_THRESHOLDS: phd2 } = APP_CONFIG;
    assert.deepStrictEqual([la.RMS_EXCELLENT_ARCSEC, la.RMS_ELEVATED_ARCSEC, la.RMS_HIGH_ARCSEC],
        [phd2.RMS_EXCELLENT, phd2.RMS_ELEVATED, phd2.RMS_HIGH]);
});

/** A sub as fusion leaves it before tiering */
const sub = (rmsTotal, extra = {}) => ({
    guide: rmsTotal === null ? null : { rmsTotal },
    settledAtStart: true,
    guideFailureCount: 0,
    aborted: false,
    ...extra,
});
const tiers = subs => {
    SessionFusion._applyTiering(subs);
    return subs.map(s => s.tier);
};

test('Tiers: Marginal above 1.2 × and Reject above 2 × the night\'s median RMS, as the Guide gives them (Issue #440)', () => {
    const { TIER_MARGINAL_MULTIPLIER: marginal, TIER_REJECT_MULTIPLIER: reject } = APP_CONFIG.LOG_ANALYSIS;
    assert.deepStrictEqual([marginal, reject], [1.2, 2], 'the Combined Report appendix\'s 1.2 × and 2 ×');
    // A median of 1.0": five subs at 1.0 hold it whatever the others are
    const night = [1, 1, 1, 1, 1, marginal, marginal + 0.01, reject, reject + 0.01, null].map(r => sub(r));
    assert.deepStrictEqual(tiers(night),
        ['clean', 'clean', 'clean', 'clean', 'clean', 'clean', 'marginal', 'marginal', 'reject', 'unknown']);
    assert.match(night[6].tierReasons[0], /exceeds 1\.2x night median \(1\.00"\)/);
    assert.match(night[8].tierReasons[0], /exceeds 2x night median \(1\.00"\)/);
});

test('Tiers: a sub with no guide frames is Unknown and stays out of the median; cut short is Reject, unsettled Marginal (Issue #440)', () => {
    // Without the no-guide subs left out, the median would fall and 1.5" would be Marginal
    const subs = [sub(1.5), sub(1.5), sub(1.5), sub(null), sub(null), sub(null), sub(null)];
    assert.deepStrictEqual(tiers(subs), ['clean', 'clean', 'clean', 'unknown', 'unknown', 'unknown', 'unknown']);
    assert.deepStrictEqual([...subs[3].tierReasons], ['no guide data for this exposure window']);

    assert.deepStrictEqual(tiers([sub(1), sub(1), sub(1, { aborted: true }), sub(1, { settledAtStart: false }), sub(1, { guideFailureCount: 2 })]),
        ['clean', 'clean', 'reject', 'marginal', 'marginal']);
    // Cut short with no guide data: Unknown comes first in the Guide's order
    assert.deepStrictEqual(tiers([sub(1), sub(null, { aborted: true })]), ['clean', 'unknown']);
    // A night with no guide data at all: every sub Unknown
    const none = [sub(null), sub(null)];
    assert.deepStrictEqual(tiers(none), ['unknown', 'unknown']);
});
