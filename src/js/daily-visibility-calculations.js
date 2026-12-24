/**
 * daily-visibility-calculations.js
 * Daily Visibility calculations and results display
 */

const DailyVisibilityCalculations = {

    /**
     * Hour labels for a timeline from startJD to endJD: one per real hour,
     * showing the location's clock hour at that instant, so the night the
     * clocks change repeats or skips an hour instead of drifting off the
     * markers (Issue #310)
     * @param {Object} location - { timezone, timeZone }
     * @returns {Array<{fraction: number, text: string}>} fraction of the timeline, hour 1-24
     */
    hourLabels(startJD, endJD, location) {
        const labels = [];
        const hours = Math.round((endJD - startJD) * 24);
        for (let i = 0; i <= hours; i++) {
            const jd = startJD + i / 24;
            const hour = Number(TimeUtils.formatLocalTime(jdToDate(jd), location).slice(0, 2));
            labels.push({ fraction: (jd - startJD) / (endJD - startJD), text: String(hour === 0 ? 24 : hour) });
        }
        return labels;
    },

    /**
     * The darkest window of a YYYY-MM-DD night (findDarkestWindow):
     * { duskJD, dawnJD, darkness }, all null when the sun doesn't set
     * (Issue #376)
     */
    calculateTwilightTimes(date, location) {
        // Parse the date string into a local-noon Date object — findDarkestWindow
        // builds its own timezone-independent instant
        // internally from this, via the single canonical implementation in astro-sun.js.
        const dateParts = date.split('-');
        const localDate = new Date(
            parseInt(dateParts[0]),
            parseInt(dateParts[1]) - 1,
            parseInt(dateParts[2]),
            12, 0, 0
        );
        const isDST = SettingsManager.isDSTOnDate(localDate, location);

        return findDarkestWindow(localDate, location.latitude, location.longitude, location.timezone, isDST)
            ?? { duskJD: null, dawnJD: null, darkness: null };
    },


    /**
     * Calculate results for a single day
     */
    calculateSingleDay(dateStr, duskJD, dawnJD, ra, dec, location, minAltitude, horizonArray = null) {
        const { latitude, longitude, elevation } = location;
        if (!duskJD || !dawnJD) {
            Log.debug(`No dark sky on ${dateStr}`);
            return null;
        }
        // Noon-to-noon window for moon rise/set
        const dateParts = dateStr.split('-');
        const obsDate = new Date(parseInt(dateParts[0]), parseInt(dateParts[1]) - 1, parseInt(dateParts[2]));
        const isDST = SettingsManager.isDSTOnDate(obsDate, location);
        const noonWindow = getNoonToNoonWindow(dateStr, location.timezone, isDST);

        // Rise and set of the longest stretch above min altitude in the night,
        // the Optimizer's window; either may fall outside dusk–dawn (Issues
        // #279, #380). The night's other stretches are noted on the card
        const { riseJD, setJD, otherStretches } = findLongestNightVisibility(duskJD, dawnJD, ra, dec,
                                                      latitude, longitude, minAltitude, horizonArray);
        // No rise and no set: either always up or never up
        const neverRises = riseJD === null && setJD === null &&
              !isVisibleAt(duskJD, ra, dec, latitude, longitude, minAltitude, horizonArray);

        // Every rise and set on the noon-to-noon timeline, which can include
        // the next morning's rise as well as the night's (Issue #279)
        const timelineCrossings = findAltitudeCrossings(noonWindow.startJD, noonWindow.endJD, ra, dec,
                                                        latitude, longitude, minAltitude, horizonArray);

        // Moon rise and set for the noon-to-noon day; an event just past the
        // window is still found (the timeline skips it, the Moon Details card shows it)
        const moonRiseSet = calculateMoonRiseSetForNight(noonWindow.startJD, noonWindow.endJD, latitude, longitude, elevation);

        // Darkness lost behind the horizon profile, over dusk to dawn rather
        // than between the horizon-aware rise and set (Issue #377)
        const blockedMinutes = horizonArray
            ? getBlockedMinutes(duskJD, dawnJD, ra, dec, latitude, longitude, minAltitude, horizonArray)
            : 0;

        return {
            date: dateStr,
            duskJD: duskJD,
            dawnJD: dawnJD,
            riseJD: riseJD,
            setJD: setJD,
            otherStretches: otherStretches,
            neverRises: neverRises,
            timelineCrossings: timelineCrossings,
            moonRiseSet: moonRiseSet,
            moonUp: isMoonUpDuring(duskJD, dawnJD, latitude, longitude, elevation),
            timezone: location.timezone,
            timeZone: location.timeZone,
            blockedMinutes: blockedMinutes
        };
    },


    /**
     * Assemble skyglowData object for a single date/target/location.
     * Called directly when navigating to Daily Visibility. On a night
     * without astronomical darkness it covers the darkest window there is,
     * named by `darkness`; when the sun doesn't set it's only
     * { noNight: true } and the night's inputs (Issue #376); for a minor
     * planet without an orbit, { noPosition: true, target } and the inputs
     * (Issue #462). Null when the location is missing. ra is a moving
     * target's track (getTargetPosition), placing it at each time sampled.
     */
    assembleSkyglowData(target, dateStr, locationName, minAltitude, useHorizon) {
        const location = DataManager.getLocation(locationName);
        if (!location) return null;

        const twilight = this.calculateTwilightTimes(dateStr, location);
        if (!twilight.duskJD || !twilight.dawnJD) {
            return { noNight: true, date: dateStr, locationName, minAltitude, useHorizon };
        }

        const position = MinorPlanetOrbits.positionOf(target, location);
        if (!position) {
            return { noPosition: true, target, date: dateStr, locationName, minAltitude, useHorizon };
        }

        const horizonArray = (useHorizon && location.horizon) ? location.horizon : null;

        const dayResult = this.calculateSingleDay(
            dateStr,
            twilight.duskJD,
            twilight.dawnJD,
            position.ra,
            position.dec,
            location,
            minAltitude,
            horizonArray
        );
        if (!dayResult) return null;

        return {
            ...dayResult,
            targetName: target.object,
            commonName: target.common ?? '',
            target,
            ra: position.ra,
            dec: position.dec,
            latitude: location.latitude,
            longitude: location.longitude,
            elevation: location.elevation,
            locationName: locationName,
            minAltitude: minAltitude,
            useHorizon: useHorizon,
            darkness: twilight.darkness
        };
    }

};

// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
