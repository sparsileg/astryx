/**
 * daily-visibility-view.js
 * Daily Visibility view - timeline visualization of one day's target visibility
 */

const DailyVisibilityView = {
    followsCurrentTarget: true,     // redraws on current-target-changed
    container: null,
    currentData: null,
    _resizeObserver: null,
    _lastWindValues: null,
    _openMeteoCache: null,
    _openMeteoInFlight: null,   // { key, promise }, shared by quick date steps (Issue #308)
    _cloudRequestId: 0,         // the newest timeline's request owns the strip (Issue #308)

    /**
     * Render the skyglow view
     */
    render(container) {
        this.container = container;

        // Load template
        const template = document.getElementById('daily-visibility-template');
        const content = template.content.cloneNode(true);

        container.innerHTML = '';
        container.appendChild(content);

        // Initialize controls with current values
        this.initControls();
        this.attachEventHandlers();

        // Re-render wind SVG on resize — Issue #129
        const timelineContainer = container.querySelector('#timeline-container');
        if (timelineContainer && typeof ResizeObserver !== 'undefined') {
            if (this._resizeObserver) {
                this._resizeObserver.disconnect();
                this._resizeObserver = null;
            }
            let resizeTimer = null;
            this._resizeObserver = new ResizeObserver(() => {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => {
                    if (!this._lastWindValues) return;
                    const windBand = document.querySelector('[data-wind-band]');
                    if (!windBand) return;
                    const w = windBand.offsetWidth || APP_CONFIG.DV_WIND_FALLBACK_WIDTH_PX;
                    const lbl = windBand.querySelector('.cloud-band-label');
                    windBand.innerHTML = this.buildWindSVG(this._lastWindValues, w);
                    if (lbl) windBand.appendChild(lbl);
                }, APP_CONFIG.RESIZE_REDRAW_DELAY_MS);
            });
            this._resizeObserver.observe(timelineContainer);
        }

        // Check if we have data passed in before navigation (optimizer, ui-manager)
        if (this.currentData) {
            this.performAnalysis(this.currentData);
        } else {
            // Reassemble data (e.g. after page refresh)
            setTimeout(() => this.recalculate(), 0);
        }

        if (!this._locationChangedHandler) {
            this._locationChangedHandler = () => this.recalculate();
            document.addEventListener('selected-location-changed', this._locationChangedHandler);
        }
        if (!this._targetChangedHandler) {
            this._targetChangedHandler = () => this.recalculate();
            document.addEventListener('current-target-changed', this._targetChangedHandler);
        }
        // The timeline and strips take the theme's colors when drawn (Issue #404)
        if (!this._appearanceHandler) {
            this._appearanceHandler = () => {
                if (this.currentData && !this.currentData.noNight && !this.currentData.noPosition) {
                    this.generateGradientTimeline(this.currentData);
                }
            };
            document.addEventListener('appearance-changed', this._appearanceHandler);
        }
        if (!this._minAltitudeChangedHandler) {
            this._minAltitudeChangedHandler = (e) => {
                const label = document.getElementById('dv-min-alt-label');
                if (label) label.textContent = `${e.detail.altitude}°`;
                this.recalculate();
            };
            document.addEventListener('min-altitude-changed', this._minAltitudeChangedHandler);
        }
    },

    /**
     * Cleanup when view is destroyed
     */
    destroy() {
        this.currentData = null;
        // A forecast arriving after leaving the view is dropped (Issue #308)
        this._cloudRequestId++;
        this._lastWindValues = null;
        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
            this._resizeObserver = null;
        }
        if (this._locationChangedHandler) {
            document.removeEventListener('selected-location-changed', this._locationChangedHandler);
            this._locationChangedHandler = null;
        }
        if (this._targetChangedHandler) {
            document.removeEventListener('current-target-changed', this._targetChangedHandler);
            this._targetChangedHandler = null;
        }
        if (this._minAltitudeChangedHandler) {
            document.removeEventListener('min-altitude-changed', this._minAltitudeChangedHandler);
            this._minAltitudeChangedHandler = null;
        }
        if (this._appearanceHandler) {
            document.removeEventListener('appearance-changed', this._appearanceHandler);
            this._appearanceHandler = null;
        }
    },

    /**
     * Fetch weather data from Open-Meteo.
     * Caches 7 days of data per location for up to 1 hour.
     * Returns sliced 25-value arrays for the requested noon-to-noon window,
     * or null if date is outside today through today+4, or fetch fails.
     * Issue #81 / #93
     */
    async fetchCloudData(latitude, longitude, dateStr) {
        // Display for yesterday (if before cutoff hour) through DV_FORECAST_DAYS_AHEAD days ahead
        const today = new Date();
        const minDate = new Date(today);
        if (today.getHours() < APP_CONFIG.DV_LOOKBACK_CUTOFF_HOUR) {
            minDate.setDate(today.getDate() - 1);
        }
        const minDateStr = TimeUtils.formatDateForInput(minDate);
        const maxDate = new Date(today);
        maxDate.setDate(today.getDate() + APP_CONFIG.DV_FORECAST_DAYS_AHEAD);
        const maxDateStr = TimeUtils.formatDateForInput(maxDate);

        if (dateStr < minDateStr || dateStr > maxDateStr) {
            return null;
        }

        // Check cache — keyed by lat/lon, valid for DV_FORECAST_CACHE_MS
        const cacheKey = `${latitude}_${longitude}`;
        const cache = this._openMeteoCache;
        const now = Date.now();

        let json;
        if (cache && cache.key === cacheKey && (now - cache.fetchedAt) < APP_CONFIG.DV_FORECAST_CACHE_MS) {
            json = cache.data;
        } else {
            // One request per location while it's in flight, however many dates ask (Issue #308)
            if (this._openMeteoInFlight?.key !== cacheKey) {
                const url = APP_CONFIG.APIS.OPEN_METEO
                    .replace('{LAT}', latitude)
                    .replace('{LON}', longitude)
                    .replace('{UPPER_WIND}', this._upperWindFields().join(','));
                const promise = fetch(url)
                    .then(response => response.ok ? response.json() : null)
                    .catch(e => {
                        console.warn('Weather fetch failed:', e);
                        return null;
                    });
                this._openMeteoInFlight = { key: cacheKey, promise };
            }
            const inFlight = this._openMeteoInFlight;
            json = await inFlight.promise;
            if (this._openMeteoInFlight === inFlight) this._openMeteoInFlight = null;
            if (!json) return null;
            this._openMeteoCache = { key: cacheKey, data: json, fetchedAt: now };
        }

        // Slice noon-to-noon window for requested date
        const times = json.hourly.time;
        const noonStr = `${dateStr}T12:00`;
        const noonIndex = times.indexOf(noonStr);
        if (noonIndex === -1) return null;

        const slice = (arr) => {
            const s = arr.slice(noonIndex, noonIndex + 24);
            if (s.length < 24) return null;
            s.push(s[s.length - 1]);
            return s;
        };

        const cloudSlice = slice(json.hourly.cloudcover);
        const lowSlice   = slice(json.hourly.cloudcover_low);
        const midSlice   = slice(json.hourly.cloudcover_mid);
        const highSlice  = slice(json.hourly.cloudcover_high);
        const windSlice  = slice(json.hourly.windspeed_10m);
        const tempSlice  = slice(json.hourly.temperature_2m);
        const dewSlice   = slice(json.hourly.dewpoint_2m);

        if (!cloudSlice || !lowSlice || !midSlice || !highSlice || !windSlice || !tempSlice || !dewSlice) return null;

        const spreadSlice = tempSlice.map((t, i) => Math.max(0, t - dewSlice[i]));

        // The strongest upper wind each hour; null leaves the other strips
        // standing if the upper levels are missing (Issue #500)
        const upperSlices = this._upperWindFields().map(field => json.hourly[field] ? slice(json.hourly[field]) : null);
        const jetSlice = upperSlices.every(Boolean)
            ? upperSlices[0].map((_, i) => Math.max(...upperSlices.map(level => level[i])))
            : null;

        return {
            cloud: cloudSlice,
            low: lowSlice, mid: midSlice, high: highSlice,
            wind: windSlice,
            spread: spreadSlice,
            jet: jetSlice
        };
    },

    /** Open-Meteo's names for the wind at the Jet Stream row's pressure levels (Issue #500) */
    _upperWindFields() {
        return APP_CONFIG.DV_JET_PRESSURE_LEVELS_HPA.map(hPa => `wind_speed_${hPa}hPa`);
    },

    /** The Jet Stream level, from APP_CONFIG.DV_JET_LEVELS, of a wind in mph (Issue #500) */
    jetLevel(mph) {
        const ms = mph * APP_CONFIG.MPH_TO_MS;
        return APP_CONFIG.DV_JET_LEVELS.find(level => ms < level.belowMs);
    },

    /**
     * The Jet Stream row's runs of hours at one level, as fractions of the
     * strip: each hour's value is drawn centered on its point, as the
     * gradients place theirs (Issue #500)
     */
    jetSegments(values) {
        const last = values.length - 1;
        const segments = [];
        values.forEach((mph, i) => {
            const level = this.jetLevel(mph);
            const start = Math.max(0, (i - 0.5) / last);
            const end = Math.min(1, (i + 0.5) / last);
            const previous = segments.at(-1);
            if (previous?.level === level) previous.end = end;
            else segments.push({ level, start, end });
        });
        return segments;
    },

    /**
     * Convert 25 hourly values into a smooth CSS linear-gradient.
     * Issue #81 / #93
     */
    assembleGradient(values, colorFn) {
        const stops = values.map((v, i) => {
            const pct = (i / 24) * 100;
            return `${colorFn(v)} ${pct.toFixed(3)}%`;
        });
        return `linear-gradient(to right, ${stops.join(', ')})`;
    },

    /**
     * Cloud cover: the strip's background (0%) → --dv-cloud-max (100%)
     * Issue #93, colours from the theme (Issue #404)
     */
    cloudColor(v) {
        return ColorUtils.mix(ColorUtils.themeColor('--dv-strip-bg'), ColorUtils.themeColor('--dv-cloud-max'), v / 100);
    },

    /**
     * Dew point spread risk: spread >= 10°C is the strip's background (safe),
     * spread 0°C --dv-dew-max (risky). Inverted: low spread = high risk =
     * more color. Issue #93, colours from the theme (Issue #404)
     */
    dewColor(spread) {
        // Clamp spread 0-10, invert so 0=max risk, 10=no risk
        const risk = Math.max(0, Math.min(10, 10 - spread)) / 10; // 0=safe, 1=risky
        return ColorUtils.mix(ColorUtils.themeColor('--dv-strip-bg'), ColorUtils.themeColor('--dv-dew-max'), risk);
    },

    /**
     * Build wind speed SVG area chart for a strip.
     * Dynamic scale: rounds max wind up to next 5mph.
     * Strip height = 45px.
     * Issue #93
     */
    buildWindSVG(values, width) {
        const HEIGHT = 45;
        const maxVal = Math.max(...values);
        const MAX_WIND = Math.max(5, Math.ceil(maxVal / 5) * 5);
        const PAD = 3; // pixels from top

        const points = values.map((v, i) => {
            const x = (i / 24) * width;
            const y = HEIGHT - PAD - Math.min(1, v / MAX_WIND) * (HEIGHT - PAD * 2);
            return `${x},${y}`;
        }).join(' ');

        const lastX = ((values.length - 1) / 24) * width;
        const polygon = `${points} ${lastX},${HEIGHT} 0,${HEIGHT}`;

        const midY = HEIGHT / 2;
        // Colours from the theme (Issue #404)
        const wind = ColorUtils.themeColor('--dv-wind');
        const windLine = ColorUtils.themeColor('--dv-wind-line');
        const windText = ColorUtils.themeColor('--dv-wind-text');
        const outline = ColorUtils.themeColor('--dv-line-outline');
        const labelBand = ColorUtils.themeColor('--dv-label-band');

        return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" class="cloud-band-wind-svg">
            <polygon points="${polygon}" fill="${wind}"/>
            <!-- Mid-scale reference line: outline then dashed on top -->
            <line x1="0" y1="${midY}" x2="${width}" y2="${midY}" stroke="${outline}" stroke-width="3"/>
            <line x1="0" y1="${midY}" x2="${width}" y2="${midY}" stroke="${windLine}" stroke-width="2" stroke-dasharray="5,5"/>
            <!-- Max wind label background -->
            <rect x="2" y="2" width="44" height="14" fill="${labelBand}" rx="2"/>
            <!-- Max wind value -->
            <text x="4" y="12" font-family="monospace" font-size="12" fill="${windText}">${MAX_WIND}mph</text>
        </svg>`;
    },

    /**
     * Render the weather strips at the top of the timeline container.
     * Three strips: Clouds (gradient), Wind (area graph), Dew (gradient).
     * If cloudData is null, renders an unavailable message instead.
     * Issue #81 / #93
     */
    renderCloudStrip(container, cloudData) {
        // Remove any existing strip
        const existing = container.querySelector('.cloud-cover-strip, .cloud-unavailable');
        if (existing) existing.remove();

        if (!cloudData) {
            const unavailable = document.createElement('div');
            unavailable.className = 'cloud-unavailable';
            unavailable.textContent = 'Cloud forecast unavailable for this date';
            container.insertBefore(unavailable, container.firstChild);
            return;
        }

        const strip = document.createElement('div');
        strip.className = 'cloud-cover-strip';
        strip.id = 'cloud-cover-strip';

        const bands = [
            {
                label: 'Clouds',
                type: 'gradient',
                background: this.assembleGradient(cloudData.cloud, v => this.cloudColor(v)),
                tooltipKey: 'dv_clouds'
            },
            {
                label: 'Wind',
                type: 'wind',
                wind: cloudData.wind,
                tooltipKey: 'dv_wind'
            },
            {
                label: 'Dew',
                type: 'gradient',
                background: this.assembleGradient(cloudData.spread, v => this.dewColor(v)),
                tooltipKey: 'dv_dew'
            },
            {
                label: 'Jet Stream',
                type: 'jet',
                tooltipKey: 'dv_jet'
            }
        ];

        bands.forEach((band, i) => {
            if (i > 0) {
                const gap = document.createElement('div');
                gap.className = 'cloud-band-gap';
                strip.appendChild(gap);
            }

            const bandDiv = document.createElement('div');
            bandDiv.className = 'cloud-band';
            if (band.tooltipKey) bandDiv.dataset.tooltipKey = band.tooltipKey;

            if (band.type === 'gradient') {
                bandDiv.style.background = band.background;
            } else if (band.type === 'wind') {
                bandDiv.classList.add('cloud-band-wind');
                // SVG drawn after append when width is known
                bandDiv.dataset.windBand = 'true';
            } else if (band.type === 'jet') {
                this._fillJetBand(bandDiv, cloudData.jet);
            }

            const label = document.createElement('div');
            label.className = 'cloud-band-label cloud-band-label-title';
            label.textContent = band.label;
            bandDiv.appendChild(label);

            strip.appendChild(bandDiv);
        });

        container.insertBefore(strip, container.firstChild);

        // Draw wind SVG now that the band is in the DOM and has a width
        const windBand = strip.querySelector('[data-wind-band]');
        if (windBand && cloudData.wind) {
            this._lastWindValues = cloudData.wind;
            const w = windBand.offsetWidth || APP_CONFIG.DV_WIND_FALLBACK_WIDTH_PX;
            windBand.innerHTML += this.buildWindSVG(cloudData.wind, w);
            // Re-append label on top of SVG
            const lbl = windBand.querySelector('.cloud-band-label');
            if (lbl) windBand.appendChild(lbl);
        }
    },

    /**
     * The Jet Stream row's shading: each run's shade, blending into the next
     * over APP_CONFIG.DV_JET_BLEND_HOURS around their boundary. The shades
     * are the strip's --jet-<level> variables, so they follow the theme.
     */
    jetGradient(segments, hours) {
        const half = APP_CONFIG.DV_JET_BLEND_HOURS / 2 / hours;
        const pct = fraction => `${(fraction * 100).toFixed(3)}%`;
        const stops = segments.map(({ level, start, end }, i) => {
            const color = `var(--jet-${level.id})`;
            const from = i === 0 ? 0 : start + half;
            const to = i === segments.length - 1 ? 1 : end - half;
            return `${color} ${pct(from)}, ${color} ${pct(to)}`;
        });
        return `linear-gradient(to right, ${stops.join(', ')})`;
    },

    /**
     * The Jet Stream row: each run of hours at one level shows the level's
     * name, so the shading is never the only sign of it (Issue #500)
     */
    _fillJetBand(bandDiv, values) {
        bandDiv.classList.add('cloud-band-jet');
        if (!values) {
            const none = document.createElement('div');
            none.className = 'jet-unavailable';
            none.textContent = 'Upper-wind forecast unavailable';
            bandDiv.appendChild(none);
            return;
        }
        const segments = this.jetSegments(values);
        bandDiv.style.background = this.jetGradient(segments, values.length - 1);
        for (const { level, start, end } of segments) {
            const segment = document.createElement('div');
            segment.className = `jet-segment jet-${level.id}`;
            segment.dataset.level = level.id;
            segment.style.left = `${(start * 100).toFixed(3)}%`;
            segment.style.width = `${((end - start) * 100).toFixed(3)}%`;
            segment.textContent = level.label;
            bandDiv.appendChild(segment);
        }
    },

    /**
     * Attach event handlers
     */
    attachEventHandlers() {
        const dateInput = document.getElementById('dv-date');
        if (dateInput) {
            DateInput.attach(dateInput, () => this.recalculate());
            DateInput.attachStepButtons('dv', dateInput, () => this.recalculate());
        }
        const dvMinAltDropdown = document.getElementById('dv-min-alt-dropdown');
        if (dvMinAltDropdown) {
            Dropdown.wire(dvMinAltDropdown, {
                label: document.getElementById('dv-min-alt-label'),
                onSelect: () => this.recalculate()
            });
        }
        document.getElementById('dv-use-horizon')?.addEventListener('change', () => this.recalculate());
    },

    initControls() {
        const dateInput = document.getElementById('dv-date');
        if (dateInput) {
            DateInput.set(dateInput, this.currentData?.date ?? TimeUtils.getTonightString());
        }
        const altValue = this.currentData?.minAltitude ?? SettingsManager.getGlobalMinAltitude();
        const dvMinAltLabel = document.getElementById('dv-min-alt-label');
        if (dvMinAltLabel) dvMinAltLabel.textContent = `${altValue}°`;
        const useHorizon = document.getElementById('dv-use-horizon');
        if (useHorizon) {
            useHorizon.checked = this.currentData?.useHorizon ?? true;
        }
    },

    recalculate() {
        const dateInput = document.getElementById('dv-date');
        const dateStr = dateInput ? DateInput.value(dateInput) : '';
        const dvMinAltLabel = document.getElementById('dv-min-alt-label');
        const minAltitude = dvMinAltLabel ? parseFloat(dvMinAltLabel.textContent) : SettingsManager.getGlobalMinAltitude();
        const useHorizon = document.getElementById('dv-use-horizon')?.checked ?? true;
        const locationName = SettingsManager.getSelectedLocation();

        // Ensure a target is set
        if (typeof VisibilityTargets !== 'undefined' && !VisibilityTargets.currentTarget) {
            VisibilityTargets.loadLastTarget();
        }
        if (typeof VisibilityTargets !== 'undefined' && !VisibilityTargets.currentTarget) {
            const defaultTarget = DataManager.getTarget(APP_CONFIG.DEFAULT_TARGET);
            // Through setCurrentTarget, so every view is told (Issue #425)
            if (defaultTarget) VisibilityTargets.setCurrentTarget(defaultTarget);
        }

        const target = VisibilityTargets?.currentTarget;
        if (!target || !locationName || !dateStr) return;

        const skyglowData = DailyVisibilityCalculations.assembleSkyglowData(
            target, dateStr, locationName, minAltitude, useHorizon
        );
        if (!skyglowData) {
            UIManager.showToast('Location not found', 'error');
            return;
        }

        this.currentData = skyglowData;
        this.performAnalysis(skyglowData);
    },

    /**
     * Perform daily visibility analysis - main entry point
     */
    performAnalysis(data) {
        const messageDiv = document.getElementById('daily-visibility-message');

        // A minor planet's orbit is fetched when missing or a week old, and
        // the night worked out again with it (Issue #462)
        if (data.target) {
            MinorPlanetOrbits.refresh([data.target]).then(changed => {
                if (changed && this.currentData === data) this.recalculate();
            });
        }

        // The sun doesn't set, or a minor planet has no orbit: say so in
        // place of the night, so no earlier night is left on screen under
        // this date (Issues #376, #462)
        if (data.noNight || data.noPosition) {
            const card = document.createElement('div');
            card.className = 'card';
            const body = document.createElement('div');
            body.className = 'card-body';
            body.textContent = data.noPosition
                ? `${data.target.object}: ${MinorPlanetOrbits.noPositionText(data.target)}`
                : `The sun doesn't set at ${data.locationName} on ${TimeUtils.formatDisplayDate(data.date)}, so there's no night to show.`;
            card.appendChild(body);
            messageDiv?.replaceChildren(card);
            if (messageDiv) messageDiv.style.display = 'block';
            document.getElementById('info-cards-container').hidden = true;
            document.getElementById('timeline-section').hidden = true;
            return;
        }

        // Hide message, show content
        if (messageDiv) messageDiv.style.display = 'none';

        // Show analysis sections
        document.getElementById('info-cards-container').hidden = false;
        document.getElementById('timeline-section').hidden = false;

        // Build title — target name and common name only, no date
        let titleText = data.targetName;
        if (data.commonName && data.commonName.trim()) {
            titleText += ` (${data.commonName})`;
        }

        document.getElementById('analysis-title').textContent = titleText;

        // Populate information cards
        this.populateMoonDetails(data);
        this.populateTargetDetails(data);
        this.populateSeparationDetails(data);

        // Generate gradient timeline
        this.generateGradientTimeline(data);
    },

    /** Whether the night's data places the target: a moving target's ra is its track (Issue #462) */
    hasCoords(data) {
        return typeof data.ra === 'function' || (!isNaN(data.ra) && !isNaN(data.dec));
    },

    /**
     * Fill an info card with label/value rows. A row with a null label
     * is a note spanning both columns.
     */
    renderCardRows(containerId, rows) {
        const container = document.getElementById(containerId);
        container.replaceChildren();
        for (const [label, value] of rows) {
            const valueEl = document.createElement('span');
            valueEl.className = 'dv-card-value';
            valueEl.textContent = value;
            if (label === null) {
                valueEl.classList.add('dv-card-note');
            } else {
                const labelEl = document.createElement('span');
                labelEl.className = 'dv-card-label';
                labelEl.textContent = `${label}:`;
                container.appendChild(labelEl);
            }
            container.appendChild(valueEl);
        }
    },

    /**
     * Populate Moon Details card
     */
    populateMoonDetails(data) {
        const moonPhase = getNightMoonPhase(data.duskJD, data.dawnJD);
        const moonCard = document.getElementById('dv-moon-details');
        if (moonCard) moonCard.dataset.emoji = moonPhase.phaseEmoji;

        const rows = [
            ['Phase', moonPhase.phaseName],
            ['Illuminated', `${Math.round(moonPhase.illumination)}%`]
        ];
        // Rise and Set in time order: the moon often sets before it rises
        const events = [['Rise', data.moonRiseSet.moonrise], ['Set', data.moonRiseSet.moonset]]
            .filter(([, jd]) => jd)
            .sort(([, a], [, b]) => a - b);
        for (const [label, jd] of events) {
            rows.push([label, TimeUtils.formatLocalTimeWithDate(jdToDate(jd), data)]);
        }
        if (!data.moonRiseSet.moonrise && !data.moonRiseSet.moonset) {
            rows.push([null, 'No rise/set during observation']);
        }
        this.renderCardRows('dv-moon-rows', rows);
    },

    /**
     * Populate Target Details card
     */
    populateTargetDetails(data) {
        const targetRA = data.ra;
        const targetDEC = data.dec;
        const latitude = data.latitude;
        const longitude = data.longitude;
        const hasCoords = this.hasCoords(data);

        const rows = [['Min altitude', `${data.minAltitude}°`]];
        // The window the card covers, on a night without astronomical darkness (Issue #376)
        const windowNote = DARK_WINDOWS[data.darkness].note;
        if (windowNote) rows.unshift([null, windowNote]);
        // A near-Earth object's position is approximate this close (Issue #462)
        const closeNote = MinorPlanetOrbits.closeApproachNote(targetRA, data.duskJD);
        if (closeNote) rows.unshift([null, closeNote]);

        // Rise time
        if (data.neverRises) {
            rows.push(['Rise', 'Never rises']);
        } else if (data.riseJD) {
            rows.push(['Rise', TimeUtils.formatLocalTimeWithDate(jdToDate(data.riseJD), data)]);
        } else {
            rows.push(['Rise', 'Before dusk']);
        }

        // Set time
        if (data.neverRises) {
            rows.push(['Set', '—']);
        } else if (data.setJD) {
            rows.push(['Set', TimeUtils.formatLocalTimeWithDate(jdToDate(data.setJD), data)]);
        } else {
            rows.push(['Set', 'After dawn']);
        }

        // The night's other stretches above min altitude: Rise and Set are
        // the longest's, as the Optimizer's Window (Issues #251, #380)
        if (data.otherStretches.length > 0) {
            rows.push(['Also up', data.otherStretches.map(st =>
                `${TimeUtils.formatLocalTime(jdToDate(st.startJD), data)}–${TimeUtils.formatLocalTime(jdToDate(st.endJD), data)}`).join(', ')]);
        }

        // Peak altitude within the observation window (Issue #317: found directly, not scanned)
        const peak = hasCoords && data.duskJD && data.dawnJD ? getPeakAltitude(data.duskJD, data.dawnJD, targetRA, targetDEC, latitude, longitude) : null;

        if (peak) {
            const peakTimeStr = TimeUtils.formatLocalTime(jdToDate(peak.jd), data);

            rows.push(['Peak altitude', `${peak.altitude.toFixed(1)}° at ${peakTimeStr}`]);
        } else {
            rows.push(['Peak altitude', 'N/A']);
        }

        rows.push(['Blocked', data.blockedMinutes > 0 ? `${data.blockedMinutes} min` : '—']);

        this.renderCardRows('dv-target-rows', rows);
    },

    /**
     * Populate Target-Moon Separation card: the moon dial at the Moon's
     * closest approach to the target during the target's night (Issue #425)
     */
    populateSeparationDetails(data) {
        // Start: target rise if it's after dusk, otherwise dusk
        const riseTime = (data.riseJD && data.riseJD >= data.duskJD) ? data.riseJD : data.duskJD;

        // End: target set if it's before dawn, otherwise dawn
        const setTime = (data.setJD && data.setJD <= data.dawnJD) ? data.setJD : data.dawnJD;

        // Closest approach over the target's stretch of the night, found as
        // the Imaging Log and Yearly find it; the whole night when the
        // stretch falls outside it (Issue #425)
        const [startJD, endJD] = riseTime <= setTime ? [riseTime, setTime] : [data.duskJD, data.dawnJD];
        const separation = getMinMoonSeparation(startJD, endJD, data.ra, data.dec, data.latitude, data.longitude, -90);

        const moonPhase = getNightMoonPhase(data.duskJD, data.dawnJD);
        // Sampled at the same point of every night so the dial steps evenly
        const dialJD = (riseTime + setTime) / 2;
        const target = positionAt(data.ra, data.dec, dialJD);
        const night = {
            moonUp: data.moonUp,
            separation: separation,
            longitudeOffset: getMoonLongitudeOffset(dialJD, target.ra, target.dec),
            eclipticLatitude: getEclipticCoordinates(target.ra, target.dec).latitude,
            illumination: moonPhase.illumination,
            waxing: moonPhase.phase < 180,
            latitude: data.latitude
        };
        DVMoonDial.update(document.getElementById('dv-moon-dial'), night);

        // The Optimizer's Moon score for the same stretch (Issue #528), always
        // for broadband: this view has no Filter choice (Issue #527)
        const moonSamples = getMoonSamples(data.duskJD, data.dawnJD, APP_CONFIG.MOON_SCORE_STEP_MINUTES / 1440,
            data.latitude, data.longitude, data.elevation).filter(m => m.jd >= startJD && m.jd <= endJD);
        const moonScore = getMoonScore(moonSamples, moonPhase.illumination, data.ra, data.dec, data.latitude, data.longitude);
        document.getElementById('dv-moon-interference').textContent = DVMoonDial.interferenceLevel(moonScore);
    },

    /**
     * Generate gradient timeline (using original algorithm from skyglow.html)
     * Timeline always spans from noon on observation date to noon the next day
     */
    generateGradientTimeline(data) {
        const container = document.getElementById('timeline-container');
        const labelsContainer = document.getElementById('timeline-labels');

        // Clear containers
        container.innerHTML = '';
        labelsContainer.innerHTML = '';

        // Noon to noon in the location's time, the window calculateSingleDay
        // searched (Issue #425)
        const [year, month, day] = data.date.split('-').map(Number);
        const isDST = SettingsManager.isDSTOnDate(new Date(year, month - 1, day), data);
        const { startJD: timelineStartJD, endJD: timelineEndJD } = getNoonToNoonWindow(data.date, data.timezone, isDST);
        const timelineDuration = timelineEndJD - timelineStartJD;

        // Create timeline data structure
        const timelineData = {
            timelineStartJD,
            timelineEndJD,
            duskJD: data.duskJD,
            dawnJD: data.dawnJD,
            targetRises: data.timelineCrossings.rises,
            targetSets: data.timelineCrossings.sets,
            moonriseJD: data.moonRiseSet.moonrise,
            moonsetJD: data.moonRiseSet.moonset,
            jdToTimelinePercent: (jd) => {
                if (!jd) return null;
                return ((jd - timelineStartJD) / timelineDuration) * 100;
            }
        };

        // The timeline div, styled in daily-visibility.css; its height, which
        // the markers and overlays share, is the drawing's (Issue #425)
        const timelineDiv = document.createElement('div');
        timelineDiv.id = 'timeline-gradient';
        timelineDiv.style.setProperty('--dv-timeline-height', APP_CONFIG.DV_TIMELINE_HEIGHT_PX + 'px');
        timelineDiv.classList.toggle('below-cloud-strip', APP_CONFIG.FEATURES.CLOUD_COVER);

        // Store JD bounds as data attributes for other functions to use
        timelineDiv.dataset.startJd = timelineStartJD;
        timelineDiv.dataset.endJd = timelineEndJD;

        container.appendChild(timelineDiv);

        // Generate gradient using original algorithm
        this.createMoonlightImpactGradient(timelineData, timelineDiv, data);

        // Add markers using original algorithm
        this.createMarkersForTimeline('timeline-gradient', timelineData, data);

        // Create time labels
        this.createLabelsForTimeline(labelsContainer, timelineData, data);

        // After creating the gradient and markers, add the altitude curve
        this.drawTargetAltitudeCurve(timelineDiv, timelineData, data);
        this.drawMinimumAltitudeLine(timelineDiv, data.minAltitude, data);

        // Cloud cover strip — Issue #81
        if (APP_CONFIG.FEATURES.CLOUD_COVER) {
            const location = DataManager.getLocation(data.locationName);
            if (location) {
                const requestId = ++this._cloudRequestId;
                this.fetchCloudData(location.latitude, location.longitude, data.date)
                    .then(cloudData => {
                        // A newer timeline has been drawn since; its own request fills the strip (Issue #308)
                        if (requestId !== this._cloudRequestId) return;
                        this.renderCloudStrip(container, cloudData);
                    });
            }
        }
    },

    /**
     * Create moonlight impact gradient (original algorithm from skyglow.html)
     */
    createMoonlightImpactGradient(timelineData, timeline, data) {
        const targetRA = data.ra;
        const targetDEC = data.dec;
        const latitude = data.latitude;
        const longitude = data.longitude;

        // The sky's colours from the theme (Issue #404)
        const skyDark = ColorUtils.themeColor('--dv-sky-dark');
        const skyBright = ColorUtils.themeColor('--dv-sky-bright');

        if (!this.hasCoords(data)) {
            timeline.style.background = `linear-gradient(to right, ${skyDark}, ${ColorUtils.mix(skyDark, skyBright, APP_CONFIG.DV_SKY_DIM_FRACTION)}, ${skyBright})`;
            return;
        }

        // Gradient stops across the timeline
        const strategicPoints = [];
        for (let i = 0; i <= APP_CONFIG.DV_GRADIENT_STOPS; i++) {
            const fraction = i / APP_CONFIG.DV_GRADIENT_STOPS;
            const currentJD = timelineData.timelineStartJD + fraction * (timelineData.timelineEndJD - timelineData.timelineStartJD);

            const sunPos = getSunPosition(currentJD);
            const sunAltitude = getAltitude(currentJD, sunPos.ra, sunPos.dec, latitude, longitude);

            const [moon] = getMoonSamples(currentJD, currentJD, 1, latitude, longitude, data.elevation);
            const target = positionAt(targetRA, targetDEC, currentJD);
            const moonlight = moon.up
                ? getMoonlight(getMoonPhase(currentJD).illumination,
                    getAngularSeparation(target.ra, target.dec, moon.ra, moon.dec),
                    moon.altitude, getAltitude(currentJD, target.ra, target.dec, latitude, longitude))
                : 0;
            const quality = calculateSkyLight(moonlight, sunAltitude);

            strategicPoints.push({
                position: fraction * 100,
                quality: quality
            });
        }

        // Create gradient with strategic color stops (original algorithm)
        const gradientStops = strategicPoints.map(point => {
            return `${ColorUtils.mix(skyDark, skyBright, 1 - point.quality)} ${point.position}%`;
        });

        const gradient = `linear-gradient(to right, ${gradientStops.join(', ')})`;
        timeline.style.background = gradient;
    },

    /**
     * Create 'bar graph' markers for timeline
     */
    createMarkersForTimeline(timelineId, timelineData, data) {
        const timeline = document.getElementById(timelineId);

        // Clear existing markers first
        const existingMarkers = timeline.querySelectorAll('.time-marker');
        existingMarkers.forEach(marker => marker.remove());

        const addMarker = (jd, icon, label) => {
            if (!jd) return;

            const position = timelineData.jdToTimelinePercent(jd);
            if (position === null || position < 0 || position > 100) return;

            const timeString = TimeUtils.formatLocalTime(jdToDate(jd), data);

            const marker = document.createElement('div');
            marker.className = 'time-marker';
            marker.style.left = position + '%';
            marker.setAttribute('data-icon', icon);
            marker.setAttribute('data-time', timeString);
            marker.title = label;
            timeline.appendChild(marker);
        };

        // Add markers for all events
        addMarker(timelineData.duskJD, '☀️↓', DARK_WINDOWS[data.darkness].dusk);
        addMarker(timelineData.dawnJD, '☀️↑', DARK_WINDOWS[data.darkness].dawn);
        timelineData.targetRises.forEach(jd => addMarker(jd, '✨↑', 'Target Rise'));
        timelineData.targetSets.forEach(jd => addMarker(jd, '✨↓', 'Target Set'));
        addMarker(timelineData.moonriseJD, '🌙↑', 'Moonrise');
        addMarker(timelineData.moonsetJD, '🌙↓', 'Moonset');
    },

    /**
     * Hour labels, each where its local clock hour occurs
     */
    createLabelsForTimeline(labelsContainer, timelineData, data) {
        labelsContainer.innerHTML = '';
        const labels = DailyVisibilityCalculations.hourLabels(timelineData.timelineStartJD, timelineData.timelineEndJD, data);
        for (const { fraction, text } of labels) {
            const label = document.createElement('div');
            label.className = 'timeline-label';
            label.style.left = `${fraction * 100}%`;
            label.textContent = text;
            labelsContainer.appendChild(label);
        }
    },

    /**
     * Draw target altitude curve on the timeline
     */
    drawTargetAltitudeCurve(timeline, timelineData, data) {
        const targetRA = data.ra;
        const targetDEC = data.dec;
        const latitude = data.latitude;
        const longitude = data.longitude;
        const minAltitude = data.minAltitude;
        const altitudeOutline = '5';       // width in pixels
        const altitudeLine = '2';          // width in pixels

        if (!this.hasCoords(data)) return;

        // Check if horizon usage is enabled
        const useHorizon = data?.useHorizon ?? true;

        // Get location horizon data (only if enabled)
        const location = DataManager.getLocation(data.locationName);
        const horizonArray = (useHorizon && location) ? location.horizon : null;

        // Sample altitude at many points across the timeline
        const numPoints = APP_CONFIG.DV_ALTITUDE_CURVE_SAMPLES;
        const points = [];

        for (let i = 0; i <= numPoints; i++) {
            const fraction = i / numPoints;
            const currentJD = timelineData.timelineStartJD + fraction * (timelineData.timelineEndJD - timelineData.timelineStartJD);
            const altitude = getAltitude(currentJD, targetRA, targetDEC, latitude, longitude);
            const azimuth = getAzimuth(currentJD, targetRA, targetDEC, latitude, longitude);

            // Check if target is visible (above both min altitude and horizon)
            const isVisible = isAboveHorizon(altitude, azimuth, minAltitude, horizonArray);

            // Convert altitude (0-90°) to Y position (bottom to top of timeline)
            const yPosition = APP_CONFIG.DV_TIMELINE_HEIGHT_PX - (altitude / 90) * APP_CONFIG.DV_TIMELINE_HEIGHT_PX;
            const xPosition = fraction * 100; // Percentage

            points.push({
                x: xPosition,
                y: Math.max(0, Math.min(APP_CONFIG.DV_TIMELINE_HEIGHT_PX, yPosition)),
                isVisible: isVisible
            });
        }

        // Create SVG overlay
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.classList.add('timeline-overlay');
        svg.setAttribute('viewBox', '0 0 100 ' + APP_CONFIG.DV_TIMELINE_HEIGHT_PX);
        svg.setAttribute('preserveAspectRatio', 'none');

        // Create path segments (break path when not visible)
        let currentSegment = [];
        const segments = [];

        for (let i = 0; i < points.length; i++) {
            const point = points[i];

            if (point.isVisible) {
                currentSegment.push(point);
            } else {
                // End current segment and start new one
                if (currentSegment.length > 0) {
                    segments.push(currentSegment);
                    currentSegment = [];
                }
            }
        }

        // Add final segment if any
        if (currentSegment.length > 0) {
            segments.push(currentSegment);
        }

        // Draw each segment
        segments.forEach(segment => {
            if (segment.length < 2) return; // Need at least 2 points for a line

            const pathData = segment.map((p, i) => {
                return `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`;
            }).join(' ');

            // Draw the outline (thicker)
            const outlinePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            outlinePath.setAttribute('d', pathData);
            outlinePath.setAttribute('fill', 'none');
            outlinePath.setAttribute('stroke', ColorUtils.themeColor('--dv-line-outline'));
            outlinePath.setAttribute('stroke-width', altitudeOutline);
            outlinePath.setAttribute('vector-effect', 'non-scaling-stroke');
            svg.appendChild(outlinePath);

            // Draw the altitude line (on top)
            const linePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            linePath.setAttribute('d', pathData);
            linePath.setAttribute('fill', 'none');
            linePath.setAttribute('stroke', ColorUtils.themeColor('--dv-altitude-line'));
            linePath.setAttribute('stroke-width', altitudeLine);
            linePath.setAttribute('vector-effect', 'non-scaling-stroke');
            svg.appendChild(linePath);
        });

        timeline.appendChild(svg);
    },


    /**
     * Draw merged minimum altitude and horizon line
     * Shows the effective minimum: max(minAltitude, horizonElevation) at each azimuth.
     * Point list is built geometrically (see getHorizonLineSamples in astro-target.js) rather than
     * by fixed-rate sampling, so narrow horizon features are never missed.
     */
    drawMinimumAltitudeLine(timeline, minAltitude, data) {
        // Check if horizon usage is enabled
        const useHorizon = data?.useHorizon ?? true; // Default to true
        const location = DataManager.getLocation(data.locationName);
        const horizonArray = (useHorizon && location) ? location.horizon : null;
        const targetRA = data.ra;
        const targetDEC = data.dec;
        const latitude = data.latitude;
        const longitude = data.longitude;
        if (!this.hasCoords(data)) return;
        // Get timeline bounds from the timeline div
        const timelineStartJD = parseFloat(timeline.dataset.startJd);
        const timelineEndJD = parseFloat(timeline.dataset.endJd);
        if (isNaN(timelineStartJD) || isNaN(timelineEndJD)) return;

        // Build sample list geometrically (no fixed-rate sampling)
        let samples;
        if (!horizonArray || horizonArray.length === 0) {
            // No horizon in play: flat line at minAltitude, two points suffice
            samples = [
                { jd: timelineStartJD, elev: minAltitude },
                { jd: timelineEndJD, elev: minAltitude }
            ];
        } else {
            samples = getHorizonLineSamples(
                horizonArray, minAltitude,
                timelineStartJD, timelineEndJD,
                targetRA, targetDEC, latitude, longitude
            );
        }

        // Convert (jd, elev) samples to chart points
        const timelineDuration = timelineEndJD - timelineStartJD;
        const points = samples.map(s => {
            const fraction = (s.jd - timelineStartJD) / timelineDuration;
            const effectiveMin = Math.max(minAltitude, s.elev);
            const yPosition = APP_CONFIG.DV_TIMELINE_HEIGHT_PX - (effectiveMin / 90) * APP_CONFIG.DV_TIMELINE_HEIGHT_PX;
            return {
                x: fraction * 100,
                y: Math.max(0, Math.min(APP_CONFIG.DV_TIMELINE_HEIGHT_PX, yPosition))
            };
        });

        // Create SVG for min altitude line
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.classList.add('timeline-overlay');
        svg.setAttribute('viewBox', '0 0 100 ' + APP_CONFIG.DV_TIMELINE_HEIGHT_PX);
        svg.setAttribute('preserveAspectRatio', 'none');
        // Create path
        const pathData = points.map((p, i) => {
            return `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`;
        }).join(' ');
        // Draw the outline (thicker)
        const outlinePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        outlinePath.setAttribute('d', pathData);
        outlinePath.setAttribute('fill', 'none');
        outlinePath.setAttribute('stroke', ColorUtils.themeColor('--dv-line-outline'));
        outlinePath.setAttribute('stroke-width', 3);
        outlinePath.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(outlinePath);
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', pathData);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', ColorUtils.themeColor('--dv-min-alt-line'));
        path.setAttribute('stroke-width', '2');
        path.setAttribute('stroke-dasharray', '5,5'); // Dashed line
        path.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(path);
        timeline.appendChild(svg);
    },

};
