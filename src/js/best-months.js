/**
 * best-months.js
 * Calculating best observing months
 */

const BestMonths = {
    // Called with a location's name once its results are stored. App
    // announces it to the views, keeping this module free of the DOM (Issue #422)
    onLocationCalculated: null,

    // Runs one at a time: each writes copies of every target, so one that
    // overlapped another would erase that one's location (Issue #371)
    _queue: Promise.resolve(),
    _runsPending: 0,
    // Runs numbered as requested; Cancel stops every run requested so far
    _lastRunId: 0,
    _cancelledThrough: 0,

    // A target with no fixed position's results (Issue #374)
    NO_POSITION_RESULT: {
        transitResult: { bestMonth: null, peakAltitude: null },
        visibilityResult: { visibilityStart: null, visibilityEnd: null }
    },

    /** True while a run is in progress or waiting for one */
    get isCalculating() {
        return this._runsPending > 0;
    },

    /**
     * Run calculate(isCancelled) after every earlier run has ended, however
     * it ended (Issue #371)
     */
    _serialize(calculate) {
        const runId = ++this._lastRunId;
        const isCancelled = () => runId <= this._cancelledThrough;
        this._runsPending++;
        const run = this._queue.then(() => calculate(isCancelled));
        const settled = run.finally(() => { this._runsPending--; });
        this._queue = settled.catch(() => {});
        return settled;
    },

    /**
     * Calculate best observing month for all targets at a location
     */
    calculateBestMonths(locationName, minAltitude, minDarkHours, progressCallback) {
        return this._serialize(isCancelled => this._calculateLocation(locationName, minAltitude, minDarkHours, progressCallback, isCancelled));
    },

    async _calculateLocation(locationName, minAltitude, minDarkHours, progressCallback, isCancelled) {
        const location = DataManager.getLocation(locationName);
        if (!location) {
            throw new Error(`Location "${locationName}" not found`);
        }
        const twilightCache = this.buildTwilightCache(location);

        const targets = DataManager.getTargets();
        const totalTargets = targets.length;
        const results = [];
        let visibleCount = 0;
        let notVisibleCount = 0;

        Log.debug(`Calculating best months for ${totalTargets} targets...`);

        // Calculate for each target, collecting results apart from the
        // targets, so a cancelled run leaves them as they were (Issue #307)
        for (const target of targets) {
            if (isCancelled()) {
                return { cancelled: true };
            }

            if (!hasFixedPosition(target)) {
                // No position to score: no results, in either count, and any
                // an earlier run stored for its placeholder go (Issue #374)
                results.push(this.NO_POSITION_RESULT);
            } else {
                // Calculate best month using type-specific altitude thresholds and weighted scoring
                const transitResult = this.calculateBestMonth(target, location, twilightCache);

                // Calculate visibility window based on dark hours
                const visibilityResult = this.calculateVisibilityWindow(target, location, minAltitude, minDarkHours, twilightCache);
                results.push({ transitResult, visibilityResult });

                if (transitResult.bestMonth !== null && visibilityResult.visibilityStart !== null) {
                    visibleCount++;
                } else {
                    notVisibleCount++;
                }
            }

            // Report progress and yield to the event loop periodically so
            // the UI can repaint; between yields nothing paints, so
            // progress isn't reported there (Issue #318). No DB write
            // here, only the final bulk write persists results. The
            // callback may return a promise, awaited before going on
            if (results.length % APP_CONFIG.BEST_MONTHS_PROGRESS_EVERY === 0 || results.length === totalTargets) {
                if (progressCallback) {
                    await progressCallback(results.length, totalTargets, target.object);
                }
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }

        // Write copies holding the results in one bulk operation, then
        // reload: memory changes only if the write succeeded
        const updated = targets.map((target, i) => this.withLocationResult(target, locationName, results[i]));
        await DataManager.bulkUpdateTargets(updated);
        await DataManager.loadTargets();

        // Store calculation parameters and completion timestamp only now —
        // a cancelled or interrupted run must not claim to be done.
        const now = new Date();
        const timestamp = now.getUTCFullYear().toString() +
              (now.getUTCMonth() + 1).toString().padStart(2, '0') +
              now.getUTCDate().toString().padStart(2, '0') + '-' +
              now.getUTCHours().toString().padStart(2, '0') +
              now.getUTCMinutes().toString().padStart(2, '0') +
              now.getUTCSeconds().toString().padStart(2, '0') + 'Z';

        await SettingsManager.setBestMonthsAltitude(locationName, minAltitude, timestamp);
        await SettingsManager.setLastBestMonthsDarkHours(minDarkHours);
        await SettingsManager.setLastBestMonthsLocation(locationName);

        this.onLocationCalculated?.(locationName);

        return {
            cancelled: false,
            totalTargets: totalTargets,
            visibleCount: visibleCount,
            notVisibleCount: notVisibleCount
        };
    },

    /**
     * A copy of target with one location's results set. Old single values
     * become per-location objects, and the old bestMonthCalculated field is
     * dropped (Issue #307).
     */
    withLocationResult(target, locationName, { transitResult, visibilityResult }) {
        const values = {
            bestMonth: transitResult.bestMonth,
            peakAltitude: transitResult.peakAltitude,
            visibilityStart: visibilityResult.visibilityStart,
            visibilityEnd: visibilityResult.visibilityEnd
        };
        const copy = { ...target };
        for (const [field, value] of Object.entries(values)) {
            const perLocation = typeof target[field] === 'object' && target[field] !== null ? target[field] : {};
            copy[field] = { ...perLocation, [locationName]: value };
        }
        delete copy.bestMonthCalculated;
        return copy;
    },

    /**
     * True when an edit to a location changes what its Best Months depend
     * on: latitude, longitude and time zone, not elevation, Bortle or the
     * horizon, which Best Months ignore (Issue #372)
     */
    siteChanged(before, after) {
        return ['latitude', 'longitude', 'timeZone'].some(field => before[field] !== after[field]);
    },

    /**
     * Cancel the run in progress and any waiting for it (Issue #371)
     */
    cancelCalculation() {
        this._cancelledThrough = this._lastRunId;
    },

    /**
     * Pre-calculate per-night data for all days of the year. Everything here
     * depends only on the location, so it is computed once and shared by all
     * targets. Returns a Map keyed by day offset, one per day of this year:
     * 366 in a leap year (Issue #422).
     *   duskJD, dawnJD — astronomical darkness
     *   samples — the night sampled for getHoursAboveAltitude
     *   midnightJD — the night's solar midnight, for getTransitHour (Issue #370)
     */
    buildTwilightCache(location) {
        const twilightCache = new Map();
        const year = new Date().getFullYear();
        const startDate = new Date(year, 0, 1);

        for (let dayOffset = 0; ; dayOffset++) {
            const date = new Date(startDate);
            date.setDate(startDate.getDate() + dayOffset);
            if (date.getFullYear() !== year) break;
            const isDST = SettingsManager.isDSTOnDate(date, location);
            const duskJD = findAstronomicalDusk(date, location.latitude, location.longitude, location.timezone, isDST);
            const dawnJD = findNextAstronomicalDawn(date, location.latitude, location.longitude, location.timezone, isDST);
            const samples = getNightSamples(duskJD, dawnJD, location.longitude);
            const midnightJD = findNightSolarMidnight(date, location.longitude);
            twilightCache.set(dayOffset, { duskJD, dawnJD, date, samples, midnightJD });
        }

        Log.debug(`Twilight cache complete: ${twilightCache.size} days`);
        return twilightCache;
    },


    /**
     * Seconds left in a run, from the time taken so far (Issue #318)
     * @param {number} elapsedMs - since the run started
     * @param {number} done - targets calculated so far, across every location
     * @param {number} total - targets in the whole run, across every location
     */
    remainingSeconds(elapsedMs, done, total) {
        return Math.round(elapsedMs / done * (total - done) / 1000);
    },

    /**
     * Calculate best months for all saved locations sequentially
     */
    calculateBestMonthsForAllLocations(minAltitude, minDarkHours, progressCallback) {
        return this._serialize(isCancelled => this._calculateAllLocations(minAltitude, minDarkHours, progressCallback, isCancelled));
    },

    async _calculateAllLocations(minAltitude, minDarkHours, progressCallback, isCancelled) {
        const locations = Object.keys(DataManager.getLocations());
        const totalLocations = locations.length;

        if (totalLocations === 0) {
            return {
                cancelled: false,
                error: 'No locations found'
            };
        }

        const results = {
            cancelled: false,
            locationsProcessed: 0,
            locationResults: {}
        };

        for (let i = 0; i < totalLocations; i++) {
            if (isCancelled()) {
                results.cancelled = true;
                break;
            }

            const locationName = locations[i];

            // Location-level progress callback
            if (progressCallback) {
                progressCallback({
                    phase: 'location',
                    currentLocation: locationName,
                    locationIndex: i + 1,
                    totalLocations: totalLocations
                });
            }

            // Calculate for this location
            const locationResult = await this._calculateLocation(
                locationName,
                minAltitude,
                minDarkHours,
                (processed, total, targetName) => {
                    // Target-level progress callback
                    if (progressCallback) {
                        return progressCallback({
                            phase: 'target',
                            currentLocation: locationName,
                            locationIndex: i + 1,
                            totalLocations: totalLocations,
                            processedTargets: processed,
                            totalTargets: total,
                            currentTarget: targetName,
                            // Across every location, for the estimate (Issue #318)
                            runProcessed: i * total + processed,
                            runTotal: totalLocations * total
                        });
                    }
                },
                isCancelled
            );

            // A location cancelled partway has no results, so it isn't
            // counted as processed (Issue #422)
            if (locationResult.cancelled) {
                results.cancelled = true;
                break;
            }

            // Store results for this location
            results.locationResults[locationName] = locationResult;
            results.locationsProcessed++;
        }
        return results;
    },

    /**
     * The nights Planets' Year scores (Issue #483): one every
     * BEST_MONTHS_DAY_SAMPLING_STEP days for twelve months from the 1st of
     * startDate's month, real dates, as a planet's year doesn't repeat.
     * Each has astronomical dusk and dawn, their samples, solar midnight,
     * and dusk and dawn at PLANETS_YEAR_INNER.sunAltitude for Mercury and
     * Venus.
     * @param {Object} location
     * @param {Date} startDate - any day in the first month
     * @returns {Object[]} { date, duskJD, dawnJD, samples, midnightJD, eveningJD, morningJD }
     */
    buildWindowNights(location, startDate) {
        const first = new Date(startDate.getFullYear(), startDate.getMonth(), 1, 12);
        const end = new Date(first.getFullYear(), first.getMonth() + 12, 1, 12);
        const sunAltitude = APP_CONFIG.PLANETS_YEAR_INNER.sunAltitude;
        const { latitude, longitude, timezone } = location;
        const nights = [];
        for (let date = new Date(first); date < end; date.setDate(date.getDate() + APP_CONFIG.BEST_MONTHS_DAY_SAMPLING_STEP)) {
            const night = new Date(date);
            const isDST = SettingsManager.isDSTOnDate(night, location);
            const duskJD = findAstronomicalDusk(night, latitude, longitude, timezone, isDST);
            const dawnJD = findNextAstronomicalDawn(night, latitude, longitude, timezone, isDST);
            nights.push({
                date: night,
                duskJD,
                dawnJD,
                samples: getNightSamples(duskJD, dawnJD, longitude),
                midnightJD: findNightSolarMidnight(night, longitude),
                eveningJD: findDusk(night, latitude, longitude, timezone, isDST, sunAltitude),
                morningJD: findNextDawn(night, latitude, longitude, timezone, isDST, sunAltitude)
            });
        }
        return nights;
    },

    /**
     * A planet's or minor planet's year at a location, night by night on
     * real dates (Issue #483). Mars outward and the minor planets score as
     * Best Months scores a night, where the object is that night, with a
     * term for how close it comes: the window's least distance over the
     * night's. Mercury and Venus score by their height at dusk or dawn
     * (PLANETS_YEAR_INNER), against the window's highest.
     * @param {Object} target - a PLNET or MPLAN catalogue record
     * @param {Object} location
     * @param {Function} track - jd => { ra, dec, distance }, from MinorPlanetOrbits.positionOf
     * @param {Object[]} nights - from buildWindowNights
     * @returns {Object} { bestIndex, bestDate, distance, altitude, darkHours,
     *   inner, evening, monthScores }: bestIndex the best night's index in
     *   nights, null when the object is never up; monthScores the best
     *   night of each of the twelve months (0-1, the best 1), the first
     *   month first; altitude (inner) the best night's height at dusk or
     *   dawn, evening whether it's dusk; darkHours (outer) its hours above
     *   the altitude in the dark
     */
    scoreMovingYear(target, location, track, nights) {
        const inner = APP_CONFIG.PLANETS_YEAR_INNER.planets.includes(target.object);
        const firstMonth = nights[0].date.getFullYear() * 12 + nights[0].date.getMonth();
        const { latitude, longitude } = location;

        // Each night's score, and what the list says about it
        let nightly;
        if (inner) {
            const minAltitude = APP_CONFIG.PLANETS_YEAR_INNER.minAltitude;
            const heightAt = jd => jd === null ? -90 : getAltitude(jd, track, null, latitude, longitude);
            const heights = nights.map(night => {
                const evening = heightAt(night.eveningJD);
                const morning = heightAt(night.morningJD);
                return evening >= morning
                    ? { altitude: evening, evening: true, jd: night.eveningJD }
                    : { altitude: morning, evening: false, jd: night.morningJD };
            });
            const highest = Math.max(...heights.map(h => h.altitude));
            nightly = heights.map(h => ({ ...h, score: h.altitude >= minAltitude ? h.altitude / highest : 0 }));
        } else {
            const typeConfig = this.getTypeConfiguration(target.type);
            const weights = APP_CONFIG.PLANETS_YEAR_DISTANCE_WEIGHT;
            const distanceWeight = weights[target.object] ?? weights[target.type] ?? 0;
            // Placed where it is at solar midnight for the whole night: it
            // moves too little in a night to change the month, and a fixed
            // place is many times faster to score
            const measured = nights.map(night => {
                const { ra, dec, distance } = track(night.midnightJD);
                return {
                    jd: night.midnightJD, ra, dec, distance,
                    darkHours: getHoursAboveAltitude(night.samples, ra, dec, latitude, typeConfig.altitude).totalHours
                };
            });
            const maxDarkHours = Math.max(...measured.map(n => n.darkHours));
            const leastDistance = Math.min(...measured.map(n => n.distance));
            nightly = measured.map((n, i) => {
                if (n.darkHours <= 0) return { ...n, score: 0 };
                const transitHour = getTransitHour(nights[i].midnightJD, n.ra, longitude);
                const timing = this.nightScore(transitHour, n.darkHours, maxDarkHours, typeConfig);
                return { ...n, score: timing * (1 - distanceWeight) + leastDistance / n.distance * distanceWeight };
            });
        }

        const bestScore = Math.max(...nightly.map(n => n.score));
        if (!(bestScore > 0)) {
            return { bestIndex: null, bestDate: null, distance: null, altitude: null, darkHours: null, inner, evening: null, monthScores: null };
        }
        const bestIndex = nightly.findIndex(n => n.score === bestScore);
        const monthScores = new Array(12).fill(0);
        nightly.forEach((n, i) => {
            const month = nights[i].date.getFullYear() * 12 + nights[i].date.getMonth() - firstMonth;
            monthScores[month] = Math.max(monthScores[month], n.score / bestScore);
        });
        const best = nightly[bestIndex];
        return {
            bestIndex,
            bestDate: nights[bestIndex].date,
            distance: best.distance ?? track(best.jd).distance,
            altitude: inner ? best.altitude : null,
            darkHours: inner ? null : best.darkHours,
            inner,
            evening: inner ? best.evening : null,
            monthScores
        };
    },

    /**
     * Calculate best observing month for a single target using weighted scoring
     * Returns: { bestMonth: number|null, peakAltitude: number }
     */
    calculateBestMonth(target, location, twilightCache) {
        const { bestMonth, peakAltitude } = this.scoreYear(target, location, twilightCache);
        return { bestMonth, peakAltitude };
    },

    /**
     * A target's year at a location, scored night by night as Best Month
     * scores it. Returns { bestMonth, bestDay, peakAltitude, monthScores }:
     * bestMonth and bestDay the month and day of the best night (to the
     * nights sampled), and monthScores each calendar month's best
     * night (January first), 0 for a month with no night the target is up in
     * the dark. bestDay and monthScores are null when bestMonth is.
     * The To Do List's Year's Best draws monthScores (Issue #482).
     */
    scoreYear(target, location, twilightCache) {
        const today = new Date();
        const startDate = new Date(today.getFullYear(), 0, 1); // January 1

        // Determine altitude threshold and weights based on target type
        const typeConfig = this.getTypeConfiguration(target.type);
        const altitudeThreshold = typeConfig.altitude;

        // Calculate peak altitude at transit (constant for this target/location)
        const peakAltitude = this.calculateTransitAltitude(target, location);

        // If peak altitude never meets threshold, return early
        if (peakAltitude < altitudeThreshold) {
            return {
                bestMonth: null,
                bestDay: null,
                peakAltitude: Math.round(peakAltitude * 10) / 10,
                monthScores: null
            };
        }

        // First pass: find max dark hours across the year for normalization
        let maxDarkHours = 0;
        for (let dayOffset = 0; dayOffset < twilightCache.size; dayOffset += APP_CONFIG.BEST_MONTHS_DAY_SAMPLING_STEP) {
            const darkHours = this.hoursAboveAltitude(target, location, altitudeThreshold, twilightCache, dayOffset).totalHours;
            if (darkHours > maxDarkHours) {
                maxDarkHours = darkHours;
            }
        }

        // If no dark hours ever, target never observable
        if (maxDarkHours === 0) {
            return {
                bestMonth: null,
                bestDay: null,
                peakAltitude: Math.round(peakAltitude * 10) / 10,
                monthScores: null
            };
        }

        // Second pass: calculate weighted scores for each day
        let bestScore = -1;
        let bestMonth = null;
        let bestDay = null;
        const monthScores = new Array(12).fill(0);

        for (let dayOffset = 0; dayOffset < twilightCache.size; dayOffset += APP_CONFIG.BEST_MONTHS_DAY_SAMPLING_STEP) {
            const date = new Date(startDate);
            date.setDate(startDate.getDate() + dayOffset);

            const transitHour = getTransitHour(twilightCache.get(dayOffset).midnightJD, target.ra, location.longitude);
            const darkHours = this.hoursAboveAltitude(target, location, altitudeThreshold, twilightCache, dayOffset).totalHours;
            // A night it isn't up in the dark scores nothing, so the best
            // month is never one without darkness, such as June in London
            // (Issue #482)
            const score = darkHours > 0 ? this.nightScore(transitHour, darkHours, maxDarkHours, typeConfig) : 0;

            if (score > bestScore) {
                bestScore = score;
                bestMonth = date.getMonth() + 1; // 1-12
                bestDay = date.getDate();
            }
            monthScores[date.getMonth()] = Math.max(monthScores[date.getMonth()], score);
        }

        return {
            bestMonth: bestMonth,
            bestDay: bestDay,
            peakAltitude: Math.round(peakAltitude * 10) / 10,
            monthScores: monthScores
        };
    },

    /**
     * A night's weighted score: transit near solar midnight plus dark hours above
     * the type's altitude, against the year's most. Best Months and Yearly
     * Observability both score nights with this (Issue #378).
     */
    nightScore(transitHour, darkHours, maxDarkHours, typeConfig) {
        const distanceFromMidnight = Math.min(Math.abs(transitHour), Math.abs(transitHour - 24));
        const transitScore = 1 - (distanceFromMidnight / 12);
        const darkHoursScore = maxDarkHours > 0 ? darkHours / maxDarkHours : 0;
        return (transitScore * typeConfig.transitWeight) + (darkHoursScore * typeConfig.darkHoursWeight);
    },

    /**
     * Get altitude threshold and weights for target type. Best Months and
     * Yearly Observability both score with this.
     */
    getTypeConfiguration(type) {
        const normalizedType = (type ?? '').toUpperCase();
        return APP_CONFIG.BEST_MONTHS_TYPE_SCORING[normalizedType] ?? APP_CONFIG.BEST_MONTHS_DEFAULT_SCORING;
    },

    /**
     * Calculate visibility window based on dark hours threshold
     * Samples every day of the year to find actual crossing dates
     * Returns: { visibilityStart: number|null, visibilityEnd: number|null }
     */
    calculateVisibilityWindow(target, location, minAltitude, minDarkHours, twilightCache) {
        const today = new Date();
        const year = today.getFullYear();
        const startDate = new Date(year, 0, 1); // January 1

        // Calculate peak altitude at transit
        const peakAltitude = this.calculateTransitAltitude(target, location);

        // If peak altitude never meets minimum, return early
        if (peakAltitude < minAltitude) {
            return {
                visibilityStart: null,
                visibilityEnd: null
            };
        }

        // Sample every day of the year to find visible days
        const visibleDays = [];

        const daysInYear = twilightCache.size;
        for (let dayOffset = 0; dayOffset < daysInYear; dayOffset++) {
            const darkHours = this.hoursAboveAltitude(target, location, minAltitude, twilightCache, dayOffset).longestHours;

            if (darkHours >= minDarkHours) {
                visibleDays.push(dayOffset);
            }
        }

        if (visibleDays.length === 0) {
            return {
                visibilityStart: null,
                visibilityEnd: null
            };
        }

        // Find the longest run of consecutive visible days. The year is a
        // circle, so a winter run can wrap from December into January; its
        // end is then counted past the year (e.g. day 330 to day 405).
        const isVisible = new Set(visibleDays);
        let bestStart = 0;
        let bestLength = daysInYear;
        if (visibleDays.length < daysInYear) {
            bestLength = 0;
            for (const day of visibleDays) {
                // Count each run once, from its first day
                if (isVisible.has((day + daysInYear - 1) % daysInYear)) continue;
                let length = 1;
                while (isVisible.has((day + length) % daysInYear)) length++;
                if (length > bestLength) {
                    bestStart = day;
                    bestLength = length;
                }
            }
        }
        const bestEnd = bestStart + bestLength - 1;

        // Convert day offsets to dates to get months
        const startDateObj = new Date(startDate);
        startDateObj.setDate(startDate.getDate() + bestStart);

        const endDateObj = new Date(startDate);
        endDateObj.setDate(startDate.getDate() + (bestEnd % daysInYear));

        let startMonth = startDateObj.getMonth() + 1;  // 1-12
        let endMonth = endDateObj.getMonth() + 1;      // 1-12

        // Handle wrap-around notation (e.g., November to February becomes 11 to 14)
        if (bestEnd >= daysInYear) {
            endMonth = endMonth + 12;
        }

        return {
            visibilityStart: startMonth,
            visibilityEnd: endMonth
        };
    },

    /**
     * Hours the target is at or above minAltitude on one cached night
     * (see getHoursAboveAltitude)
     */
    hoursAboveAltitude(target, location, minAltitude, twilightCache, dayOffset) {
        return getHoursAboveAltitude(twilightCache.get(dayOffset).samples, target.ra, target.dec, location.latitude, minAltitude);
    },

    /**
     * Peak altitude, at upper culmination: 90 - |latitude - declination|.
     * Constant for a target and location; negative for a target that never
     * rises. Like the rest of Best Months, it ignores the horizon profile.
     */
    calculateTransitAltitude(target, location) {
        return 90 - Math.abs(location.latitude - target.dec);
    }
};
