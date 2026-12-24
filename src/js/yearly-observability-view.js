/**
 * yearly-observability-view.js
 * Yearly Observability View - displays annual altitude graphs. The numbers
 * come from YearlyObservabilityCalculations.
 */

const YearlyObservabilityView = {
    followsCurrentTarget: true,     // redraws on current-target-changed
    showsTargetData: true,          // re-renders on targets-updated / best-months-updated
    _resizeObserver: null,
    currentTarget: null,
    lastGraphData: null,

    /**
     * Render the yearly observability view
     */
    render(container) {
        const template = document.getElementById('yo-view-template');
        const content = template.content.cloneNode(true);
        container.innerHTML = '';
        container.appendChild(content);

        // The template's label reads 35°; start from Settings' Min Altitude,
        // which getYearlyInputs reads from the label (Issue #333)
        const yoLabel = document.getElementById('yo-min-alt-label');
        if (yoLabel) yoLabel.textContent = `${SettingsManager.getGlobalMinAltitude()}°`;

        MoonFilterDropdown.wire(document.getElementById('yo-moon-filter-dropdown'), () => this.calculateYearly());

        // Render from cache if available (pre-calculated before navigation) — no blink
        const cached = this.lastGraphData;
        if (cached) {
            this.displayYearlyObservabilityGraph(cached.altitudeData, cached.inputs);
        } else {
            // Fallback — direct navigation or page refresh
            if (typeof VisibilityTargets !== 'undefined' && !VisibilityTargets.currentTarget) {
                VisibilityTargets.loadLastTarget();
            }
            if (typeof VisibilityTargets !== 'undefined' && !VisibilityTargets.currentTarget) {
                const defaultTarget = DataManager.getTarget(APP_CONFIG.DEFAULT_TARGET);
                // Through setCurrentTarget, so this view holds it too (Issue #333)
                if (defaultTarget) VisibilityTargets.setCurrentTarget(defaultTarget);
            }
            setTimeout(() => this.calculateYearly(), 0);
        }

        // Re-render graph on resize without recalculating — Issue #87
        const graphContainer = container.querySelector('#yearly-observability-graph');
        if (graphContainer && typeof ResizeObserver !== 'undefined') {
            if (this._resizeObserver) {
                this._resizeObserver.disconnect();
                this._resizeObserver = null;
            }
            let resizeTimer = null;
            this._resizeObserver = new ResizeObserver(() => {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => {
                    const cached = this.lastGraphData;
                    if (cached) {
                        this.renderYearlyObservabilityGraph(cached.altitudeData, cached.inputs);
                    }
                }, APP_CONFIG.RESIZE_REDRAW_DELAY_MS);
            });
            this._resizeObserver.observe(graphContainer);
        }

        if (!this._locationChangedHandler) {
            this._locationChangedHandler = () => this.calculateYearly();
            document.addEventListener('selected-location-changed', this._locationChangedHandler);
        }
        // The graph takes the theme's colors when drawn (Issue #443)
        if (!this._appearanceHandler) {
            this._appearanceHandler = () => {
                const cached = this.lastGraphData;
                if (cached) this.renderYearlyObservabilityGraph(cached.altitudeData, cached.inputs);
            };
            document.addEventListener('appearance-changed', this._appearanceHandler);
        }
        if (!this._targetChangedHandler) {
            this._targetChangedHandler = () => this.calculateYearly();
            document.addEventListener('current-target-changed', this._targetChangedHandler);
        }
        if (!this._minAltitudeChangedHandler) {
            this._minAltitudeChangedHandler = (e) => {
                const label = document.getElementById('yo-min-alt-label');
                if (label) label.textContent = `${e.detail.altitude}°`;
                this.calculateYearly();
            };
            document.addEventListener('min-altitude-changed', this._minAltitudeChangedHandler);
        }
    },

    /**
     * Cleanup when view is destroyed
     */
    destroy() {
        // The listeners go with the view, so a cached graph can't follow a
        // change made elsewhere; render() recalculates unless
        // createYearlyObservabilityChart cached one just now (Issue #379)
        this.lastGraphData = null;
        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
            this._resizeObserver = null;
        }
        if (this._locationChangedHandler) {
            document.removeEventListener('selected-location-changed', this._locationChangedHandler);
            this._locationChangedHandler = null;
        }
        if (this._appearanceHandler) {
            document.removeEventListener('appearance-changed', this._appearanceHandler);
            this._appearanceHandler = null;
        }
        if (this._targetChangedHandler) {
            document.removeEventListener('current-target-changed', this._targetChangedHandler);
            this._targetChangedHandler = null;
        }
        if (this._minAltitudeChangedHandler) {
            document.removeEventListener('min-altitude-changed', this._minAltitudeChangedHandler);
            this._minAltitudeChangedHandler = null;
        }
    },

    /**
     * Get inputs for yearly calculation
     */
    getYearlyInputs() {
        // Get location from sidebar dropdown
        const locationName = SettingsManager.getSelectedLocation();
        const location = DataManager.getLocation(locationName);

        // The view's dropdown while it's open; Settings Min Altitude when entering the view
        const yoLabel = document.getElementById('yo-min-alt-label');
        const minAltitude = yoLabel ? parseFloat(yoLabel.textContent) : SettingsManager.getGlobalMinAltitude();
        // A moving target's track, placing it on each night (Issue #462)
        const position = this.currentTarget ? MinorPlanetOrbits.positionOf(this.currentTarget, location) : null;

        return {
            targetName: this.currentTarget ? this.currentTarget.object : '',
            targetCommonName: this.currentTarget ? this.currentTarget.common : null,
            targetType: this.currentTarget ? this.currentTarget.type : null,
            ra: position?.ra ?? null,
            dec: position?.dec ?? null,
            latitude: location ? location.latitude : null,
            longitude: location ? location.longitude : null,
            elevation: location ? location.elevation : null,
            timezone: location ? location.timezone : null,
            timeZone: location ? location.timeZone : null,
            minAltitude: minAltitude,
            moonFilter: SettingsManager.getMoonFilter(),
            showTargetAltitude: true,
            showMinAltitude: true,
            showSkyglow: true
        };
    },

    /**
     * Calculate and display yearly altitude
     */
    calculateYearly() {
        const inputs = this.getYearlyInputs();

        // Validate yearly-specific inputs (no date needed)
        if (!inputs.targetName) {
            UIManager.showToast('Please select a target', 'error');
            return;
        }

        // A minor planet's orbit is fetched when missing or a week old, and
        // the year worked out again with it; till then the graph says why
        // there's none (Issue #462)
        const target = this.currentTarget;
        MinorPlanetOrbits.refresh([target]).then(fetched => {
            if (fetched && this.currentTarget === target) this.calculateYearly();
        });
        if (inputs.ra === null && MinorPlanetOrbits.needsOrbit(target)) {
            this.showNoPosition(target);
            return;
        }

        if (typeof inputs.ra !== 'function' && (isNaN(inputs.ra) || isNaN(inputs.dec))) {
            UIManager.showToast('Please select a valid target with coordinates', 'error');
            return;
        }

        if (isNaN(inputs.latitude) || inputs.latitude < -90 || inputs.latitude > 90) {
            UIManager.showToast('Latitude must be between -90 and 90 degrees', 'error');
            return;
        }

        if (isNaN(inputs.longitude) || inputs.longitude < -180 || inputs.longitude > 180) {
            UIManager.showToast('Longitude must be between -180 and 180 degrees', 'error');
            return;
        }

        if (isNaN(inputs.timezone) || inputs.timezone < -12 || inputs.timezone > 14) {
            UIManager.showToast('Timezone must be between -12 and +14 hours', 'error');
            return;
        }

        if (isNaN(inputs.minAltitude) || inputs.minAltitude < 0 || inputs.minAltitude > 90) {
            UIManager.showToast('Minimum altitude must be between 0 and 90 degrees', 'error');
            return;
        }

        // Calculate altitude data for a year of nights
        const altitudeData = YearlyObservabilityCalculations.calculateYearlyAltitudeData(inputs);

        // Display the yearly observability graph
        this.displayYearlyObservabilityGraph(altitudeData, inputs);
    },

    /** In place of the graph: why a minor planet has no position (Issue #462) */
    showNoPosition(target) {
        this.lastGraphData = null;
        const targetNameEl = document.getElementById('yo-target-name');
        if (targetNameEl) targetNameEl.textContent = target.object + (target.common ? ` (${target.common})` : '');
        const subtitleEl = document.getElementById('yo-subtitle');
        if (subtitleEl) subtitleEl.textContent = MinorPlanetOrbits.noPositionText(target);
        document.getElementById('yearly-observability-graph')?.replaceChildren();
    },

    /**
     * Display yearly observability graph overlay
     */
    displayYearlyObservabilityGraph(altitudeData, inputs) {
        const graphContainer = document.getElementById('yearly-observability-graph');

        if (!graphContainer) {
            console.error('Yearly observability graph container not found');
            return;
        }

        // A peak below Min Altitude never meets it (Issue #378)
        const peak = altitudeData.maxAltitude;
        const peakAltitudeStr = peak !== null && peak >= inputs.minAltitude
            ? `Peak altitude of ${peak.toFixed(1)}°`
            : 'Never meets criteria';

        // Format best month and observable range
        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                            'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const selectedLocation = SettingsManager.getSelectedLocation();
        const currentTarget = this.currentTarget;
        let bestMonthStr = '';
        if (currentTarget && selectedLocation) {
            const bestMonth = currentTarget.bestMonth?.[selectedLocation];
            const visibilityStart = currentTarget.visibilityStart?.[selectedLocation];
            const visibilityEnd = currentTarget.visibilityEnd?.[selectedLocation];
            if (bestMonth) {
                bestMonthStr = `Best month: ${monthNames[bestMonth - 1]}`;
                if (visibilityStart) {
                    let endMonth = visibilityEnd > 12 ? visibilityEnd - 12 : visibilityEnd;
                    bestMonthStr += ` · Observable: ${monthNames[visibilityStart - 1]}–${monthNames[endMonth - 1]}`;
                }
            }
        }

        // Populate header elements
        const targetNameEl = document.getElementById('yo-target-name');
        if (targetNameEl) {
            targetNameEl.textContent = inputs.targetName + (inputs.targetCommonName ? ' (' + inputs.targetCommonName + ')' : '');
        }

        const subtitleEl = document.getElementById('yo-subtitle');
        if (subtitleEl) {
            subtitleEl.innerHTML = peakAltitudeStr + (bestMonthStr ? ' &nbsp;·&nbsp; ' + bestMonthStr : '');
        }

        const yoDropdown = document.getElementById('yo-min-alt-dropdown');
        const yoMenu = document.getElementById('yo-min-alt-menu');
        const yoLabel = document.getElementById('yo-min-alt-label');

        if (yoDropdown && yoMenu && yoLabel) {
            // Set initial label
            const currentVal = inputs.minAltitude;
            const initialItem = yoMenu.querySelector(`[data-value="${currentVal}"]`);
            if (initialItem) yoLabel.textContent = initialItem.textContent;

            // Only attach listeners once
            if (!yoDropdown._listenerAttached) {
                yoDropdown._listenerAttached = true;
                Dropdown.wire(yoDropdown, {
                    label: yoLabel,
                    onSelect: () => {
                        if (typeof VisibilityTargets !== 'undefined' && VisibilityTargets.currentTarget) {
                            YearlyObservabilityView.currentTarget = VisibilityTargets.currentTarget;
                        }
                        YearlyObservabilityView.calculateYearly();
                    }
                });
            }
        }

        // Store data for theme change re-rendering
        this.lastGraphData = {
            altitudeData: altitudeData,
            inputs: inputs
        };

        // Render the graph
        this.renderYearlyObservabilityGraph(altitudeData, inputs);
    },

    /**
     * The nights that start each month of the graph's year (Issue #425)
     * @param {Array<{dayIndex:number, date:Date}>} data - The year's nights
     * @returns {Array<{dayIndex:number, monthIndex:number, year:number}>}
     */
    monthStarts(data) {
        return data.filter(d => d.date.getDate() === 1)
            .map(d => ({ dayIndex: d.dayIndex, monthIndex: d.date.getMonth(), year: d.date.getFullYear() }));
    },

    /**
     * Render the yearly observability SVG graph
     */
    renderYearlyObservabilityGraph(altitudeData, inputs) {
        const container = document.getElementById('yearly-observability-graph');
        if (!container) return;

        // Get CSS variables for theme support
        const computedStyle = getComputedStyle(document.documentElement);
        const bgColor = computedStyle.getPropertyValue('--bg-color').trim();
        const textColor = computedStyle.getPropertyValue('--text-color').trim();
        const textSecondary = computedStyle.getPropertyValue('--text-secondary').trim();
        // The graph's colours from the theme (Issue #404)
        const colors = {
            nightBest: computedStyle.getPropertyValue('--yo-night-best').trim(),
            nightWorst: computedStyle.getPropertyValue('--yo-night-worst').trim(),
            line: computedStyle.getPropertyValue('--dv-altitude-line').trim(),
            outline: computedStyle.getPropertyValue('--dv-line-outline').trim(),
            minAlt: computedStyle.getPropertyValue('--dv-min-alt-line').trim(),
            fullMoon: computedStyle.getPropertyValue('--yo-full-moon').trim(),
            today: computedStyle.getPropertyValue('--yo-today').trim()
        };
        const borderColor = computedStyle.getPropertyValue('--border-color').trim();

        // Use actual container width for responsive rendering — Issue #87;
        // its padding taken from its style (Issue #425)
        const containerStyle = getComputedStyle(container);
        const containerPadding = parseFloat(containerStyle.paddingLeft) + parseFloat(containerStyle.paddingRight);
        const containerWidth = container.clientWidth || APP_CONFIG.YEARLY_GRAPH_FALLBACK_WIDTH_PX;
        const width = Math.max(APP_CONFIG.YEARLY_GRAPH_MIN_WIDTH_PX, containerWidth - containerPadding);
        const height = APP_CONFIG.YEARLY_GRAPH_HEIGHT_PX;
        const padding = { top: 20, right: 20, bottom: 40, left: 20 };
        const graphWidth = width - padding.left - padding.right;
        const graphHeight = height - padding.top - padding.bottom;

        // Create SVG
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', width);
        svg.setAttribute('height', height);
        svg.classList.add('yo-graph-svg');

        // Background
        const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        background.setAttribute('width', width);
        background.setAttribute('height', height);
        background.setAttribute('fill', bgColor);
        svg.appendChild(background);

        // Create graph area with grid lines
        const graphGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        graphGroup.setAttribute('transform', `translate(${padding.left}, ${padding.top})`);
        svg.appendChild(graphGroup);

        // Month labels and grid lines for rolling 12 months, placed on the
        // nights that start each month, so a 29 February is counted (Issue #425)
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const dayCount = altitudeData.data.length;

        this.monthStarts(altitudeData.data).forEach(({ dayIndex, monthIndex, year: currentYear }, i) => {
            const x = (dayIndex / dayCount) * graphWidth;

            // Draw vertical grid line at month start
            const gridLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            gridLine.setAttribute('x1', x);
            gridLine.setAttribute('y1', 0);
            gridLine.setAttribute('x2', x);
            gridLine.setAttribute('y2', graphHeight);
            gridLine.setAttribute('stroke', borderColor);
            gridLine.setAttribute('stroke-width', '1');
            graphGroup.appendChild(gridLine);

            // Scale font size with width — Issue #87
            const fontSize = Math.max(12, Math.round(width / 60));
            const yearFontSize = Math.max(13, Math.round(width / 55));

            // Month label at bottom of graph, aligned with grid line
            const monthLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            monthLabel.setAttribute('x', padding.left + x);
            monthLabel.setAttribute('y', height - 16);
            monthLabel.setAttribute('text-anchor', 'middle');
            monthLabel.setAttribute('fill', textSecondary);
            monthLabel.setAttribute('font-size', fontSize);
            monthLabel.textContent = months[monthIndex];
            svg.appendChild(monthLabel);

            // Add year label for first month or when year changes (January)
            if (i === 0 || monthIndex === 0) {
                const yearLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                yearLabel.setAttribute('x', padding.left + x);
                yearLabel.setAttribute('y', height - 2);
                yearLabel.setAttribute('text-anchor', 'middle');
                yearLabel.setAttribute('fill', textColor);
                yearLabel.setAttribute('font-size', yearFontSize);
                yearLabel.setAttribute('font-weight', '500');
                yearLabel.textContent = currentYear;
                svg.appendChild(yearLabel);
            }

            // Month tick mark at bottom edge of graph
            const tickMark = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            tickMark.setAttribute('x1', padding.left + x);
            tickMark.setAttribute('y1', padding.top + graphHeight);
            tickMark.setAttribute('x2', padding.left + x);
            tickMark.setAttribute('y2', padding.top + graphHeight + 8);
            tickMark.setAttribute('stroke', textSecondary);
            tickMark.setAttribute('stroke-width', '3');
            svg.appendChild(tickMark);
        });

        // Draw observability gradient
        // Create gradient definition
        const gradientDef = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        const linearGradient = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
        linearGradient.setAttribute('id', 'observabilityGradient');
        linearGradient.setAttribute('x1', '0%');
        linearGradient.setAttribute('y1', '0%');
        linearGradient.setAttribute('x2', '100%');
        linearGradient.setAttribute('y2', '0%');

        // Add gradient stops from observability scores
        altitudeData.data.forEach((point) => {
            const stop = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
            const position = (point.dayIndex / dayCount) * 100;
            // The worst-night colour when the target is below minimum altitude — Issue #88
            let stopColor;
            if (point.targetAltitude === null || point.targetAltitude < inputs.minAltitude) {
                stopColor = colors.nightWorst;
            } else {
                // A higher score is nearer the best-night colour (darker in every theme)
                stopColor = ColorUtils.mix(colors.nightBest, colors.nightWorst, 1 - point.observabilityScore);
            }
            stop.setAttribute('offset', `${position}%`);
            stop.setAttribute('stop-color', stopColor);
            linearGradient.appendChild(stop);
        });

        gradientDef.appendChild(linearGradient);
        graphGroup.appendChild(gradientDef);

        // Draw a rectangle with the gradient fill
        const observabilityRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        observabilityRect.setAttribute('x', 0);
        observabilityRect.setAttribute('y', 0);
        observabilityRect.setAttribute('width', graphWidth);
        observabilityRect.setAttribute('height', graphHeight);
        observabilityRect.setAttribute('fill', 'url(#observabilityGradient)');
        observabilityRect.setAttribute('opacity', '1.0');
        graphGroup.appendChild(observabilityRect);

        // Draw minimum altitude line
        const minAltY = graphHeight - (inputs.minAltitude / 90) * graphHeight;

        // Outline — solid, no dash — Issue #87
        const minAltOutline = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        minAltOutline.setAttribute('x1', 0);
        minAltOutline.setAttribute('y1', minAltY);
        minAltOutline.setAttribute('x2', graphWidth);
        minAltOutline.setAttribute('y2', minAltY);
        minAltOutline.setAttribute('stroke', colors.outline);
        minAltOutline.setAttribute('stroke-width', '5');
        graphGroup.appendChild(minAltOutline);

        // Dashed line on top — matches Daily Visibility style — Issue #87
        const minAltLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        minAltLine.setAttribute('x1', 0);
        minAltLine.setAttribute('y1', minAltY);
        minAltLine.setAttribute('x2', graphWidth);
        minAltLine.setAttribute('y2', minAltY);
        minAltLine.setAttribute('stroke', colors.minAlt);
        minAltLine.setAttribute('stroke-width', '3');
        minAltLine.setAttribute('stroke-dasharray', '5,5');
        graphGroup.appendChild(minAltLine);

        // Draw full moon indicators
        // Find full moon peaks (local maxima in illumination)
        const fullMoonPeaks = [];

        for (let i = 1; i < altitudeData.data.length - 1; i++) {
            const point = altitudeData.data[i];
            const prevPoint = altitudeData.data[i - 1];
            const nextPoint = altitudeData.data[i + 1];

            if (point.moonIllum > APP_CONFIG.YEARLY_FULL_MOON_ILLUMINATION &&
                point.moonIllum >= prevPoint.moonIllum &&
                point.moonIllum >= nextPoint.moonIllum) {
                // This is a local maximum - a full moon peak
                fullMoonPeaks.push(point);
            }
        }

        // Draw circles for full moon peaks
        fullMoonPeaks.forEach((point) => {
            const x = (point.dayIndex / dayCount) * graphWidth;

            const moonCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            moonCircle.setAttribute('cx', x);
            moonCircle.setAttribute('cy', 10); // delta-y from top in pixels
            moonCircle.setAttribute('r', 7);   // radius in pixels
            moonCircle.setAttribute('fill', colors.fullMoon);
            moonCircle.setAttribute('stroke', colors.outline);
            moonCircle.setAttribute('stroke-width', '0.5');
            graphGroup.appendChild(moonCircle);
        });

        // Draw target altitude curve
        // Build path segments, skipping negative altitudes (creates gaps)
        const pathSegments = [];
        let currentSegment = [];

        altitudeData.data.forEach((d, i) => {
            if (d.targetAltitude !== null && d.targetAltitude >= 0) {
                const x = (d.dayIndex / dayCount) * graphWidth;
                const clampedAlt = Math.min(90, d.targetAltitude);
                const y = graphHeight - (clampedAlt / 90) * graphHeight;
                currentSegment.push({ x, y });
            } else {
                // Negative or null altitude - end current segment
                if (currentSegment.length > 0) {
                    pathSegments.push(currentSegment);
                    currentSegment = [];
                }
            }
        });

        // Add final segment if any
        if (currentSegment.length > 0) {
            pathSegments.push(currentSegment);
        }

        // Draw each segment as a separate path
        pathSegments.forEach(segment => {
            if (segment.length < 2) return; // Skip single points

            const targetPath = segment.map((point, i) => {
                return `${i === 0 ? 'M' : 'L'} ${point.x} ${point.y}`;
            }).join(' ');

            // Outline for target — Issue #87
            const targetOutline = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            targetOutline.setAttribute('d', targetPath);
            targetOutline.setAttribute('fill', 'none');
            targetOutline.setAttribute('stroke', colors.outline);
            targetOutline.setAttribute('stroke-width', '5');
            graphGroup.appendChild(targetOutline);

            // Line on top — matches Daily Visibility style — Issue #87
            const targetLine = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            targetLine.setAttribute('d', targetPath);
            targetLine.setAttribute('fill', 'none');
            targetLine.setAttribute('stroke', colors.line);
            targetLine.setAttribute('stroke-width', '2');
            graphGroup.appendChild(targetLine);
        });

        // Draw current day indicator (extends full height of SVG)
        const today = new Date();
        const daysSinceStart = Math.floor((today - altitudeData.startDate) / (1000 * 60 * 60 * 24));

        if (daysSinceStart >= 0 && daysSinceStart < dayCount) {
            const x = padding.left + (daysSinceStart / dayCount) * graphWidth;

            // Draw vertical line for current day extending full height
            const todayLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            todayLine.setAttribute('x1', x);
            todayLine.setAttribute('y1', 0);
            todayLine.setAttribute('x2', x);
            todayLine.setAttribute('y2', height);
            todayLine.setAttribute('stroke', colors.today);
            todayLine.setAttribute('stroke-width', '3');
            todayLine.setAttribute('opacity', '0.8');
            svg.appendChild(todayLine);
        }

        // Append SVG to container
        container.innerHTML = '';
        container.appendChild(svg);
    },
};
