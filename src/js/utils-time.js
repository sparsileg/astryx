/**
 * utils-time.js
 * Time and date utilities
 */

const TimeUtils = {
    _offsetFormats: new Map(),  // IANA zone -> Intl.DateTimeFormat (perf: building one is slow)

    /**
     * UTC offset of an IANA time zone at an instant, daylight saving included
     * (e.g. -4 for America/New_York in July, 5.5 for Asia/Kolkata).
     * @param {string} timeZone - IANA name
     * @param {Date} instant
     * @returns {number} Hours east of UTC
     */
    zoneOffsetHours(timeZone, instant) {
        let format = this._offsetFormats.get(timeZone);
        if (!format) {
            format = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
            this._offsetFormats.set(timeZone, format);
        }
        // "GMT-04:00", "GMT+05:30", or plain "GMT" at UTC
        const name = format.formatToParts(instant).find(part => part.type === 'timeZoneName').value;
        const match = name.match(/^GMT([+-])(\d{2}):(\d{2})$/);
        if (!match) return 0;
        const hours = Number(match[2]) + Number(match[3]) / 60;
        return match[1] === '-' ? -hours : hours;
    },

    /**
     * Standard-time offset of an IANA time zone: the smallest of its offsets
     * over the year from an instant, since daylight saving adds time in
     * either hemisphere. Sampled weekly, as daylight saving can last longer
     * than half a year. Measured from the instant, not 1 January and 1 July,
     * so a zone whose standard offset changed this year gives the new one
     * (Issue #366).
     * @param {string} timeZone - IANA name
     * @param {Date} [at] - defaults to now
     * @returns {number} Hours east of UTC
     */
    standardOffsetHours(timeZone, at = new Date()) {
        let smallest = Infinity;
        for (let days = 0; days <= APP_CONFIG.STANDARD_OFFSET_SPAN_DAYS; days += APP_CONFIG.STANDARD_OFFSET_STEP_DAYS) {
            const instant = new Date(at.getTime() + days * 24 * 3600 * 1000);
            smallest = Math.min(smallest, this.zoneOffsetHours(timeZone, instant));
        }
        return smallest;
    },

    /**
     * Whether the runtime knows an IANA time zone name.
     */
    isValidTimeZone(timeZone) {
        try {
            new Intl.DateTimeFormat('en-US', { timeZone });
            return true;
        } catch {
            return false;
        }
    },

    /**
     * JD of a local wall-clock instant at a given location, independent of
     * the browser/OS timezone. Every astro calculation that needs "noon on
     * date X" or "midnight on date X" at a specific observing location
     * should go through this rather than constructing a Date from calendar
     * components and reading it back — that pattern silently picks up
     * whatever timezone the machine happens to be set to.
     * @param {number} year
     * @param {number} month - 0-based, matching Date (0 = January)
     * @param {number} day
     * @param {number} hour - local wall-clock hour
     * @param {number} timezone - location standard offset in hours (e.g. -5 for EST)
     * @param {boolean} isDST - whether DST is in effect on that date
     * @returns {number} Julian Date
     */
    localWallClockToJD(year, month, day, hour, timezone, isDST) {
        const offsetHours = isDST ? timezone + 1 : timezone;
        return dateToJD(new Date(Date.UTC(year, month, day, hour, 0, 0) - offsetHours * 3600000));
    },

    /**
     * A location's offset from UTC in hours at an instant: its standard offset, plus DST
     * @param {Date} utcTime
     * @param {Object} location - { timezone, timeZone } (see SettingsManager.isDSTActive)
     */
    locationOffsetHours(utcTime, location) {
        return SettingsManager.isDSTActive(utcTime, location) ? location.timezone + 1 : location.timezone;
    },

    /**
     * A log's "YYYY/MM/DD HH:MM:SS" (or "YYYY-MM-DD HH:MM:SS") wall-clock
     * text as a Date whose UTC fields are that wall clock, so the
     * computer's time zone never enters (Issue #303). Read it back with
     * UTC getters (formatWallClock, AsiairLogParser.fmtTime), and convert
     * it with wallClockToInstant before any astronomy.
     * @returns {Date|null}
     */
    parseWallClock(text) {
        const m = text?.match(/^(\d{4})[/-](\d{2})[/-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
        if (!m) return null;
        return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    },

    /**
     * A parseWallClock Date as "YYYY/MM/DD HH:MM:SS", the logs' own text
     */
    formatWallClock(wallClock) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${wallClock.getUTCFullYear()}/${pad(wallClock.getUTCMonth() + 1)}/${pad(wallClock.getUTCDate())} ` +
            `${pad(wallClock.getUTCHours())}:${pad(wallClock.getUTCMinutes())}:${pad(wallClock.getUTCSeconds())}`;
    },

    /**
     * The instant a parseWallClock Date names at a location (Issue #303)
     * @param {Date} wallClock
     * @param {Object} location - { timezone, timeZone } (see SettingsManager.isDSTActive)
     * @returns {Date}
     */
    wallClockToInstant(wallClock, location) {
        const standard = new Date(wallClock.getTime() - location.timezone * 3600000);
        return new Date(wallClock.getTime() - this.locationOffsetHours(standard, location) * 3600000);
    },

    /**
     * Format an instant as local time (HH:MM) at a location, whatever the
     * computer's time zone (issue #263)
     * @param {Date} utcTime
     * @param {Object} location - { timezone, timeZone } (see SettingsManager.isDSTActive)
     */
    formatLocalTime(utcTime, location) {
        const localTime = new Date(utcTime.getTime() + this.locationOffsetHours(utcTime, location) * 3600000);
        return `${String(localTime.getUTCHours()).padStart(2, '0')}:${String(localTime.getUTCMinutes()).padStart(2, '0')}`;
    },

    /**
     * Format an instant as local time and date at a location
     * @param {Date} utcTime
     * @param {Object} location - { timezone, timeZone } (see SettingsManager.isDSTActive)
     */
    formatLocalTimeWithDate(utcTime, location) {
        const localTime = new Date(utcTime.getTime() + this.locationOffsetHours(utcTime, location) * 3600000);

        const timeStr = localTime.toLocaleTimeString('en-US', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'UTC'
        });

        const dateStr = localTime.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC'
        });

        return `${timeStr} ${dateStr}`;
    },

    /**
     * Format date for input field (YYYY-MM-DD)
     */
    formatDateForInput(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    },

    /**
     * A stored YYYY-MM-DD date in the chosen Date Format (issue #274)
     * @param {string} dateStr - YYYY-MM-DD
     * @returns {string}
     */
    formatDisplayDate(dateStr) {
        const [year, month, day] = dateStr.split('-');
        switch (SettingsManager.getDateFormat()) {
            case 'mdy': return `${month}/${day}/${year}`;
            case 'dmy': return `${day}/${month}/${year}`;
            default:    return dateStr;
        }
    },

    /**
     * Get today's date as YYYY-MM-DD string
     */
    getTodayString() {
        return this.formatDateForInput(new Date());
    },

    /**
     * Tonight's date (YYYY-MM-DD) on a location's clock, whatever the
     * computer's time zone. Before the lookback cutoff hour it is still
     * the night that began the day before (issue #279). Without a
     * location, the computer's clock (Issue #367)
     * @param {Object|null} location - { timezone, timeZone } (see SettingsManager.isDSTActive)
     * @returns {string}
     */
    getTonightStringAt(location) {
        const now = new Date();
        const offsetHours = location ? this.locationOffsetHours(now, location) : -now.getTimezoneOffset() / 60;
        const localTime = new Date(now.getTime() + offsetHours * 3600000);
        if (localTime.getUTCHours() < APP_CONFIG.DV_LOOKBACK_CUTOFF_HOUR) {
            localTime.setUTCDate(localTime.getUTCDate() - 1);
        }
        return localTime.toISOString().slice(0, 10);
    },

    /**
     * Tonight's date at the selected location: the default date of every
     * view, so they all open on the same night (Issue #367)
     * @returns {string}
     */
    getTonightString() {
        return this.getTonightStringAt(DataManager.getLocation(SettingsManager.getSelectedLocation()));
    },

    /**
     * Get current date/time as DTG string (YYYYMMDD-HHMMSS)
     * @returns {string} Formatted DTG string
     */
    nowDTG() {
        const now = new Date();
        const dtg = now.getFullYear() +
              String(now.getMonth() + 1).padStart(2, '0') +
              String(now.getDate()).padStart(2, '0') + '-' +
              String(now.getHours()).padStart(2, '0') +
              String(now.getMinutes()).padStart(2, '0') +
              String(now.getSeconds()).padStart(2, '0');
        return dtg;
    },

    /**
     * Convert a DTG string (YYYYMMDD-HHMMSS, local time) to epoch ms.
     * Reads lastBackupTimestamp: epoch ms since Issue #346, which pass
     * through unchanged, or a DTG saved before then.
     * @returns {number} Epoch ms, NaN if unparseable
     */
    dtgToMs(dtg) {
        if (typeof dtg !== 'string' || !dtg.includes('-')) return Number(dtg);
        const [datePart, timePart] = dtg.split('-');
        return new Date(
            parseInt(datePart.substring(0, 4)),
            parseInt(datePart.substring(4, 6)) - 1,
            parseInt(datePart.substring(6, 8)),
            parseInt(timePart.substring(0, 2)),
            parseInt(timePart.substring(2, 4)),
            parseInt(timePart.substring(4, 6))
        ).getTime();
    },

    /**
     * Split a value into whole units, minutes and tenths of a second, rounding
     * to the tenth first so seconds never show 60.0 (Issue #403)
     * @returns {{whole: number, minutes: number, seconds: string}}
     */
    _sexagesimalParts(value) {
        const tenths = Math.round(value * 36000);
        return {
            whole: Math.floor(tenths / 36000),
            minutes: Math.floor(tenths / 600) % 60,
            seconds: ((tenths % 600) / 10).toFixed(1)
        };
    },

    /**
     * RA as "05h 35m 00.0s", wrapped to 0-24 h
     * @param {number} hours - RA in decimal hours
     */
    formatRAHMS(hours) {
        const { whole, minutes, seconds } = this._sexagesimalParts(((hours % 24) + 24) % 24);
        return `${String(whole % 24).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${seconds.padStart(4, '0')}s`;
    },

    /**
     * Dec as "+49° 59′ 59.9″"
     * @param {number} degrees - Dec in decimal degrees
     * @param {string} minus - Sign shown for a negative Dec
     */
    formatDecDMS(degrees, minus = '−') {
        const sign = degrees < 0 ? minus : '+';
        const { whole, minutes, seconds } = this._sexagesimalParts(Math.abs(degrees));
        return `${sign}${String(whole).padStart(2, '0')}° ${String(minutes).padStart(2, '0')}′ ${seconds.padStart(4, '0')}″`;
    }

};
