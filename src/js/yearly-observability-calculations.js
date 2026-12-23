/**
 * yearly-observability-calculations.js
 * Yearly Observability calculations: a target's altitude and scores for each
 * night of the year. The graph is drawn by yearly-observability-view.js.
 */

const YearlyObservabilityCalculations = {

    /**
     * A target's altitude and score for each night of a year, from the 1st
     * of the current month to the day before it a year later: 365 nights,
     * or 366 when the year holds 29 February (Issue #425)
     */
    calculateYearlyAltitudeData(inputs) {
        const data = [];
        const today = new Date();

        // Start from the 1st of the current month
        const startDate = new Date(today.getFullYear(), today.getMonth(), 1);
        const endDate = new Date(today.getFullYear() + 1, today.getMonth(), 1);
        // Rounded: a DST change makes one day 23 or 25 hours
        const nights = Math.round((endDate - startDate) / (24 * 60 * 60 * 1000));

        // Get type-specific configuration
        const typeConfig = BestMonths.getTypeConfiguration(inputs.targetType);
        const typeAltitudeThreshold = typeConfig.altitude;

        // Per-day twilight cache (perf): dusk/dawn depend only on date/location,
        // so compute each night once here and reuse it for both dark-hours
        // passes, the transit time, the Moon and the peak-altitude scan
        // below. Keyed by dayOffset.
        const twilightCache = new Map();

        // First pass: find max dark hours for normalization
        let maxDarkHours = 0;
        for (let dayOffset = 0; dayOffset < nights; dayOffset++) {
            const date = new Date(startDate);
            date.setDate(startDate.getDate() + dayOffset);

            const isDST = SettingsManager.isDSTOnDate(date, inputs);
            const duskJD = findAstronomicalDusk(date, inputs.latitude, inputs.longitude, inputs.timezone, isDST);
            const dawnJD = findNextAstronomicalDawn(date, inputs.latitude, inputs.longitude, inputs.timezone, isDST);
            const samples = getNightSamples(duskJD, dawnJD, inputs.longitude);
            // The middle of the night, not 00:00 on the clock (Issue #370)
            const midnightJD = findNightSolarMidnight(date, inputs.longitude);
            twilightCache.set(dayOffset, { duskJD, dawnJD, samples, midnightJD });

            const darkHours = getHoursAboveAltitude(samples, inputs.ra, inputs.dec, inputs.latitude, typeAltitudeThreshold).totalHours;
            if (darkHours > maxDarkHours) {
                maxDarkHours = darkHours;
            }
        }

        // Second pass: calculate scores and altitudes for each day
        for (let dayOffset = 0; dayOffset < nights; dayOffset++) {
            const date = new Date(startDate);
            date.setDate(startDate.getDate() + dayOffset);

            // Reuse the dusk/dawn computed in the first pass instead of
            // recomputing (perf: this was the second of four recomputations
            // per day before caching).
            const { duskJD, dawnJD, samples, midnightJD } = twilightCache.get(dayOffset);

            let targetAltitude = null;
            let observabilityScore = 0;

            // The night's Moon, sampled over dusk→dawn as Daily Visibility
            // and the Imaging Log sample it; 0 on a night with no darkness.
            // The graph circles full Moons from it (Issue #425)
            const moonIllum = duskJD && dawnJD ? getNightMoonPhase(duskJD, dawnJD).illumination / 100 : 0;

            if (duskJD && dawnJD) {
                // Peak altitude during darkness (Issue #317: found directly, not scanned)
                const maxAltitude = getPeakAltitude(duskJD, dawnJD, inputs.ra, inputs.dec, inputs.latitude, inputs.longitude).altitude;
                targetAltitude = maxAltitude;

                // Below the horizon, or never above its type's altitude all
                // year, where Best Months finds no Best Month (Issue #378)
                if (maxAltitude < 0 || maxDarkHours === 0) {
                    observabilityScore = 0;
                } else {
                    // Calculate observability score: Best Months' night
                    // score (Issue #378), then the Moon
                    const transitHour = getTransitHour(midnightJD, inputs.ra, inputs.longitude);
                    const darkHours = getHoursAboveAltitude(samples, inputs.ra, inputs.dec, inputs.latitude, typeAltitudeThreshold).totalHours;
                    const baseScore = BestMonths.nightScore(transitHour, darkHours, maxDarkHours, typeConfig);

                    // The Moon as the Optimizer scores it (Issue #522), while the
                    // target is above its type's altitude; if it never gets
                    // that high, all night
                    const hazeReach = getMoonHazeReach(moonIllum * 100);
                    // No haze, no need to place the Moon
                    const moonSamples = hazeReach === 0 ? [] : getMoonSamples(duskJD, dawnJD,
                        APP_CONFIG.MOON_SCORE_STEP_MINUTES / 1440, inputs.latitude, inputs.longitude, inputs.elevation);
                    const whileHigh = moonSamples.filter(m =>
                        getAltitude(m.jd, inputs.ra, inputs.dec, inputs.latitude, inputs.longitude) >= typeAltitudeThreshold);
                    const moonFactor = getMoonScore(whileHigh.length > 0 ? whileHigh : moonSamples, hazeReach, inputs.ra, inputs.dec);

                    // Final adjusted score
                    const adjustedScore = baseScore * moonFactor;

                    // Contrast enhancement
                    observabilityScore = Math.pow(adjustedScore, APP_CONFIG.YEARLY_SCORE_CONTRAST);
                }

            } else {
                // No astronomical darkness - use the altitude at solar midnight
                targetAltitude = getAltitude(midnightJD, inputs.ra, inputs.dec, inputs.latitude, inputs.longitude);
                observabilityScore = 0;
            }

            data.push({
                dayIndex: dayOffset,
                date: date,
                targetAltitude: targetAltitude,
                moonIllum: moonIllum,
                observabilityScore: observabilityScore
            });
        }

        // The year's highest altitude; null when no night has one (Issue #378)
        const altitudes = data.map(d => d.targetAltitude).filter(a => a !== null);
        const maxAltitude = altitudes.length > 0 ? Math.max(...altitudes) : null;

        return {
            data: data,
            maxAltitude: maxAltitude,
            startDate: startDate
        };
    }
};
