/**
 * settings-manager.js
 * Manages application settings (theme, date format, etc.)
 */

const SettingsManager = {
    settings: {
        theme: APP_CONFIG.DEFAULT_THEME,
        fontSizePx: APP_CONFIG.FONT_SIZE_DEFAULT_PX, // Base text size, chosen beside the theme (issue #272)
        dateFormat: null, // 'mdy', 'dmy' or 'ymd' for numeric dates shown; null follows the computer's region (issue #274)
        selectedLocation: null, // Currently selected observer location
        globalMinAltitude: APP_CONFIG.DEFAULT_MIN_ALTITUDE_DEG, // Global default minimum altitude for all tools
        bestMonthsAltitudes: {},      // Min altitude each location's best months were calculated with
        bestMonthsVersions: {},       // APP_CONFIG.BEST_MONTHS_VERSION each location's best months were calculated with (issue #304)
        bestMonthsCalculated: {},     // When each location's best months were calculated, YYYYMMDD-HHMMSSZ (issue #422)
        lastBestMonthsAltitude: null, // Altitude of every best months calc before per-location tracking
        lastBestMonthsDarkHours: null, // Last dark hours used for best months calc
        lastBestMonthsLocation: null,  // Location used for last best months calc
        autoBackupEnabled: true,       // Auto-backup on data change
        lastChangeTimestamp: null,     // epoch ms of last data change
        learnedSubGapS: APP_CONFIG.DEFAULT_SUB_GAP_S,             // Learned camera download + overhead (issue #145)
        learnedDitherDurationS: APP_CONFIG.DEFAULT_DITHER_DURATION_S, // Learned dither + settle duration (issue #145)
        framesPerDither: APP_CONFIG.DEFAULT_FRAMES_PER_DITHER,    // User-settable frames between dithers (issue #145)
        seqPlanExposures: {},          // Last exposure (s) typed for each target in Sequence Planner (issue #264)
        moonFilter: 'broadband',       // Filter the Moon is scored for: 'broadband' or 'narrowband' (issue #527)
        fovAnnotate: false,            // Viewfinder's Annotate checkbox (issue #465)
        fovAnnotateCircleStep: APP_CONFIG.FOV_ANNOTATION_STEPS, // How many Annotate circles, as a step (FOVAnnotation.countAt)
        fovAnnotateNameStep: APP_CONFIG.FOV_ANNOTATION_STEPS    // How many of them it names, as a step
    },

    /**
     * Initialize - load settings from IndexedDB
     */
    async init() {
        try {
            const savedSettings = await DBManager.get(APP_CONFIG.STORES.SETTINGS, 'app-settings');
            if (savedSettings) {
                this.settings = { ...this.settings, ...savedSettings.data };
            }

            // Normalize a stale capitalized theme value (legacy data predating
            // the lowercase filename convention) so it doesn't keep 404ing.
            if (this.settings.theme && this.settings.theme !== this.settings.theme.toLowerCase()) {
                this.settings.theme = this.settings.theme.toLowerCase();
                await this.saveSettings();
            }

            // Sequence Planner's own Min Alt was saved but never read; the planner
            // always starts from the global Min Altitude (issue #265)
            if ('seqPlanMinAltitude' in this.settings) {
                delete this.settings.seqPlanMinAltitude;
                await this.saveSettings();
            }

            if (this._rekeyLearnedNights()) await this.saveSettings();

            // DST Mode is gone: each location's DST follows its own zone (Issue #368)
            if ('dstConfig' in this.settings) {
                delete this.settings.dstConfig;
                await this.saveSettings();
            }

            // One app-wide "Calculated" date became one per location; the old
            // one belongs to the location last calculated (Issue #422)
            if ('lastBestMonthsCalculated' in this.settings) {
                const location = this.settings.lastBestMonthsLocation;
                const timestamp = this.settings.lastBestMonthsCalculated;
                if (location && timestamp && !(location in this.settings.bestMonthsCalculated)) {
                    this.settings.bestMonthsCalculated = { ...this.settings.bestMonthsCalculated, [location]: timestamp };
                }
                delete this.settings.lastBestMonthsCalculated;
                await this.saveSettings();
            }

            console.log('SettingsManager initialized successfully');
            return true;
        } catch (error) {
            console.error('Error initializing SettingsManager:', error);
            return false;
        }
    },

    /**
     * Get a specific setting by key
     */
    getSetting(key, defaultValue = null) {
        return this.settings[key] ?? defaultValue;
    },

    /**
     * Save a specific setting by key
     */
    async saveSetting(key, value) {
        this.settings[key] = value;
        await this.saveSettings();
    },

    /**
     * Set several settings and save them in one write (Issue #430)
     * @param {Object} values - Setting keys and their values
     */
    async saveSettingValues(values) {
        Object.assign(this.settings, values);
        await this.saveSettings();
    },

    /**
     * Save settings to IndexedDB
     */
    async saveSettings() {
        await DBManager.put(APP_CONFIG.STORES.SETTINGS, {
            id: 'app-settings',
            data: this.settings
        });
    },

    /**
     * Get all settings
     */
    getSettings() {
        return this.settings;
    },

    /**
     * Get current theme
     */
    getTheme() {
        return this.settings.theme;
    },

    /**
     * Update theme. Applied before it's saved, so a failed save still
     * leaves it on screen (Issue #443)
     */
    async updateTheme(theme) {
        this.settings.theme = theme;
        this.applyTheme(theme);
        await this.saveSettings();
        this.writeAppearanceCopy();
    },

    /**
     * Apply the stored theme and font size, and copy both for the next
     * start's first paint (Issue #411)
     */
    applyStoredAppearance() {
        this.applyTheme(this.getTheme());
        this.applyFontSize(this.getFontSize());
        this.writeAppearanceCopy();
    },

    /** The copy early-appearance.js applies before first paint (Issue #411) */
    writeAppearanceCopy() {
        EarlyAppearance.write(this.getTheme(), this.getFontSize());
    },

    /**
     * Apply theme to DOM. Once the new stylesheet has loaded, views that
     * draw with theme colors are told to redraw (Issue #443)
     */
    applyTheme(theme) {
        const themeLink = document.getElementById('theme-css');
        if (themeLink) {
            const themeFile = (theme ?? APP_CONFIG.DEFAULT_THEME).toLowerCase();
            const href = EarlyAppearance.themeHref(themeFile);
            if (themeLink.getAttribute('href') !== href) {
                themeLink.addEventListener('load', () => document.dispatchEvent(new CustomEvent('appearance-changed')), { once: true });
                themeLink.href = href;
            }
        }

        // Update theme dropdown label if it exists
        const themeMenu = document.getElementById('theme-dropdown-menu');
        const themeLabel = document.getElementById('theme-dropdown-label');
        if (themeMenu && themeLabel) {
            const item = themeMenu.querySelector(`[data-value="${theme}"]`);
            if (item) themeLabel.textContent = item.textContent;
        }
    },

    getFontSize() {
        return this.settings.fontSizePx;
    },

    /**
     * Save and apply the base text size. Like the theme, not a data change (#249)
     */
    async updateFontSize(px) {
        this.settings.fontSizePx = px;
        this.applyFontSize(px);
        await this.saveSettings();
        this.writeAppearanceCopy();
    },

    /**
     * Set the root font size, which every rem in the app follows (issue #272),
     * and tell views that draw text sized by scaledPx to redraw (Issue #443)
     */
    applyFontSize(px) {
        document.documentElement.style.fontSize = `${px}px`;
        const label = document.getElementById('font-size-dropdown-label');
        if (label) label.textContent = `${px} px`;
        document.dispatchEvent(new CustomEvent('appearance-changed'));
    },

    /** The filter the Target Optimizer and Yearly Observability score the Moon for (issue #527) */
    getMoonFilter() {
        return this.settings.moonFilter;
    },

    /**
     * How numeric dates are shown and typed: 'mdy' (mm/dd/yyyy), 'dmy'
     * (dd/mm/yyyy) or 'ymd' (yyyy-mm-dd). Until one is chosen, the computer's
     * region decides. Dates are always stored as YYYY-MM-DD (issue #274).
     */
    getDateFormat() {
        return this.settings.dateFormat ?? this._regionDateFormat();
    },

    _regionDateFormat() {
        const first = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' })
            .formatToParts(new Date())
            .find(part => part.type !== 'literal').type;
        return { month: 'mdy', day: 'dmy' }[first] ?? 'ymd';
    },

    /**
     * Save the date format. Like the theme, not a data change (#249)
     */
    async updateDateFormat(format) {
        this.settings.dateFormat = format;
        await this.saveSettings();
    },

    /**
     * Scale a canvas text size drawn for the default base size to the chosen one
     */
    scaledPx(px) {
        return Math.round(px * this.settings.fontSizePx / APP_CONFIG.FONT_SIZE_DEFAULT_PX);
    },

    /**
     * Whether daylight saving time is in effect at a location at an instant.
     * Follows the location's own time zone rules; a location without a
     * time zone gets none.
     * @param {Date} instant
     * @param {Object} location - { timezone: standard-time offset in hours,
     *     timeZone: IANA name (optional) }
     * @returns {boolean}
     */
    isDSTActive(instant, location) {
        if (!location.timeZone) {
            return false;
        }
        return TimeUtils.zoneOffsetHours(location.timeZone, instant) > location.timezone;
    },

    /**
     * Whether daylight saving applies to the night starting on a calendar
     * date. Decided at local noon, so every view agrees on the days the
     * clocks change (they change in the small hours).
     * @param {Date} date - Its local year, month, and day give the calendar date
     * @param {Object} location - As for isDSTActive
     * @returns {boolean}
     */
    isDSTOnDate(date, location) {
        const noon = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12) - location.timezone * 3600000;
        return this.isDSTActive(new Date(noon), location);
    },

    /**
     * Get selected location
     */
    getSelectedLocation() {
        return this.settings.selectedLocation;
    },

    /**
     * Set selected location
     */
    async setSelectedLocation(locationName) {
        this.settings.selectedLocation = locationName;
        await this.saveSettings();
        document.dispatchEvent(new CustomEvent('selected-location-changed', { detail: { locationName } }));
    },

    /**
     * Get global minimum altitude
     */
    getGlobalMinAltitude() {
        return this.settings.globalMinAltitude;
    },

    /**
     * Min altitude a location's best months were calculated with. Locations
     * calculated before per-location tracking all used lastBestMonthsAltitude.
     */
    getBestMonthsAltitude(locationName) {
        return this.settings.bestMonthsAltitudes[locationName] ?? this.settings.lastBestMonthsAltitude;
    },

    /**
     * Every location Best Months have been calculated for, including one
     * calculated before per-location tracking
     */
    getBestMonthsLocations() {
        const names = Object.keys(this.settings.bestMonthsAltitudes);
        const last = this.settings.lastBestMonthsLocation;
        return last && !names.includes(last) ? [...names, last] : names;
    },

    /**
     * Record a location's finished Best Months: the min altitude, the
     * calculation's version, and when it finished (YYYYMMDD-HHMMSSZ)
     */
    async setBestMonthsAltitude(locationName, altitude, timestamp) {
        this.settings.bestMonthsAltitudes = { ...this.settings.bestMonthsAltitudes, [locationName]: altitude };
        this.settings.bestMonthsVersions = { ...this.settings.bestMonthsVersions, [locationName]: APP_CONFIG.BEST_MONTHS_VERSION };
        this.settings.bestMonthsCalculated = { ...this.settings.bestMonthsCalculated, [locationName]: timestamp };
        await this.saveSettings();
    },

    /**
     * True when a location's Best Months were calculated the current way;
     * none recorded means before versions were kept (Issue #304)
     */
    bestMonthsCurrent(locationName) {
        return this.settings.bestMonthsVersions[locationName] === APP_CONFIG.BEST_MONTHS_VERSION;
    },

    /**
     * Mark a location's Best Months out of date, so start-up redoes them if
     * a recalculation doesn't finish first (Issue #372)
     */
    async markBestMonthsStale(locationName) {
        const versions = { ...this.settings.bestMonthsVersions };
        delete versions[locationName];
        this.settings.bestMonthsVersions = versions;
        await this.saveSettings();
    },

    /**
     * Forget the Best Months altitudes, versions and dates recorded for
     * locations not in names; saves only when there were any (Issues #354, #422)
     */
    async forgetBestMonthsExcept(names) {
        const keys = ['bestMonthsAltitudes', 'bestMonthsVersions', 'bestMonthsCalculated'];
        const kept = keys.map(key => Object.fromEntries(Object.entries(this.settings[key]).filter(([name]) => names.includes(name))));
        if (keys.every((key, i) => Object.keys(kept[i]).length === Object.keys(this.settings[key]).length)) return;
        keys.forEach((key, i) => { this.settings[key] = kept[i]; });
        await this.saveSettings();
    },

    /**
     * Get last best months dark hours parameter
     */
    getLastBestMonthsDarkHours() {
        return this.settings.lastBestMonthsDarkHours;
    },

    /**
     * Set last best months dark hours parameter
     */
    async setLastBestMonthsDarkHours(hours) {
        this.settings.lastBestMonthsDarkHours = hours;
        await this.saveSettings();
    },

    /**
     * When a location's Best Months were calculated (YYYYMMDD-HHMMSSZ), or
     * null if never (Issue #422)
     */
    getBestMonthsCalculated(locationName) {
        return this.settings.bestMonthsCalculated[locationName] ?? null;
    },

    /**
     * Set last best months calculation location
     */
    async setLastBestMonthsLocation(locationName) {
        this.settings.lastBestMonthsLocation = locationName;
        await this.saveSettings();
    },

    /**
     * Set selected telescope
     * @param {string} name - Telescope name (or null to clear)
     */
    async setSelectedTelescope(name) {
        this.settings.selectedTelescope = name;
        await this.saveSettings();
    },

    getSelectedTelescope() {
        return this.settings.selectedTelescope;
    },

    /**
     * Set selected sensor
     * @param {string} name - Sensor name (or null to clear)
     */
    async setSelectedSensor(name) {
        this.settings.selectedSensor = name;
        await this.saveSettings();
    },

    getSelectedSensor() {
        return this.settings.selectedSensor;
    },

    // Viewfinder Annotate checkbox, remembered between visits (Issue #465)
    getFovAnnotate() {
        return this.settings.fovAnnotate;
    },

    async setFovAnnotate(enabled) {
        this.settings.fovAnnotate = enabled;
        await this.saveSettings();
    },

    // How many objects Annotate circles and names, each a step (FOVAnnotation.countAt)
    getFovAnnotateSteps() {
        return { circleStep: this.settings.fovAnnotateCircleStep, nameStep: this.settings.fovAnnotateNameStep };
    },

    async setFovAnnotateSteps(circleStep, nameStep) {
        this.settings.fovAnnotateCircleStep = circleStep;
        this.settings.fovAnnotateNameStep = nameStep;
        await this.saveSettings();
    },

    /**
     * Update global minimum altitude
     */
    async updateGlobalMinAltitude(altitude) {
        if (altitude === this.settings.globalMinAltitude) return;
        this.settings.globalMinAltitude = altitude;
        await this.saveSettings();
        document.dispatchEvent(new CustomEvent('min-altitude-changed', { detail: { altitude } }));
    },

    getFilterMinSize() {
        return this.settings.filterMinSize ?? APP_CONFIG.DEFAULT_MIN_SIZE;
    },

    async setFilterMinSize(value) {
        this.settings.filterMinSize = value;
        await this.saveSettings();
    },

    getFilterMaxMag() {
        return this.settings.filterMaxMag ?? APP_CONFIG.DEFAULT_MAX_MAG;
    },

    async setFilterMaxMag(value) {
        this.settings.filterMaxMag = value;
        await this.saveSettings();
    },

    getBackupDelayMinutes() {
        return this.settings.backupDelayMinutes ?? APP_CONFIG.DEFAULT_BACKUP_DELAY_MINUTES;
    },

    async setBackupDelayMinutes(minutes) {
        this.settings.backupDelayMinutes = minutes;
        await this.saveSettings();
    },

    getAutoBackupEnabled() {
        return this.settings.autoBackupEnabled !== false;
    },

    async setAutoBackupEnabled(enabled) {
        this.settings.autoBackupEnabled = enabled;
        await this.saveSettings();
    },

    getLastChangeTimestamp() {
        return this.settings.lastChangeTimestamp;
    },

    async setLastChangeTimestamp(ms) {
        this.settings.lastChangeTimestamp = ms;
        await this.saveSettings();
    },

    // The Utilities Guide Settings tool's choices (Issue #507): { telescope,
    // sensor, offAxis, guideScope, guideCamera, binning, guideRate, mount }, each
    // missing until chosen
    getGuideSettingsChoices() {
        return this.settings.guideSettingsChoices ?? {};
    },

    async setGuideSettingsChoices(choices) {
        this.settings.guideSettingsChoices = { ...this.getGuideSettingsChoices(), ...choices };
        await this.saveSettings();
    },

    getSeqPlanExposure(targetName) {
        return this.settings.seqPlanExposures[targetName] ?? APP_CONFIG.SEQ_PLAN_DEFAULT_EXPOSURE_S;
    },

    async setSeqPlanExposure(targetName, seconds) {
        this.settings.seqPlanExposures = { ...this.settings.seqPlanExposures, [targetName]: seconds };
        await this.saveSettings();
    },

    getBackupFolder() {
        return this.settings.backupFolder ?? '';
    },

    async setBackupFolder(path) {
        this.settings.backupFolder = path;
        await this.saveSettings();
    },

    // Desktop backup retention (Issue #365)
    getBackupKeepLast() {
        return this.settings.backupKeepLast ?? APP_CONFIG.DEFAULT_BACKUP_KEEP_LAST;
    },

    async setBackupKeepLast(count) {
        this.settings.backupKeepLast = count;
        await this.saveSettings();
    },

    getBackupKeepMonths() {
        return this.settings.backupKeepMonths ?? APP_CONFIG.DEFAULT_BACKUP_KEEP_MONTHS;
    },

    async setBackupKeepMonths(months) {
        this.settings.backupKeepMonths = months;
        await this.saveSettings();
    },

    getBackupReminderDays() {
        return this.settings.backupReminderDays ?? APP_CONFIG.BACKUP_REMINDER_INTERVAL_DAYS;
    },

    async setBackupReminderDays(days) {
        this.settings.backupReminderDays = days;
        await this.saveSettings();
    },

    // Learned session analysis values (issue #145)
    getLearnedSubGapS() {
        return this.settings.learnedSubGapS ?? APP_CONFIG.DEFAULT_SUB_GAP_S;
    },

    // The nights learned from (issue #295): { start, subGapS, ditherS } for
    // each Session Log, by its start time as the log writes it, with null for a figure the night
    // had too few clean samples for. The learned values are the average of
    // the newest of them (AsiairLogParser.updateLearnedValues).
    getLearnedNights() {
        return this.settings.learnedNights ?? [];
    },

    // Nights were keyed by an ISO instant read in the computer's time zone,
    // so another computer gave the same log another key. They're now keyed
    // by the log's own clock text (Issue #303). Returns whether any changed.
    _rekeyLearnedNights() {
        let changed = false;
        const nights = this.getLearnedNights().map(n => {
            if (!n.start?.includes('T')) return n;
            changed = true;
            const local = new Date(n.start);
            const wallClock = new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate(),
                local.getHours(), local.getMinutes(), local.getSeconds()));
            return { ...n, start: TimeUtils.formatWallClock(wallClock) };
        });
        if (changed) this.settings.learnedNights = nights;
        return changed;
    },

    hasLearnedFromLog(logStart) {
        return this.getLearnedNights().some(n => n.start === logStart);
    },

    async addLearnedNight(night, { subGapS, ditherS }) {
        this.settings.learnedNights = [...this.getLearnedNights(), night];
        if (subGapS != null) this.settings.learnedSubGapS = subGapS;
        if (ditherS != null) this.settings.learnedDitherDurationS = ditherS;
        this._deleteLearnedBefore295();
        await this.saveSettings();
    },

    // Fields from before issue #295: start times without figures, and the
    // last night's sample counts, which nothing read
    _deleteLearnedBefore295() {
        delete this.settings.learnedFromLogs;
        delete this.settings.learnedSubGapSampleCount;
        delete this.settings.learnedSubGapDate;
        delete this.settings.learnedDitherDurationSampleCount;
        delete this.settings.learnedDitherDurationDate;
    },

    // Each learned night's settled guide RMS in imaging pixels, { start,
    // rmsPx }, by the Session Log's start; the guiding bands follow their
    // median (Issue #410). A night learned again replaces its figure
    getLearnedGuideRms() {
        return this.settings.learnedGuideRms ?? [];
    },

    async addLearnedGuideRms(night) {
        this.settings.learnedGuideRms = [...this.getLearnedGuideRms().filter(n => n.start !== night.start), night];
        await this.saveSettings();
    },

    // Each learned night's median AF duration, { start, telescope, sensor,
    // afS }, by the Session Log's start; D11's slow-AF flag follows the
    // median of the nights on the same telescope and sensor (Issue #410).
    // A night learned again replaces its figure
    getLearnedAfDuration() {
        return this.settings.learnedAfDuration ?? [];
    },

    async addLearnedAfDuration(night) {
        this.settings.learnedAfDuration = [...this.getLearnedAfDuration().filter(n => n.start !== night.start), night];
        await this.saveSettings();
    },

    // Each learned night's calibration on a guide rig, { start, camera,
    // focalLengthMm, binning, pixelScale, kMs }, by the Session Log's
    // start: the night's median RA steps at Dec 0 × the step, which only
    // the guide rate, the guide scale or the mount changes (Issue #508).
    // A night learned again replaces its figure
    getLearnedCalibration() {
        return this.settings.learnedCalibration ?? [];
    },

    async addLearnedCalibration(night) {
        this.settings.learnedCalibration = [...this.getLearnedCalibration().filter(n => n.start !== night.start), night];
        await this.saveSettings();
    },

    // Forgets one guide rig's learned calibrations, or with no rig every
    // rig's (Issue #508)
    async removeLearnedCalibration(rig = null) {
        if (rig) {
            this.settings.learnedCalibration = this.getLearnedCalibration()
                .filter(n => !LogAnalysisManager.sameGuideRig(n, rig));
        } else {
            delete this.settings.learnedCalibration;
        }
        await this.saveSettings();
    },

    // Forgets the learned guiding nights, from Log Analysis' Learned from
    // your nights (Issue #466)
    async removeLearnedGuideRms() {
        delete this.settings.learnedGuideRms;
        await this.saveSettings();
    },

    // Forgets one telescope and sensor's learned AF nights, or with no rig
    // every rig's (Issue #466)
    async removeLearnedAfDuration(rig = null) {
        if (rig) {
            this.settings.learnedAfDuration = this.getLearnedAfDuration()
                .filter(n => n.telescope !== rig.telescope || n.sensor !== rig.sensor);
        } else {
            delete this.settings.learnedAfDuration;
        }
        await this.saveSettings();
    },

    getLearnedDitherDurationS() {
        return this.settings.learnedDitherDurationS ?? APP_CONFIG.DEFAULT_DITHER_DURATION_S;
    },

    // Forgets one Sequence Planner timing, 'subGapS' or 'ditherS': back to
    // its default, and the nights' figures for it dropped (a night left
    // with neither is forgotten, so its log can teach both again), from
    // Log Analysis' Learned from your nights (Issue #466)
    async removeLearnedTiming(key) {
        const setting = { subGapS: ['learnedSubGapS', APP_CONFIG.DEFAULT_SUB_GAP_S],
            ditherS: ['learnedDitherDurationS', APP_CONFIG.DEFAULT_DITHER_DURATION_S] }[key];
        this.settings[setting[0]] = setting[1];
        this.settings.learnedNights = this.getLearnedNights()
            .map(n => ({ ...n, [key]: null }))
            .filter(n => n.subGapS != null || n.ditherS != null);
        await this.saveSettings();
    },

    // Back to the defaults, forgetting which logs they were learned from, so
    // loading those logs again relearns them (`astryx reset-learned`, issue #292)
    async resetLearnedValues() {
        this.settings.learnedSubGapS = APP_CONFIG.DEFAULT_SUB_GAP_S;
        this.settings.learnedDitherDurationS = APP_CONFIG.DEFAULT_DITHER_DURATION_S;
        delete this.settings.learnedNights;
        delete this.settings.learnedGuideRms;
        delete this.settings.learnedAfDuration;
        delete this.settings.learnedCalibration;
        this._deleteLearnedBefore295();
        await this.saveSettings();
    },

    // ASIAir's Guide Stability and settle time aren't in either log, so the
    // Log Analysis screen asks for them and remembers the last values.
    getGuideStabilityArcsec() {
        return this.settings.guideStabilityArcsec ?? APP_CONFIG.DEFAULT_GUIDE_STABILITY_ARCSEC;
    },

    async setGuideStabilityArcsec(value) {
        this.settings.guideStabilityArcsec = value;
        await this.saveSettings();
    },

    getGuideSettleTimeS() {
        return this.settings.guideSettleTimeS ?? APP_CONFIG.DEFAULT_GUIDE_SETTLE_TIME_S;
    },

    async setGuideSettleTimeS(value) {
        this.settings.guideSettleTimeS = value;
        await this.saveSettings();
    },

    getFramesPerDither() {
        return this.settings.framesPerDither ?? APP_CONFIG.DEFAULT_FRAMES_PER_DITHER;
    }

};
