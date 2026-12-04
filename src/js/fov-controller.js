/**
 * fov-controller.js
 * Field of View view controller
 */

const FOVView = {
    followsCurrentTarget: true,     // redraws on current-target-changed
    currentTarget: null,
    // The time planets and minor planets are placed at, and the night's
    // track times: { jd, location, marks: [{ jd, label }] } (Issue #462
    // step 2); with a moving current target, its note and night's motion
    sky: null,
    showDSS: false,
    showTarget: true,
    annotate: false,                // the Annotate checkbox, remembered (Issue #465)
    annotateSteps: null,            // how many it circles and names, as steps, remembered
    annotated: [],                  // the objects last circled, for Copy visible targets
    largerMode: false,
    actualModeState: null,
    lastToastKey: null,
    dssRenderGeneration: 0,
    // Aborts the sky image download under way (Issue #463)
    _skyRequest: null,
    lastDSSFailureToastKey: null,

    /**
     * Render the FOV view
     */
    render() {
        const template = document.getElementById('fov-template');
        const appDiv = document.getElementById('app');

        if (!template || !appDiv) {
            console.error('FOV template or app div not found');
            return;
        }

        appDiv.innerHTML = '';
        const content = template.content.cloneNode(true);
        appDiv.appendChild(content);
        this.init();

        // Rebuild for a new current target, as on a fresh visit
        if (!this._targetChangedHandler) {
            this._targetChangedHandler = () => this.render();
            document.addEventListener('current-target-changed', this._targetChangedHandler);
        }
        // The canvas labels are sized by the font size when drawn (Issue #443)
        if (!this._appearanceHandler) {
            this._appearanceHandler = () => this.refit();
            document.addEventListener('appearance-changed', this._appearanceHandler);
        }

        // Dispatch view loaded event
        document.dispatchEvent(new CustomEvent('fov-view-loaded'));
    },

    /**
     * Initialize FOV view
     */
    init() {
        // Reset DSS state on each view load
        this.showDSS = false;
        this.showTarget = true;
        this.lastToastKey = null;
        this.largerMode = false;
        // Never reset: a download from an earlier visit must stay stale (Issue #391)
        this.dssRenderGeneration++;
        this._skyRequest?.abort();
        this.actualModeState = null;
        this._offsetCenter = null;
        this._widerCenter = null;
        this._shownCenter = null;
        this._boxDragged = false;
        this._targetInView = true;
        this.lastDSSFailureToastKey = null;
        FOVCanvas.dssImage = null;
        FOVCanvas.dragBoxAngle = 0;

        // Initialize canvas
        FOVCanvas.init('fov-canvas');

        // Populate dropdowns
        this.populateTelescopeDropdown();
        this.populateSensorDropdown();

        // Load current target if available
        if (typeof VisibilityTargets !== 'undefined') {
            // Always load last selected target to pick up any change since last visit
            VisibilityTargets.loadLastTarget();
            if (VisibilityTargets.currentTarget) {
                this.currentTarget = this.placeTarget(VisibilityTargets.currentTarget);
                this.displayTargetInfo();
            }
        }

        // Setup event listeners
        this.setupEventListeners();

        // Refit the view to its space when the window or the card resizes
        if (this._resizeObserver) this._resizeObserver.disconnect();
        if (this._windowResizeHandler) window.removeEventListener('resize', this._windowResizeHandler);
        let resizeTimer = null;
        this._windowResizeHandler = () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => this.refit(), APP_CONFIG.RESIZE_REDRAW_DELAY_MS);
        };
        window.addEventListener('resize', this._windowResizeHandler);
        const canvasWrap = document.querySelector('.fov-canvas-wrap');
        if (canvasWrap && typeof ResizeObserver !== 'undefined') {
            let lastWidth = canvasWrap.clientWidth;
            this._resizeObserver = new ResizeObserver(() => {
                if (canvasWrap.clientWidth === lastWidth) return;
                lastWidth = canvasWrap.clientWidth;
                this._windowResizeHandler();
            });
            this._resizeObserver.observe(canvasWrap);
        }

        // Moon defaults to off
        const showMoonCheckbox = document.getElementById('fov-show-moon');
        if (showMoonCheckbox) {
            showMoonCheckbox.checked = false;
            FOVCanvas.setShowMoon(false);
        }

        // DSS defaults to on
        const showDSSCheckbox = document.getElementById('fov-show-dss');
        if (showDSSCheckbox) {
            showDSSCheckbox.checked = true;
            this.showDSS = true;
        }
        this.updateWiderAvailability();

        // Target outline defaults to off; a planet or minor planet has none,
        // Annotate draws its track (Issue #465)
        const showTargetCheckbox = document.getElementById('fov-show-target');
        if (showTargetCheckbox) {
            showTargetCheckbox.checked = false;
            showTargetCheckbox.disabled = Boolean(this.currentTarget?.moving);
            this.showTarget = false;
        }

        // Crosshair defaults to off
        const showCrosshairCheckbox = document.getElementById('fov-show-crosshair');
        if (showCrosshairCheckbox) {
            showCrosshairCheckbox.checked = false;
            FOVCanvas.showCrosshair = false;
        }

        // Annotate is remembered between visits (Issue #465)
        this.annotate = SettingsManager.getFovAnnotate();
        const annotateCheckbox = document.getElementById('fov-annotate');
        if (annotateCheckbox) annotateCheckbox.checked = this.annotate;
        this.annotateSteps = SettingsManager.getFovAnnotateSteps();
        this._annotateMenusKey = null;
        document.getElementById('fov-annotate-options')?.classList.toggle('active', this.annotate);

        // Restore larger mode toggle visual state
        const modeToggle = document.getElementById('fov-mode-toggle');
        if (modeToggle) {
            modeToggle.querySelectorAll('.mode-toggle-option').forEach(el => {
                el.classList.toggle('active', el.dataset.mode === (this.largerMode ? 'larger' : 'actual'));
            });
        }

        const rotInput = document.getElementById('fov-rotation-input');
        if (rotInput) rotInput.value = 0;

        this.syncSelections();
    },

    /**
     * Populate telescope dropdown
     */
    populateTelescopeDropdown() {
        const menu = document.getElementById('fov-telescope-menu');
        if (!menu) return;

        menu.innerHTML = '';
        const placeholder = document.createElement('div');
        placeholder.className = 'astryx-dropdown-item';
        placeholder.dataset.value = '';
        placeholder.textContent = 'Select telescope...';
        menu.appendChild(placeholder);

        const telescopes = DataManager.getTelescopes();
        Object.keys(telescopes).forEach(name => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = name;
            item.textContent = name;
            menu.appendChild(item);
        });

        // Refresh event for when telescopes are added, edited or deleted (Issue #393)
        if (!this._telescopesHandler) {
            this._telescopesHandler = () => { this.populateTelescopeDropdown(); return this.syncSelections(); };
            document.addEventListener('telescopes-updated', this._telescopesHandler);
        }
    },

    /**
     * Populate sensor dropdown
     */
    populateSensorDropdown() {
        const menu = document.getElementById('fov-sensor-menu');
        if (!menu) return;

        menu.innerHTML = '';
        const placeholder = document.createElement('div');
        placeholder.className = 'astryx-dropdown-item';
        placeholder.dataset.value = '';
        placeholder.textContent = 'Select sensor...';
        menu.appendChild(placeholder);

        const sensors = DataManager.getSensors();
        Object.keys(sensors).forEach(name => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = name;
            item.textContent = name;
            menu.appendChild(item);
        });

        // Refresh event for when sensors are added, edited or deleted (Issue #393)
        if (!this._sensorsHandler) {
            this._sensorsHandler = () => { this.populateSensorDropdown(); return this.syncSelections(); };
            document.addEventListener('sensors-updated', this._sensorsHandler);
        }
    },

    /**
     * Switch between Actual and Wider: the switch, the overlays Wider turns
     * off, and the drag frame and wider image, which leaving Wider clears
     */
    setMode(larger) {
        this.largerMode = larger;
        document.getElementById('fov-mode-toggle')?.querySelectorAll('.mode-toggle-option').forEach(el => {
            el.classList.toggle('active', el.dataset.mode === (larger ? 'larger' : 'actual'));
        });
        const showTarget = document.getElementById('fov-show-target');
        const showMoon = document.getElementById('fov-show-moon');
        if (larger) {
            // Wider centers on the current center, dragged-to or target — Issue #223
            // Save current checkbox states before switching to wider
            this.actualModeState = { showTarget: showTarget?.checked, showMoon: showMoon?.checked };
            // Uncheck target and moon for wider mode
            if (showTarget) { showTarget.checked = false; this.showTarget = false; }
            if (showMoon) { showMoon.checked = false; FOVCanvas.setShowMoon(false); }
        } else {
            // Restore checkbox states when returning to actual
            if (this.actualModeState) {
                if (showTarget) { showTarget.checked = this.actualModeState.showTarget; this.showTarget = this.actualModeState.showTarget; }
                if (showMoon) { showMoon.checked = this.actualModeState.showMoon; FOVCanvas.setShowMoon(this.actualModeState.showMoon); }
            }

            // A dragged frame becomes the new center, and the original
            // target stops being the reference — Issue #96
            if (FOVCanvas.dragBox && this.largeFOVData && this._boxDragged) {
                this._offsetCenter = this.dragBoxCenter(this.largeFOVData);
            }

            FOVCanvas.removeDragListeners();
        }
        this.calculate();
    },

    /**
     * Wider is three times the sky image, so it can't be chosen without
     * DSS image ticked (Issue #392)
     */
    updateWiderAvailability() {
        const wider = document.querySelector('#fov-mode-toggle .mode-toggle-option[data-mode="larger"]');
        if (wider) wider.disabled = !this.showDSS;
    },

    /**
     * Show the saved telescope and sensor selections and calculate with
     * them as they're saved now. A selection whose equipment was deleted
     * is cleared (Issue #393)
     */
    async syncSelections() {
        let telescope = SettingsManager.getSelectedTelescope();
        if (telescope && !DataManager.getTelescope(telescope)) {
            telescope = null;
            await SettingsManager.setSelectedTelescope(null);
        }
        let sensor = SettingsManager.getSelectedSensor();
        if (sensor && !DataManager.getSensor(sensor)) {
            sensor = null;
            await SettingsManager.setSelectedSensor(null);
        }

        const telescopeLabel = document.getElementById('fov-telescope-label');
        if (telescopeLabel) telescopeLabel.textContent = telescope ?? 'Select telescope...';
        const sensorLabel = document.getElementById('fov-sensor-label');
        if (sensorLabel) sensorLabel.textContent = sensor ?? 'Select sensor...';

        this.calculate();
    },

    /**
     * Setup event listeners
     */
    setupEventListeners() {
        // Telescope selection
        const telescopeDropdown = document.getElementById('fov-telescope-dropdown');
        if (telescopeDropdown) {
            Dropdown.wire(telescopeDropdown, {
                label: document.getElementById('fov-telescope-label'),
                onSelect: async (item) => {
                    await SettingsManager.setSelectedTelescope(item.dataset.value || null);
                    this.calculate();
                }
            });
        }

        // Sensor selection
        const sensorDropdown = document.getElementById('fov-sensor-dropdown');
        if (sensorDropdown) {
            Dropdown.wire(sensorDropdown, {
                label: document.getElementById('fov-sensor-label'),
                onSelect: async (item) => {
                    await SettingsManager.setSelectedSensor(item.dataset.value || null);
                    this.calculate();
                }
            });
        }

        // Show moon checkbox
        const showMoonCheckbox = document.getElementById('fov-show-moon');
        if (showMoonCheckbox) {
            showMoonCheckbox.addEventListener('change', (e) => {
                FOVCanvas.setShowMoon(e.target.checked);
                // Overlays only redraw; the sky image doesn't change (Issue #391)
                this.redrawView();
            });
        }

        // Target outline toggle
        const showTargetCheckbox = document.getElementById('fov-show-target');
        if (showTargetCheckbox) {
            showTargetCheckbox.addEventListener('change', (e) => {
                this.showTarget = e.target.checked;
                this.redrawView();
            });
        }

        // Crosshair toggle
        const showCrosshairCheckbox = document.getElementById('fov-show-crosshair');
        if (showCrosshairCheckbox) {
            showCrosshairCheckbox.addEventListener('change', (e) => {
                FOVCanvas.showCrosshair = e.target.checked;
                this.redrawView();
            });
        }

        // Annotate: the catalog objects in the view (Issue #465)
        const annotateCheckbox = document.getElementById('fov-annotate');
        if (annotateCheckbox) {
            annotateCheckbox.addEventListener('change', async (e) => {
                this.annotate = e.target.checked;
                document.getElementById('fov-annotate-options')?.classList.toggle('active', this.annotate);
                this.redrawView();
                await SettingsManager.setFovAnnotate(this.annotate);
            });
        }
        // How many to circle, and how many of those to name: fewer circles
        // take the names down with them
        const circlesDropdown = document.getElementById('fov-annotate-circles-dropdown');
        if (circlesDropdown) {
            Dropdown.wire(circlesDropdown, { onSelect: item => {
                const circleStep = Number(item.dataset.step);
                this.setAnnotateSteps(circleStep, Math.min(this.annotateSteps.nameStep, circleStep));
            } });
        }
        const namesDropdown = document.getElementById('fov-annotate-names-dropdown');
        if (namesDropdown) {
            Dropdown.wire(namesDropdown, { onSelect: item =>
                this.setAnnotateSteps(this.annotateSteps.circleStep, Number(item.dataset.step)) });
        }
        document.getElementById('fov-annotate-copy')?.addEventListener('click', () => this.copyAnnotated());

        // DSS background toggle
        const showDSSCheckbox = document.getElementById('fov-show-dss');
        if (showDSSCheckbox) {
            showDSSCheckbox.addEventListener('change', async (e) => {
                this.showDSS = e.target.checked;
                this.updateWiderAvailability();
                if (!this.showDSS) {
                    FOVCanvas.dssImage = null;
                    // An image still downloading is no longer wanted
                    this.dssRenderGeneration++;
                    this._skyRequest?.abort();
                    this.hideSkyLoading();
                    // Wider needs the image (Issue #392)
                    if (this.largerMode) {
                        this.setMode(false);
                        return;
                    }
                }
                await this.calculate();
            });
        }

        // Wider mode toggle
        const modeToggle = document.getElementById('fov-mode-toggle');
        if (modeToggle) {
            modeToggle.addEventListener('click', (e) => {
                const option = e.target.closest('.mode-toggle-option');
                if (!option || option.disabled) return;
                const larger = option.dataset.mode === 'larger';
                if (larger !== this.largerMode) this.setMode(larger);
            });
        }

        // Rotation controls: one range, (−180°, 180°], whatever sets the angle (Issue #433)
        const rotInput = document.getElementById('fov-rotation-input');
        const setRotation = (deg) => {
            FOVCanvas.dragBoxAngle = FOVCalculations.normalizeRotation(deg);
            this.redrawView();
        };
        if (rotInput) {
            rotInput.addEventListener('input', () => {
                const typed = parseFloat(rotInput.value);
                setRotation(Number.isFinite(typed) ? typed : 0);
            });
            // Once typing is done, the field shows the angle in range (400 → 40)
            rotInput.addEventListener('change', () => { rotInput.value = FOVCanvas.dragBoxAngle; });
        }

        // ↺/↻ turn one degree on press, and keep turning while held, with
        // mouse, pen or touch; Enter or Space on the focused button turns
        // one degree, as a click with no pointer press (Issue #433)
        const holdToRotate = (button, step) => {
            if (!button) return;
            let holdTimeout = null;
            let repeatInterval = null;
            const turn = () => {
                setRotation(FOVCanvas.dragBoxAngle + step);
                if (rotInput) rotInput.value = FOVCanvas.dragBoxAngle;
            };
            const stop = () => {
                clearTimeout(holdTimeout);
                clearInterval(repeatInterval);
                holdTimeout = null;
                repeatInterval = null;
            };
            button.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                stop();
                turn();
                holdTimeout = setTimeout(() => {
                    repeatInterval = setInterval(turn, APP_CONFIG.FOV_ROTATE_REPEAT_MS);
                }, APP_CONFIG.FOV_ROTATE_HOLD_DELAY_MS);
            });
            ['pointerup', 'pointerleave', 'pointercancel'].forEach(type => button.addEventListener(type, stop));
            button.addEventListener('click', (e) => {
                if (e.detail === 0) turn();
            });
        };
        holdToRotate(document.getElementById('fov-rotate-ccw'), -1);
        holdToRotate(document.getElementById('fov-rotate-cw'), 1);

        // Snapshot button
        const snapshotBtn = document.getElementById('fov-snapshot-btn');
        if (snapshotBtn) {
            snapshotBtn.addEventListener('click', () => this.takeSnapshot());
        }

        // Manage telescopes button
        const manageTelBtn = document.getElementById('fov-manage-telescopes-btn');
        if (manageTelBtn) {
            manageTelBtn.addEventListener('click', () => {
                UIManager.openManageTelescopesModal();
            });
        }

        // Manage sensors button
        const manageSensBtn = document.getElementById('fov-manage-sensors-btn');
        if (manageSensBtn) {
            manageSensBtn.addEventListener('click', () => {
                UIManager.openManageSensorsModal();
            });
        }
    },

    /**
     * The target as the view draws it. Planets and minor planets are
     * placed where they are at the time now, during tonight's darkness, or
     * else at the middle of the coming night, and Annotate draws their
     * track from dusk to dawn (Issue #465); a minor planet with no orbit
     * yet is held back while its orbit is fetched, and the view drawn
     * again with it (Issue #462 step 2)
     * @returns {Object|null} the target, or a copy at the placed RA/Dec
     */
    placeTarget(target) {
        this._unplaced = null;
        const location = DataManager.getLocation(SettingsManager.getSelectedLocation());
        this.sky = this.skyTime(location);
        if (hasFixedPosition(target)) return target;

        const position = MinorPlanetOrbits.positionOf(target, location);
        MinorPlanetOrbits.refresh([target]).then(fetched => {
            if (fetched && VisibilityTargets.currentTarget === target && App.currentView === this) this.render();
        });
        if (!position) {
            this._unplaced = target;
            return null;
        }
        const { jd, marks } = this.sky;
        this.sky.note = MinorPlanetOrbits.closeApproachNote(position.ra, jd);
        if (marks.length) {
            const [first, last] = [position.ra(marks[0].jd), position.ra(marks.at(-1).jd)];
            this.sky.motionArcmin = getAngularSeparation(first.ra, first.dec, last.ra, last.dec) * 60;
        }
        const { ra, dec } = position.ra(jd);
        return { ...target, ra, dec, moving: true };
    },

    /**
     * When planets and minor planets are placed: the time now, during
     * tonight's darkness, or else the middle of the coming night; and the
     * night's track times, dusk, each hour and dawn
     * @param {Object|null} location
     * @returns {{jd: number, location: Object|null, marks: Object[]}}
     */
    skyTime(location) {
        const nowJD = dateToJD(new Date());
        const night = location ? this.nightAround(location) : null;
        if (!night) return { jd: nowJD, location, marks: [] };
        const inNight = nowJD >= night.duskJD && nowJD <= night.dawnJD;
        const step = APP_CONFIG.FOV_TRACK_STEP_HOURS / 24;
        const times = [night.duskJD];
        for (let jd = Math.ceil(night.duskJD / step) * step; jd < night.dawnJD; jd += step) {
            if (jd > night.duskJD) times.push(jd);
        }
        times.push(night.dawnJD);
        return {
            jd: inNight ? nowJD : (night.duskJD + night.dawnJD) / 2,
            location,
            marks: times.map(jd => ({ jd, label: TimeUtils.formatLocalTime(jdToDate(jd), location) }))
        };
    },

    /**
     * The darkest window of the night under way at a location, or of the
     * coming one after local noon
     * @returns {Object|null} { duskJD, dawnJD }
     */
    nightAround(location) {
        const now = new Date();
        const local = new Date(now.getTime() + TimeUtils.locationOffsetHours(now, location) * 3600000);
        if (local.getUTCHours() < 12) local.setUTCDate(local.getUTCDate() - 1);
        const localDate = new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 12);
        const isDST = SettingsManager.isDSTOnDate(localDate, location);
        return findDarkestWindow(localDate, location.latitude, location.longitude, location.timezone, isDST);
    },

    /**
     * Display current target info
     */
    displayTargetInfo() {
        const targetInfoDiv = document.getElementById('fov-target-info');
        if (!targetInfoDiv) return;

        if (this._unplaced) {
            const note = document.createElement('p');
            note.className = 'fov-placeholder';
            note.textContent = `${this._unplaced.object}: ${MinorPlanetOrbits.noPositionText(this._unplaced)}`;
            targetInfoDiv.replaceChildren(note);
            return;
        }
        if (!this.currentTarget) {
            targetInfoDiv.innerHTML = '<p class="fov-placeholder">No target selected. Please select a target from Target Selection.</p>';
            return;
        }

        // Target out of the frame: the same rows, blank, so the card keeps its height
        if (!this._targetInView) {
            const grid = document.createElement('div');
            grid.className = 'fov-target-rows';
            for (const label of ['Object:', 'Size:']) {
                const labelEl = document.createElement('strong');
                labelEl.textContent = label;
                const valueEl = document.createElement('span');
                valueEl.className = 'fov-target-value';
                valueEl.textContent = '—';
                grid.append(labelEl, valueEl);
            }
            targetInfoDiv.replaceChildren(grid);
            return;
        }

        const commonName = this.currentTarget.common ?? '';
        const sizeMax = parseFloat(this.currentTarget.size_max) || 0; // conventions: allow (NaN means no size)
        const sizeMin = parseFloat(this.currentTarget.size_min) || 0; // conventions: allow (NaN means no size)

        // The common name shares the Object line, so the card is the same
        // height for every target; a name too long for it ends in an ellipsis
        const objectText = commonName
            ? `${this.currentTarget.object} (${commonName})`
            : this.currentTarget.object;
        const rows = [
            ['Object:', objectText],
            ['Size:', sizeMax > 0 ? `${sizeMax.toFixed(1)} × ${sizeMin.toFixed(1)} arcmin` : 'Unknown']
        ];
        // When a planet or minor planet is shown where it is (Issue #462 step 2)
        if (this.currentTarget.moving) {
            const { jd, location, note, motionArcmin } = this.sky;
            const when = location ? TimeUtils.formatLocalTimeWithDate(jdToDate(jd), location) : MinorPlanetOrbits.formatUTC(jdToDate(jd).getTime());
            const motion = motionArcmin === undefined ? ''
                : motionArcmin < 1 ? '; moves less than 1′ tonight' : `; moves ${motionArcmin.toFixed(0)}′ tonight`;
            rows.push(['Position:', `at ${when}${motion}${note ? `. ${note}` : ''}`]);
        }
        const grid = document.createElement('div');
        grid.className = 'fov-target-rows';
        for (const [label, value] of rows) {
            const labelEl = document.createElement('strong');
            labelEl.textContent = label;
            const valueEl = document.createElement('span');
            valueEl.className = 'fov-target-value';
            valueEl.textContent = value;
            valueEl.title = value;
            grid.append(labelEl, valueEl);
        }
        targetInfoDiv.replaceChildren(grid);
    },

    /**
     * Calculate and render FOV
     */
    async calculate() {
        // The same selection the snapshot caption names (Issue #393)
        const telescopeName = SettingsManager.getSelectedTelescope();
        const sensorName = SettingsManager.getSelectedSensor();
        const storedTelescope = telescopeName ? DataManager.getTelescope(telescopeName) : null;
        const storedSensor = sensorName ? DataManager.getSensor(sensorName) : null;

        // Nothing to snapshot until there's a frame (Issue #433)
        const snapshotBtn = document.getElementById('fov-snapshot-btn');
        if (snapshotBtn) snapshotBtn.disabled = !storedTelescope || !storedSensor;

        if (!storedTelescope || !storedSensor) {
            this.clearResults();
            return;
        }

        // Copies with the names for display; the stored objects stay as saved (Issue #331)
        const telescope = { ...storedTelescope, name: telescopeName };
        const sensor = { ...storedSensor, name: sensorName };

        // Calculate FOV
        const fovData = FOVCalculations.calculateFOV(telescope, sensor);

        // Field coverage while the target is in the frame
        const fieldCoverage = this.getFieldCoverage(fovData);
        if (fieldCoverage !== null) {
            // Condition 1: linear — largest target dimension vs smallest FOV dimension
            const fovSmaller = Math.min(fovData.fovWidthArcmin, fovData.fovHeightArcmin);
            const targetLarger = Math.max(parseFloat(this.currentTarget.size_max), parseFloat(this.currentTarget.size_min));
            const linearPct = (targetLarger / fovSmaller) * 100;

            // Condition 2: area
            const areaPct = fieldCoverage;

            // Toast if either condition triggered — once per unique combination
            const linearTriggered = linearPct > APP_CONFIG.FOV_LARGE_TARGET_WIDTH_PCT;
            const areaTriggered = areaPct > APP_CONFIG.FOV_LARGE_TARGET_AREA_PCT;

            if (linearTriggered || areaTriggered) {
                const toastKey = `${telescopeName}|${sensorName}|${this.currentTarget.object}`;
                if (toastKey !== this.lastToastKey) {
                    this.lastToastKey = toastKey;
                    // Suggest a focal length that would put the target at FOV_SUGGESTED_TARGET_FRACTION of the smaller FOV dimension
                    const recommendedFL = Math.round(fovData.effectiveFocalLength * (fovSmaller / targetLarger) * APP_CONFIG.FOV_SUGGESTED_TARGET_FRACTION);

                    let msg = '';
                    if (linearTriggered && areaTriggered) {
                        msg = `Target spans ${linearPct.toFixed(0)}% of field width and occupies ${areaPct.toFixed(0)}% of field area. Consider a telescope with ~${recommendedFL}mm effective focal length for more context.`;
                    } else if (linearTriggered) {
                        msg = `Target spans ${linearPct.toFixed(0)}% of field width. Consider a telescope with ~${recommendedFL}mm effective focal length for more context.`;
                    } else {
                        msg = `Target occupies ${areaPct.toFixed(0)}% of field area. Consider a telescope with ~${recommendedFL}mm effective focal length for more context.`;
                    }
                    UIManager.showToast(msg, 'info', APP_CONFIG.TOAST_LONG_DURATION_MS);
                }
            }
        }

        // Store for rotation redraws and display
        this.lastFOVData = fovData;
        this.displayResults(fovData, fieldCoverage);

        FOVCanvas.sizeToFrame(fovData);
        this.drawActual(fovData);

        // Fetch and render DSS background if enabled
        if (this.showDSS && this.currentTarget) {
            if (this.largerMode) {
                await this.fetchAndRenderDSSLarge(fovData);
            } else {
                await this.fetchAndRenderDSS(fovData);
            }
        }

    },

    /**
     * Resize the view to its space and redraw it
     */
    refit() {
        if (!this.lastFOVData) return;
        FOVCanvas.sizeToFrame(this.lastFOVData);
        if (this.largerMode && this.largeFOVData) this.redrawLargeMode(this.largeFOVData);
        else this.drawActual(this.lastFOVData);
    },

    /**
     * Draw the Actual view: the frame with the sky turned by the camera angle
     */
    drawActual(fovData) {
        if (!fovData) return;
        // Turning the camera can bring the target into the frame or take it out
        const inView = this.isTargetInView(fovData);
        if (inView !== this._targetInView) {
            this._targetInView = inView;
            this.applyTargetInViewState(fovData);
        }
        const offset = this.targetFrameOffset() ?? { skyX: 0, skyY: 0 };
        const targetForCanvas = this.currentTarget && !this.currentTarget.moving && this.showTarget && inView ? {
            ...this.currentTarget,
            size_max: parseFloat(this.currentTarget.size_max) || 0, // conventions: allow (NaN means no size)
            size_min: parseFloat(this.currentTarget.size_min) || 0, // conventions: allow (NaN means no size)
            skyX: offset.skyX,
            skyY: offset.skyY
        } : null;
        const annotations = this.currentTarget ? this.annotations({
            ...this.frameCenter(),
            tanWidthArcmin: fovData.tanWidthArcmin,
            tanHeightArcmin: fovData.tanHeightArcmin,
            angleDeg: FOVCanvas.dragBoxAngle
        }) : [];
        FOVCanvas.render(fovData, targetForCanvas, annotations);

        const moonNote = document.getElementById('fov-moon-note');
        if (moonNote) {
            moonNote.classList.toggle('active', FOVCanvas.showMoon);
        }
        this.showActualModeCoords();
    },

    /**
     * Display calculation results
     */
    displayResults(fovData, fieldCoverage) {
        const resultsDiv = document.getElementById('fov-results');
        if (!resultsDiv) return;

        // Target rows only while the frame is centered on a target with a size
        const targetRows = fieldCoverage !== null ? `
                <strong>Target Size:</strong>
                <span>${Math.round((this.currentTarget.size_max*60)/fovData.resolution)} × ${Math.round((this.currentTarget.size_min*60)/fovData.resolution)} pixels</span>
` : '';

        resultsDiv.innerHTML = `
            <div class="fov-results-grid">
                <strong class="tooltip-host has-tip" data-tooltip-key="fov_efl">Effective Focal Length:</strong>
                <span>${fovData.effectiveFocalLength.toFixed(0)} mm</span>

                <strong>Field of View:</strong>
                <span>${fovData.fovWidth.toFixed(3)}° × ${fovData.fovHeight.toFixed(3)}°</span>

                <strong class="tooltip-host has-tip" data-tooltip-key="fov_resolution">Resolution:</strong>
                <span>${fovData.resolution.toFixed(2)} arcsec/pixel</span>

${targetRows}
                <strong class="tooltip-host has-tip" data-tooltip-key="fov_dawes">Dawes Limit:</strong>
                <span>${fovData.dawesLimit.toFixed(2)} arcsec</span>

                ${fieldCoverage !== null ? `
                <strong class="tooltip-host has-tip" data-tooltip-key="fov_coverage">Field Coverage:</strong>
                <span>${fieldCoverage.toFixed(1)}%</span>
                ` : ''}
            </div>
        `;
    },

    /**
     * Get cache key for DSS image
     */
    getDSSCacheKey(ra, dec, fovDeg, widthPx, heightPx) {
        return `${APP_CONFIG.DSS_KEY_PREFIX}${ra.toFixed(4)}_${dec.toFixed(4)}_${fovDeg.toFixed(4)}_${widthPx}x${heightPx}`;
    },

    /**
     * Get cache key for larger DSS image (3x FOV)
     */
    getDSSLargeCacheKey(ra, dec, fovDeg, widthPx, heightPx) {
        return `${APP_CONFIG.DSS_KEY_PREFIX}${ra.toFixed(4)}_${dec.toFixed(4)}_${fovDeg.toFixed(4)}_${widthPx}x${heightPx}${APP_CONFIG.DSS_LARGE_KEY_SUFFIX}`;
    },

    /**
     * Show a toast when DSS rendering totally fails — cache had nothing AND
     * the network fetch also failed (Issue #221). Cache-internal read errors
     * stay as console.warn only; this is only for the case where the user
     * would otherwise see no explanation for a blank/stale canvas.
     * Deduped per cache key so rapid retries (e.g. holding rotate) don't spam toasts.
     * When every server stopped answering partway rather than refusing, the
     * connection is the likelier cause (Issue #432).
     * @param {Error} error - from FOVHips.buildImage; `timedOut` when every
     *     mirror timed out
     */
    notifyDSSRenderFailure(cacheKey, error) {
        if (this.lastDSSFailureToastKey === cacheKey) return;
        this.lastDSSFailureToastKey = cacheKey;
        const message = error.timedOut
            ? 'Could not load the DSS sky image: the sky survey servers stopped answering in time. Your connection may be slow; try again, or on a faster connection.'
            : 'Could not load the DSS sky image: no sky survey server answered. Check your internet connection, or try again later.';
        UIManager.showToast(message, 'error', APP_CONFIG.TOAST_LONG_DURATION_MS);
    },

    /**
     * Show the sky image progress panel over the canvas, at no tiles yet
     */
    showSkyLoading() {
        const panel = document.getElementById('fov-sky-loading');
        if (!panel) return;
        document.getElementById('fov-sky-loading-text').textContent = 'Loading sky image…';
        document.getElementById('fov-sky-loading-bar').style.width = '0%';
        document.getElementById('fov-sky-loading-note').textContent = '';
        panel.classList.add('active');
    },

    hideSkyLoading() {
        document.getElementById('fov-sky-loading')?.classList.remove('active');
    },

    /**
     * Start a sky image request: aborts the one still downloading, whose
     * result nobody wants any more (Issue #463), and returns the new one's
     * signal
     */
    startSkyRequest() {
        this._skyRequest?.abort();
        this._skyRequest = new AbortController();
        return this._skyRequest.signal;
    },

    /**
     * Progress handler for one image build; ignored once a newer image is wanted
     */
    skyLoadingProgress(generation) {
        return event => {
            if (generation !== this.dssRenderGeneration) return;
            const text = document.getElementById('fov-sky-loading-text');
            const bar = document.getElementById('fov-sky-loading-bar');
            const note = document.getElementById('fov-sky-loading-note');
            if (!text || !bar || !note) return;
            if (event.building) {
                text.textContent = 'Building image…';
                bar.style.width = '100%';
                note.textContent = '';
            } else if (event.skipped) {
                note.textContent = `${event.skipped} isn't answering, trying ${event.next}…`;
            } else {
                text.textContent = `Loading sky image… ${event.loaded} of ${event.total} tiles`;
                bar.style.width = `${event.total ? 100 * event.loaded / event.total : 0}%`;
            }
        };
    },

    /**
     * Fetch DSS image and draw on canvas
     */
    async fetchAndRenderDSS(fovData) {
        // RA 0h and Dec 0° are coordinates too (Issue #433)
        if (this.currentTarget?.ra == null || this.currentTarget?.dec == null) {
            console.warn('No target coordinates for DSS fetch');
            return;
        }

        // Generation guard (Issue #221): if a newer fetchAndRenderDSS/fetchAndRenderDSSLarge
        // call starts before this one finishes, this call's result is stale and must not
        // paint the canvas — prevents rapid telescope switching from racing and showing
        // the wrong telescope's image.
        const myGeneration = ++this.dssRenderGeneration;
        const signal = this.startSkyRequest();
        this.hideSkyLoading();

        const { raDeg, decDeg } = this.frameCenter();
        // A square covering the frame's diagonal, so the sky can turn inside
        // the frame without bare corners
        // (on the tangent plane the image is projected to, Issue #433; the
        // span in the degrees buildPixels takes, plane units read as radians)
        const diagonalArcmin = Math.hypot(fovData.tanWidthArcmin, fovData.tanHeightArcmin);
        const fovDeg = diagonalArcmin / 60;
        const sizePx = Math.round(APP_CONFIG.FOV_DSS_FRAME_PIXELS * diagonalArcmin / Math.max(fovData.tanWidthArcmin, fovData.tanHeightArcmin));
        const cacheKey = this.getDSSCacheKey(raDeg, decDeg, fovDeg, sizePx, sizePx);

        // Check cache first
        let dataUrl = await DSSCache.get(cacheKey);

        if (myGeneration !== this.dssRenderGeneration) return;

        if (!dataUrl) {
            this.showSkyLoading();
            try {
                dataUrl = await FOVHips.buildImage({ raDeg, decDeg, fovDeg, width: sizePx, height: sizePx },
                    this.skyLoadingProgress(myGeneration), signal);
                await DSSCache.save(cacheKey, dataUrl);
            } catch (e) {
                // Given up on purpose: not cached, not an error (Issue #463)
                if (signal.aborted) return;
                console.warn('DSS image failed:', e);
                this.notifyDSSRenderFailure(cacheKey, e);
                return;
            } finally {
                if (myGeneration === this.dssRenderGeneration) this.hideSkyLoading();
            }
        }

        if (myGeneration !== this.dssRenderGeneration) return;

        // Draw image on canvas
        const img = new Image();
        img.onload = () => {
            if (myGeneration !== this.dssRenderGeneration) return;
            FOVCanvas.dssImage = img;
            this.drawActual(fovData);
        };
        img.src = dataUrl;
    },

    /**
     * Fetch and render larger DSS image (3x FOV) for panning mode
     */
    async fetchAndRenderDSSLarge(fovData) {
        if (this.currentTarget?.ra == null || this.currentTarget?.dec == null) {
            console.warn('No target coordinates for large DSS fetch');
            return;
        }

        // Generation guard (Issue #221) — see fetchAndRenderDSS for rationale.
        const myGeneration = ++this.dssRenderGeneration;
        const signal = this.startSkyRequest();
        this.hideSkyLoading();

        // Centered on the current center, not the target, so each Wider →
        // drag → Actual moves one step across the sky
        const { raDeg, decDeg } = this.frameCenter();

        // The sensor's shape, 3x the frame each way on the tangent plane
        // (Issue #433); the span applies to the longer side
        const longSide = Math.max(fovData.tanWidthArcmin, fovData.tanHeightArcmin);
        const fovDeg = longSide * 3 / 60;
        const widthPx = Math.round(APP_CONFIG.FOV_DSS_FRAME_PIXELS * fovData.tanWidthArcmin / longSide);
        const heightPx = Math.round(APP_CONFIG.FOV_DSS_FRAME_PIXELS * fovData.tanHeightArcmin / longSide);

        const cacheKey = this.getDSSLargeCacheKey(raDeg, decDeg, fovDeg, widthPx, heightPx);

        let dataUrl = await DSSCache.get(cacheKey);

        if (myGeneration !== this.dssRenderGeneration) return;

        if (!dataUrl) {
            this.showSkyLoading();
            try {
                dataUrl = await FOVHips.buildImage({ raDeg, decDeg, fovDeg, width: widthPx, height: heightPx },
                    this.skyLoadingProgress(myGeneration), signal);
                await DSSCache.save(cacheKey, dataUrl);
            } catch (e) {
                if (signal.aborted) return;
                console.warn('Wider DSS image failed:', e);
                this.notifyDSSRenderFailure(cacheKey, e);
                return;
            } finally {
                if (myGeneration === this.dssRenderGeneration) this.hideSkyLoading();
            }
        }

        if (myGeneration !== this.dssRenderGeneration) return;

        // Store for use by canvas drag rendering
        this.largeDSSDataUrl = dataUrl;
        this.largeFOVData = fovData;

        const img = new Image();
        img.onload = () => {
            if (myGeneration !== this.dssRenderGeneration) return;

            FOVCanvas.largeImage = img;

            this._widerCenter = { raDeg, decDeg };
            this._boxDragged = false;
            FOVCanvas.initDragBox();
            FOVCanvas.setupDragListeners(() => {
                this._boxDragged = true;
                this.redrawLargeMode(fovData);
            });
            this.redrawLargeMode(fovData);
        };
        img.src = dataUrl;
    },

    /**
     * Redraw the large mode canvas: background + drag box
     */
    redrawLargeMode(fovData) {
        FOVCanvas.clear();
        if (FOVCanvas.largeImage) {
            FOVCanvas.renderBackground(FOVCanvas.largeImage);
        }
        FOVCanvas.drawDragBox();
        // The whole Wider image is annotated, north up (Issue #465)
        if (this._widerCenter) {
            const annotations = this.annotations({
                ...this._widerCenter,
                tanWidthArcmin: fovData.tanWidthArcmin * 3,
                tanHeightArcmin: fovData.tanHeightArcmin * 3,
                angleDeg: 0
            });
            FOVCanvas.drawAnnotations(annotations, FOVCanvas.width / (fovData.tanWidthArcmin * 3));
        }
        FOVCanvas.drawNorthMarker(0);
        if (FOVCanvas.dragBox && this._widerCenter) {
            this.showCenterCoords(this.dragBoxCenter(fovData));
        }
    },

    /**
     * The objects to annotate in a frame ({raDeg, decDeg, tanWidthArcmin,
     * tanHeightArcmin, angleDeg}), the current target marked; none with
     * Annotate unticked (Issue #465)
     */
    annotations(frame) {
        if (!this.annotate) return [];
        const objects = FOVAnnotation.annotate({ ...frame, time: this.sky }, this.currentTarget?.object ?? null);
        const { circleStep, nameStep } = this.annotateSteps;
        this.annotated = FOVAnnotation.choose(objects, circleStep, nameStep);
        this.showAnnotateControls(objects.length);
        return this.annotated;
    },

    /** Redraw the view shown, Actual or Wider */
    redrawView() {
        if (this.largerMode) this.redrawLargeMode(this.largeFOVData);
        else this.drawActual(this.lastFOVData);
    },

    async setAnnotateSteps(circleStep, nameStep) {
        this.annotateSteps = { circleStep, nameStep };
        this.redrawView();
        await SettingsManager.setFovAnnotateSteps(circleStep, nameStep);
    },

    /**
     * Annotate's count and its two dropdowns for a view with total objects;
     * the menus are rebuilt only when what they offer changes, not on every
     * redraw of a drag (Issue #465)
     */
    showAnnotateControls(total) {
        const count = document.getElementById('fov-annotate-count');
        if (count) count.textContent = `${total} ${total === 1 ? 'target' : 'targets'} in view`;
        const { circleStep, nameStep } = this.annotateSteps;
        const key = `${total}/${circleStep}/${nameStep}`;
        if (key === this._annotateMenusKey) return;
        this._annotateMenusKey = key;
        const fill = (which, step, choices) => {
            const text = choice => choice.all ? 'All' : String(choice.count);
            const picked = FOVAnnotation.countAt(step, total);
            const menu = document.getElementById(`fov-annotate-${which}-menu`);
            if (menu) {
                menu.innerHTML = choices.map(choice => `<div class="astryx-dropdown-item${choice.count === picked ? ' selected' : ''}"
                    data-step="${choice.step}">${text(choice)}</div>`).join('');
            }
            const label = document.getElementById(`fov-annotate-${which}-label`);
            const shown = choices.find(choice => choice.count === picked);
            if (label) label.textContent = shown ? text(shown) : '–';
        };
        fill('circles', circleStep, FOVAnnotation.choices(total));
        fill('names', Math.min(nameStep, circleStep), FOVAnnotation.choices(total, circleStep));
        const copy = document.getElementById('fov-annotate-copy');
        if (copy) copy.disabled = total === 0;
    },

    /** Copy the circled objects' names to the clipboard, one a line (Issue #465) */
    async copyAnnotated() {
        const names = this.annotated.map(obj => obj.label);
        try {
            await navigator.clipboard.writeText(names.join('\n') + '\n');
            UIManager.showToast(`${names.length} ${names.length === 1 ? 'target' : 'targets'} copied`, 'success');
        } catch (err) {
            console.error('Failed to copy the visible targets:', err);
            UIManager.showToast('Could not copy the targets', 'error');
        }
    },

    /**
     * The center of the Actual frame: the dragged-to center once the frame
     * has moved, otherwise the target
     * @returns {{raDeg: number, decDeg: number}}
     */
    frameCenter() {
        return this._offsetCenter ?? { raDeg: this.currentTarget.ra * 15, decDeg: this.currentTarget.dec };
    },

    /**
     * RA/Dec of the drag box center, from its offset from the center of the
     * Wider image (3x the FOV, so 3x the arcsec per pixel). Flat
     * approximation; each step starts from the new center, so errors don't
     * build up.
     * @returns {{raDeg: number, decDeg: number}}
     */
    dragBoxCenter(fovData) {
        const box = FOVCanvas.dragBox;
        const arcSecPerPixelX = (fovData.tanWidthArcmin * 60 * 3) / FOVCanvas.width;
        const arcSecPerPixelY = (fovData.tanHeightArcmin * 60 * 3) / FOVCanvas.height;

        // Offset in plane arcseconds (positive X = east = increasing RA, positive Y = north = increasing Dec)
        const offsetX = (FOVCanvas.width / 2 - (box.x + box.width / 2)) * arcSecPerPixelX;
        const offsetY = (FOVCanvas.height / 2 - (box.y + box.height / 2)) * arcSecPerPixelY;

        // The offsets are tangent-plane coordinates of the Wider image, which
        // was projected about its center, so the inverse projection is exact
        // (Issue #390)
        const rad = Math.PI / 180;
        const { raDeg, decDeg } = this._widerCenter;
        const { ra, dec } = FOVHips.tanToSky(raDeg * rad, decDeg * rad, offsetX / 3600 * rad, offsetY / 3600 * rad);
        return {
            raDeg: ((ra / rad % 360) + 360) % 360,
            decDeg: dec / rad
        };
    },

    /**
     * Show the Actual frame's center
     */
    showActualModeCoords() {
        if (!this.currentTarget) return;
        this.showCenterCoords(this.frameCenter());
    },

    /**
     * RA as "06h 17m 13.0s" and Dec as "+22° 31′ 05.0″", as the Center box
     * and the snapshot caption show them
     * @returns {{ra: string, dec: string}}
     */
    formatCenterCoords({ raDeg, decDeg }) {
        return {
            ra: TimeUtils.formatRAHMS(raDeg / 15),
            dec: TimeUtils.formatDecDMS(decDeg, '-')
        };
    },

    /**
     * Show RA/Dec in the Center coordinates box, and keep it for the
     * snapshot caption
     */
    showCenterCoords(center) {
        const el = document.getElementById('fov-center-coords');
        if (!el) return;
        this._shownCenter = center;
        const { ra, dec } = this.formatCenterCoords(center);
        el.textContent = `Center:\nRA:  ${ra}\nDec: ${dec}`;
        el.classList.add('active');
    },

    /**
     * The target's offset in the frame once the frame has been dragged off
     * it; null while the frame is centered on the target
     */
    targetFrameOffset() {
        if (!this._offsetCenter || !this.currentTarget) return null;
        return FOVCalculations.getTargetFrameOffset(this._offsetCenter, this.currentTarget, FOVCanvas.dragBoxAngle || 0);
    },

    /**
     * Whether the target still describes the frame: its center is inside
     * the frame, wherever the frame was dragged (Issue #96)
     */
    isTargetInView(fovData) {
        const offset = this.targetFrameOffset();
        return offset === null || FOVCalculations.isInFrame(offset, fovData);
    },

    /**
     * Percent of the field's area the target fills, as the ellipse the
     * canvas draws (a circle when both sizes are equal; Issue #331); null
     * without a target size or with the target out of the frame
     */
    getFieldCoverage(fovData) {
        if (!this.currentTarget?.size_max || !this.currentTarget?.size_min || !this.isTargetInView(fovData)) return null;
        const sizeMax = parseFloat(this.currentTarget.size_max);
        const sizeMin = parseFloat(this.currentTarget.size_min);
        const targetArea = Math.PI * (sizeMax / 2) * (sizeMin / 2);
        return (targetArea / (fovData.fovWidthArcmin * fovData.fovHeightArcmin)) * 100;
    },

    /**
     * With the target out of the frame, it no longer describes what's in
     * it: blank the Current Target card, drop the target rows from the
     * results, and turn off Target size. Back in the frame, restore them.
     */
    applyTargetInViewState(fovData) {
        this.displayTargetInfo();
        this.displayResults(fovData, this.getFieldCoverage(fovData));
        const showTarget = document.getElementById('fov-show-target');
        if (this._targetInView) {
            if (showTarget) showTarget.disabled = Boolean(this.currentTarget?.moving);
        } else {
            if (showTarget) {
                showTarget.checked = false;
                showTarget.disabled = true;
            }
            this.showTarget = false;
        }
    },

    /**
     * The snapshot caption: target, frame center and rotation, equipment.
     * Parts that aren't known are left out (#343).
     * @returns {string[]}
     */
    snapshotCaptionLines() {
        const lines = [];
        const target = this.currentTarget;
        if (target) {
            lines.push(target.common ? `${target.object} · ${target.common}` : target.object);
        }

        const rotation = FOVCalculations.normalizeRotation(FOVCanvas.dragBoxAngle);
        const rotationText = `Rotation ${Number(rotation.toFixed(1))}°`;
        if (this._shownCenter) {
            const { ra, dec } = this.formatCenterCoords(this._shownCenter);
            lines.push(`Center: RA ${ra}  Dec ${dec}  ·  ${rotationText}`);
        } else {
            lines.push(rotationText);
        }

        const telescope = SettingsManager.getSelectedTelescope();
        const sensor = SettingsManager.getSelectedSensor();
        const equipment = [telescope && `Telescope: ${telescope}`, sensor && `Camera: ${sensor}`].filter(Boolean);
        if (equipment.length) lines.push(equipment.join('  ·  '));
        return lines;
    },

    /**
     * Draw the caption at the bottom left of the snapshot, on a box just
     * big enough for the text, so it's part of the saved image (#343). A
     * line wider than the snapshot ends in an ellipsis.
     */
    drawSnapshotCaption(canvas, lines) {
        if (lines.length === 0) return;
        const ctx = canvas.getContext('2d');
        // In the snapshot's own pixels: the view's redraw leaves its scale
        // to the snapshot's size on the context (Issue #433)
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const fontPx = Math.max(APP_CONFIG.FOV_SNAPSHOT_CAPTION_MIN_FONT_PX,
            Math.round(canvas.width * APP_CONFIG.FOV_SNAPSHOT_CAPTION_FONT_FRACTION));
        const lineHeight = fontPx * APP_CONFIG.FOV_SNAPSHOT_CAPTION_LINE_HEIGHT;
        const padding = fontPx * APP_CONFIG.FOV_SNAPSHOT_CAPTION_PADDING_EM;
        const margin = fontPx * APP_CONFIG.FOV_SNAPSHOT_CAPTION_MARGIN_EM;
        ctx.font = `${fontPx}px ${getComputedStyle(document.body).fontFamily}`;

        const maxTextWidth = canvas.width - 2 * (margin + padding);
        const fitted = lines.map(line => this._fitText(ctx, line, maxTextWidth));
        const boxWidth = Math.max(...fitted.map(line => ctx.measureText(line).width)) + 2 * padding;
        const boxHeight = fitted.length * lineHeight + 2 * padding;
        const boxX = margin;
        const boxY = canvas.height - margin - boxHeight;

        ctx.fillStyle = APP_CONFIG.FOV_SNAPSHOT_CAPTION_BACKGROUND;
        ctx.fillRect(boxX, boxY, boxWidth, boxHeight);
        ctx.fillStyle = APP_CONFIG.FOV_SNAPSHOT_CAPTION_TEXT;
        ctx.textBaseline = 'middle';
        fitted.forEach((line, i) => {
            ctx.fillText(line, boxX + padding, boxY + padding + (i + 0.5) * lineHeight);
        });
    },

    /** The text, shortened with an ellipsis until it fits the width */
    _fitText(ctx, text, maxWidth) {
        if (ctx.measureText(text).width <= maxWidth) return text;
        let shortened = text;
        while (shortened.length > 1 && ctx.measureText(shortened + '…').width > maxWidth) {
            shortened = shortened.slice(0, -1);
        }
        return shortened.trimEnd() + '…';
    },

    /**
     * Take a snapshot of the view, captioned, and display it in a modal.
     * It's drawn again at the sky image's own size (its longer side is
     * FOV_DSS_FRAME_PIXELS), not copied from the screen-sized canvas
     * (Issue #433). In Wider that's the whole wider view with the dashed
     * frame, at the same size as an Actual snapshot rather than cropped to
     * the frame's few screen pixels.
     */
    takeSnapshot() {
        this._closeSnapshot?.();
        const k = APP_CONFIG.FOV_DSS_FRAME_PIXELS / Math.max(FOVCanvas.width, FOVCanvas.height);
        const snapCanvas = document.createElement('canvas');
        snapCanvas.width = Math.round(FOVCanvas.width * k);
        snapCanvas.height = Math.round(FOVCanvas.height * k);
        FOVCanvas.drawOn(snapCanvas, () => {
            if (this.largerMode) this.redrawLargeMode(this.lastFOVData);
            else this.drawActual(this.lastFOVData);
        });

        this.drawSnapshotCaption(snapCanvas, this.snapshotCaptionLines());

        // Show in modal overlay
        const overlay = document.createElement('div');
        overlay.className = 'fov-snapshot-overlay';
        // Escape closes it too, and so does leaving the view (Issue #433)
        const onKeydown = (e) => {
            if (e.key === 'Escape') close();
        };
        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKeydown);
            this._closeSnapshot = null;
        };
        document.addEventListener('keydown', onKeydown);
        this._closeSnapshot = close;

        const img = document.createElement('img');
        img.src = snapCanvas.toDataURL('image/jpeg', APP_CONFIG.FOV_SNAPSHOT_JPEG_QUALITY);
        // The webview's own menu would save or copy the image without a
        // usable name; the Save and Copy buttons do it properly
        img.addEventListener('contextmenu', e => e.preventDefault());

        const actions = document.createElement('div');
        actions.className = 'fov-snapshot-actions';
        const button = (id, label, className, onClick) => {
            const btn = document.createElement('button');
            btn.id = id;
            btn.textContent = label;
            btn.className = className;
            btn.addEventListener('click', onClick);
            actions.appendChild(btn);
        };
        button('fov-snapshot-save', 'Save', 'btn-secondary', () => this.saveSnapshot(snapCanvas));
        if (this.canCopySnapshot()) {
            button('fov-snapshot-copy', 'Copy', 'btn-secondary', () => this.copySnapshot(snapCanvas));
        }
        button('fov-snapshot-close', 'Close', 'btn-primary', close);

        overlay.appendChild(img);
        overlay.appendChild(actions);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) close();
        });
        document.body.appendChild(overlay);
    },

    /** The snapshot's default file name: the target's designation */
    snapshotFileName() {
        const name = this.currentTarget?.object ?? APP_CONFIG.FOV_SNAPSHOT_DEFAULT_NAME;
        // No spaces, and none of the characters a file name can't hold on
        // Windows, macOS or Linux
        return `${name.replace(/[\s\\/:*?"<>|]/g, '_')}.jpg`;
    },

    /** The canvas as a Blob of the given image type */
    _canvasBlob(canvas, type, quality) {
        return new Promise((resolve, reject) => {
            canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('the image could not be made')), type, quality);
        });
    },

    /**
     * Save the snapshot as a JPEG: through a Save dialog that starts in
     * Downloads on desktop, as a download on the web
     */
    async saveSnapshot(canvas) {
        const fileName = this.snapshotFileName();
        try {
            const blob = await this._canvasBlob(canvas, 'image/jpeg', APP_CONFIG.FOV_SNAPSHOT_JPEG_QUALITY);
            if (typeof window.__TAURI__ === 'undefined') {
                BackupManagerWeb.downloadBlob(blob, fileName);
                return;
            }
            // Start in Downloads: a bare name opens the dialog in the app's
            // working folder, the source folder under `just dev`
            const { downloadDir, join } = window.__TAURI__.path;
            const path = await window.__TAURI__.dialog.save({
                defaultPath: await join(await downloadDir(), fileName),
                filters: [{ name: 'JPEG image', extensions: ['jpg', 'jpeg'] }]
            });
            if (!path) return; // cancelled
            await window.__TAURI__.fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
            UIManager.showToast(`Snapshot saved as ${path.split(/[/\\]/).pop()}`, 'success');
        } catch (error) {
            console.error('Snapshot save failed:', error);
            UIManager.showToast('Snapshot not saved: ' + (error.message ?? error), 'error');
        }
    },

    /** Whether this browser or webview can put an image on the clipboard */
    canCopySnapshot() {
        return typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';
    },

    /** Copy the snapshot to the clipboard as a PNG, the image type clipboards take */
    async copySnapshot(canvas) {
        try {
            const blob = await this._canvasBlob(canvas, 'image/png');
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            UIManager.showToast('Snapshot copied', 'success');
        } catch (error) {
            console.error('Snapshot copy failed:', error);
            UIManager.showToast('Snapshot not copied: ' + (error.message ?? error), 'error');
        }
    },

    /**
     * Clear results and canvas
     */
    clearResults() {
        const resultsDiv = document.getElementById('fov-results');
        if (resultsDiv) {
            resultsDiv.innerHTML = '<p class="fov-placeholder">Select telescope and sensor to calculate field of view.</p>';
        }
        FOVCanvas.clear();
    },

    /**
     * Cleanup when view is destroyed
     */
    destroy() {
        // A download still under way must not paint the next visit (Issue #391)
        this.dssRenderGeneration++;
        this._skyRequest?.abort();
        this._closeSnapshot?.();
        if (this._telescopesHandler) {
            document.removeEventListener('telescopes-updated', this._telescopesHandler);
            this._telescopesHandler = null;
        }
        if (this._sensorsHandler) {
            document.removeEventListener('sensors-updated', this._sensorsHandler);
            this._sensorsHandler = null;
        }
        if (this._targetChangedHandler) {
            document.removeEventListener('current-target-changed', this._targetChangedHandler);
            this._targetChangedHandler = null;
        }
        if (this._appearanceHandler) {
            document.removeEventListener('appearance-changed', this._appearanceHandler);
            this._appearanceHandler = null;
        }
        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
            this._resizeObserver = null;
        }
        if (this._windowResizeHandler) {
            window.removeEventListener('resize', this._windowResizeHandler);
            this._windowResizeHandler = null;
        }
    }
};
