/**
 * visibility-limit-view.js
 * The Utilities view's Visibility Limit card (Issue #559): the faintest star
 * or asteroid a sub, or a stack of them, shows for the telescope, sensor,
 * exposure, sky and filter chosen. The sums are getVisibilityLimits', the
 * asteroid check's own. The choices are kept until the app closes; a
 * telescope and sensor not picked here are the Viewfinder's, and a Bortle
 * class not picked is the current location's.
 */

const VisibilityLimitView = {
    telescope: null,    // names; null until picked here
    sensor: null,
    bortle: null,       // 1 to 9; null until picked here
    exposureS: APP_CONFIG.SEQ_PLAN_DEFAULT_EXPOSURE_S,
    subs: 1,
    moon: APP_CONFIG.VISIBILITY_LIMIT.MOONS[0].id,
    filter: APP_CONFIG.VISIBILITY_LIMIT.FILTERS[0].id,
    _handlers: [],

    /** Wire the card's controls and show the limits */
    init() {
        if (!document.getElementById('utilities-visibility-limit')) return;
        const { MOONS, FILTERS, EXPOSURE_RANGE_S, SUBS_RANGE } = APP_CONFIG.VISIBILITY_LIMIT;

        this._wire('vl-telescope', value => { this.telescope = value; });
        this._wire('vl-sensor', value => { this.sensor = value; });
        this._wire('vl-bortle', value => { this.bortle = Number(value); });
        this._wire('vl-moon', value => { this.moon = value; });
        this._wire('vl-filter', value => { this.filter = value; });
        this._fill('vl-moon', MOONS.map(({ id, label }) => ({ value: id, label })), this.moon);
        this._fill('vl-filter', FILTERS.map(({ id, label }) => ({ value: id, label })), this.filter);
        this._wireNumber('vl-exposure', 'exposureS', EXPOSURE_RANGE_S);
        this._wireNumber('vl-subs', 'subs', SUBS_RANGE);

        const on = (type, handler) => {
            document.addEventListener(type, handler);
            this._handlers.push([type, handler]);
        };
        const refresh = () => this.render();
        on('telescopes-updated', refresh);
        on('sensors-updated', refresh);
        on('locations-updated', refresh);
        // A new current location brings its own sky
        on('selected-location-changed', () => {
            this.bortle = null;
            this.render();
        });
        this.render();
    },

    destroy() {
        this._handlers.forEach(([type, handler]) => document.removeEventListener(type, handler));
        this._handlers = [];
    },

    _wire(prefix, pick) {
        Dropdown.wire(document.getElementById(`${prefix}-dropdown`), {
            label: document.getElementById(`${prefix}-label`),
            markSelected: true,
            onSelect: item => {
                pick(item.dataset.value);
                this.render();
            },
        });
    },

    /** A number box: worked out as it's typed, and put in range when left */
    _wireNumber(id, key, { MIN, MAX }) {
        const input = document.getElementById(id);
        input.min = MIN;
        input.max = MAX;
        input.value = this[key];
        input.addEventListener('input', () => {
            const typed = parseInt(input.value, 10);
            if (!Number.isFinite(typed)) return;
            this[key] = Math.min(MAX, Math.max(MIN, typed));
            this._showLimits();
        });
        input.addEventListener('change', () => { input.value = this[key]; });
    },

    /** Fill a menu, its label the picked choice's or the placeholder */
    _fill(prefix, choices, picked, placeholder = '') {
        const menu = document.getElementById(`${prefix}-menu`);
        menu.innerHTML = '';
        choices.forEach(({ value, label }) => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = value;
            item.textContent = label;
            item.classList.toggle('selected', value === picked);
            menu.appendChild(item);
        });
        document.getElementById(`${prefix}-label`).textContent = choices.find(c => c.value === picked)?.label ?? placeholder;
        return menu;
    },

    /** The names and Bortle class in use: those picked here, else the app's */
    _inUse() {
        const telescopes = DataManager.getImagingTelescopes();
        const sensors = DataManager.getImagingSensors();
        const location = DataManager.getLocation(SettingsManager.getSelectedLocation());
        return {
            telescope: telescopes[this.telescope] ? this.telescope : SettingsManager.getSelectedTelescope(),
            sensor: sensors[this.sensor] ? this.sensor : SettingsManager.getSelectedSensor(),
            bortle: this.bortle ?? location?.bortle ?? APP_CONFIG.DEFAULT_BORTLE,
        };
    },

    /** The menus that depend on the equipment and location, then the limits */
    render() {
        const { telescope, sensor, bortle } = this._inUse();
        const named = names => Object.keys(names).map(name => ({ value: name, label: name }));
        Dropdown.appendManageItem(this._fill('vl-telescope', named(DataManager.getImagingTelescopes()), telescope, 'Select telescope...'),
            'Manage equipment…', () => UIManager.openManageEquipmentModal('telescopes'));
        Dropdown.appendManageItem(this._fill('vl-sensor', named(DataManager.getImagingSensors()), sensor, 'Select sensor...'),
            'Manage equipment…', () => UIManager.openManageEquipmentModal('sensors'));
        this._fill('vl-bortle', APP_CONFIG.BORTLE_SKY_MAG.map((_, i) => ({ value: i + 1, label: String(i + 1) })), bortle);
        this._showLimits();
    },

    _showLimits() {
        const { MOONS, FILTERS } = APP_CONFIG.VISIBILITY_LIMIT;
        const names = this._inUse();
        const telescope = DataManager.getImagingTelescopes()[names.telescope];
        const arcsecPerPixel = FOVCalculations.plateScale(telescope, DataManager.getImagingSensors()[names.sensor]);
        const limits = arcsecPerPixel && telescope.aperture ? getVisibilityLimits({
            apertureMm: telescope.aperture,
            arcsecPerPixel,
            exposureS: this.exposureS,
            bortle: names.bortle,
            moonIllumination: MOONS.find(m => m.id === this.moon).illumination,
            transmission: FILTERS.find(f => f.id === this.filter).transmission,
            subs: this.subs,
        }) : null;
        const text = magnitude => (limits ? `magnitude ${magnitude.toFixed(1)}` : '—');
        document.getElementById('vl-eye').textContent = text(limits?.eye);
        document.getElementById('vl-software').textContent = text(limits?.software);
    },
};
