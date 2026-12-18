/**
 * equipment-form.js
 * The Manage Equipment fields that say what a filter passes and name a
 * sensor's curves, for PixInsight's SPCC and SPFC (Issue #504). All are
 * optional: a filter may be a name only, a sensor its size only.
 *
 * A filter's kind picks what else it has: a narrowband filter one band, a
 * multi-band filter two or more, each an emission line, its center and its
 * bandwidth (FWHM) in nm; a broadband filter the name of its curve in
 * SPCC's filter database. Curve names are free text, typed as SPCC shows
 * them: Astryx keeps no list of PixInsight's.
 *
 * A telescope's or sensor's role (Issue #506): imaging gear, or a guide
 * scope or guide camera. An imaging telescope names what it guides with:
 * a guide scope, or an off-axis guider (stored as its own name), and a
 * guide camera.
 */

const EquipmentForm = {

    // Each optional sensor field and its input
    SENSOR_FIELDS: [
        ['fitsCameraName', 'sensor-fits-camera-name'],
        ['qeCurve', 'sensor-qe-curve'],
        ['colorFilterCurveR', 'sensor-color-filter-curve-r'],
        ['colorFilterCurveG', 'sensor-color-filter-curve-g'],
        ['colorFilterCurveB', 'sensor-color-filter-curve-b'],
    ],

    // The filter's maker and model, and their inputs
    FILTER_TEXT_FIELDS: [
        ['maker', 'filter-maker'],
        ['model', 'filter-model'],
    ],

    NOT_SET_LABEL: 'Not set',
    OFF_AXIS_LABEL: 'Off-axis guider',

    _kind: '', // the picked filter kind; '' when not set

    // The guide gear form's picks (Issue #506): each role '' (imaging) or
    // 'guide'; the guide scope a guide scope's name, '' when not set;
    // _offAxis when the telescope guides through an off-axis guider
    _telescopeRole: '',
    _sensorRole: '',
    _guideScope: '',
    _offAxis: false,
    _guideCamera: '',

    // ── Roles and guide gear (Issue #506) ───────────────────────────────────

    /** Wire the role, guide scope and guide camera dropdowns */
    initGuideGearForm() {
        const roles = [
            { value: '', label: 'Imaging' },
            { value: APP_CONFIG.EQUIPMENT_ROLE_GUIDE, label: 'Guide' },
        ];
        ['telescope', 'sensor'].forEach(field => {
            const dropdown = document.getElementById(`${field}-role-dropdown`);
            if (!dropdown) return;
            document.getElementById(`${field}-role-menu`).innerHTML = this._menuItems(roles);
            Dropdown.wire(dropdown, { onSelect: item => this._setRole(field, item.dataset.value) });
        });
        const scope = document.getElementById('telescope-guide-scope-dropdown');
        if (scope) Dropdown.wire(scope, { onSelect: item => this._setGuideScope(item.dataset.value, item.dataset.offAxis === 'true') });
        const camera = document.getElementById('telescope-guide-camera-dropdown');
        if (camera) Dropdown.wire(camera, { onSelect: item => this._setGuideCamera(item.dataset.value) });
        this.fillTelescopeGuideGear({});
        this._setRole('sensor', '');
    },

    /**
     * Refill the guide scope and guide camera menus from the saved guide
     * gear, keeping the picks that still exist
     */
    fillGuideGearMenus() {
        const scopeMenu = document.getElementById('telescope-guide-scope-menu');
        const cameraMenu = document.getElementById('telescope-guide-camera-menu');
        if (!scopeMenu || !cameraMenu) return;
        const names = items => Object.keys(items).map(name => ({ value: name, label: name }));
        scopeMenu.innerHTML = this._menuItems([
            { value: '', label: this.NOT_SET_LABEL },
            { value: '', label: this.OFF_AXIS_LABEL, offAxis: true },
            ...names(DataManager.getGuideScopes()),
        ]);
        cameraMenu.innerHTML = this._menuItems([
            { value: '', label: this.NOT_SET_LABEL },
            ...names(DataManager.getGuideCameras()),
        ]);
        if (this._guideScope && !DataManager.getGuideScopes()[this._guideScope]) this._guideScope = '';
        if (this._guideCamera && !DataManager.getGuideCameras()[this._guideCamera]) this._guideCamera = '';
        this._setGuideScope(this._guideScope, this._offAxis);
        this._setGuideCamera(this._guideCamera);
    },

    /** The telescope form's role and guide gear, as record fields */
    readTelescopeGuideGear(name) {
        if (this._telescopeRole) return { role: this._telescopeRole };
        const gear = {};
        const guideScope = this._offAxis ? name : this._guideScope;
        if (guideScope) gear.guideScope = guideScope;
        if (this._guideCamera) gear.guideCamera = this._guideCamera;
        return gear;
    },

    /** Fill the telescope form's role and guide gear ({} clears them) */
    fillTelescopeGuideGear(telescope, name = '') {
        this._offAxis = !!name && telescope.guideScope === name;
        this._guideScope = this._offAxis ? '' : (telescope.guideScope ?? '');
        this._guideCamera = telescope.guideCamera ?? '';
        this._setRole('telescope', telescope.role ?? '');
        this.fillGuideGearMenus();
    },

    /** The role picked on the telescope or sensor form ('' for imaging) */
    pickedRole(field) {
        return field === 'telescope' ? this._telescopeRole : this._sensorRole;
    },

    /**
     * A telescope's role and guide gear as card detail lines (escaped
     * HTML): a guide scope says so; an imaging telescope names what it
     * guides with and, with both known, the guide scale at Bin1 and Bin2
     */
    describeTelescope(name, telescope) {
        if (DataManager.isGuideGear(telescope)) return ['Guide scope'];
        const rig = DataManager.guideRig(name);
        if (!rig) return [];
        const lines = [];
        const through = rig.offAxis ? this.OFF_AXIS_LABEL : rig.scopeName;
        const guide = [through, rig.cameraName].filter(Boolean).map(text => HtmlUtils.escapeHtml(text)).join(' with ');
        lines.push(`Guides: ${guide}`);
        if (rig.scaleArcsec != null) {
            const bins = APP_CONFIG.GUIDE_BINNINGS.map(bin => `${(rig.scaleArcsec * bin).toFixed(2)}"/px at Bin${bin}`);
            lines.push(`Guide scale: ${bins.join(', ')}`);
        }
        return lines;
    },

    _setRole(field, role) {
        if (field === 'telescope') this._telescopeRole = role;
        else this._sensorRole = role;
        const label = document.getElementById(`${field}-role-label`);
        const item = [...document.querySelectorAll(`#${field}-role-menu .astryx-dropdown-item`)].find(i => i.dataset.value === role);
        if (label) label.textContent = item?.textContent ?? '';
        this._markSelected(`${field}-role-menu`, i => i === item);
        // A guide scope guides; it names no guide gear of its own
        const group = document.getElementById('telescope-guide-gear-group');
        if (field === 'telescope' && group) group.hidden = !!role;
    },

    _setGuideScope(name, offAxis) {
        this._guideScope = offAxis ? '' : name;
        this._offAxis = offAxis;
        const label = document.getElementById('telescope-guide-scope-label');
        if (label) label.textContent = offAxis ? this.OFF_AXIS_LABEL : (name || this.NOT_SET_LABEL);
        this._markSelected('telescope-guide-scope-menu', i => (i.dataset.offAxis === 'true') === offAxis && i.dataset.value === this._guideScope);
    },

    _setGuideCamera(name) {
        this._guideCamera = name;
        const label = document.getElementById('telescope-guide-camera-label');
        if (label) label.textContent = name || this.NOT_SET_LABEL;
        this._markSelected('telescope-guide-camera-menu', i => i.dataset.value === name);
    },

    _markSelected(menuId, isPicked) {
        document.querySelectorAll(`#${menuId} .astryx-dropdown-item`).forEach(i => i.classList.toggle('selected', isPicked(i)));
    },

    /** Dropdown items ({value, label, offAxis}) as escaped HTML */
    _menuItems(items) {
        return items.map(({ value, label, offAxis }) =>
            `<div class="astryx-dropdown-item" data-value="${HtmlUtils.escapeHtml(value)}"${offAxis ? ' data-off-axis="true"' : ''}>${HtmlUtils.escapeHtml(label)}</div>`
        ).join('');
    },

    // ── Sensors ──────────────────────────────────────────────────────────────

    /**
     * The optional sensor fields the form has, trimmed, and its role
     * (Issue #506); blanks left out
     */
    readSensorDetails() {
        const details = this._readText(this.SENSOR_FIELDS);
        if (this._sensorRole) details.role = this._sensorRole;
        return details;
    },

    /** Fill the optional sensor fields from a sensor record ({} clears them) */
    fillSensorDetails(sensor) {
        this._fillText(this.SENSOR_FIELDS, sensor);
        this._setRole('sensor', sensor.role ?? '');
    },

    /** A sensor's optional fields as card detail lines (escaped HTML) */
    describeSensor(sensor) {
        const lines = [];
        if (DataManager.isGuideGear(sensor)) lines.push('Guide camera');
        if (sensor.fitsCameraName) lines.push(`FITS camera: ${HtmlUtils.escapeHtml(sensor.fitsCameraName)}`);
        if (sensor.qeCurve) lines.push(`QE curve: ${HtmlUtils.escapeHtml(sensor.qeCurve)}`);
        const curves = [sensor.colorFilterCurveR, sensor.colorFilterCurveG, sensor.colorFilterCurveB].filter(Boolean);
        if (curves.length > 0) lines.push(`Color filters: ${curves.map(c => HtmlUtils.escapeHtml(c)).join(', ')}`);
        return lines;
    },

    // ── Filters ──────────────────────────────────────────────────────────────

    /** Wire the filter form's kind dropdown and Add Band button */
    initFilterForm() {
        const dropdown = document.getElementById('filter-kind-dropdown');
        const menu = document.getElementById('filter-kind-dropdown-menu');
        if (!dropdown || !menu) return;
        const items = [{ id: '', label: this.NOT_SET_LABEL }, ...APP_CONFIG.FILTER_KINDS];
        menu.innerHTML = items.map(kind =>
            `<div class="astryx-dropdown-item" data-value="${HtmlUtils.escapeHtml(kind.id)}">${HtmlUtils.escapeHtml(kind.label)}</div>`
        ).join('');
        Dropdown.wire(dropdown, {
            markSelected: true,
            onSelect: item => this.setKind(item.dataset.value),
        });
        document.getElementById('filter-add-band-btn')?.addEventListener('click', () => {
            this.addBandRow();
            this._updateBandControls();
        });
        this.clearFilterForm();
    },

    /**
     * Show the fields the kind has: bands for narrowband and multi-band
     * (starting with as many empty rows as the kind needs), the SPCC curve
     * for broadband
     */
    setKind(kind) {
        this._kind = kind;
        const label = document.getElementById('filter-kind-dropdown-label');
        if (label) label.textContent = APP_CONFIG.FILTER_KINDS.find(k => k.id === kind)?.label ?? this.NOT_SET_LABEL;
        document.querySelectorAll('#filter-kind-dropdown-menu .astryx-dropdown-item').forEach(item =>
            item.classList.toggle('selected', item.dataset.value === kind));

        const hasBands = this._minBands(kind) > 0;
        document.getElementById('filter-bands-group').hidden = !hasBands;
        document.getElementById('filter-spcc-curve-group').hidden = kind !== 'broadband';
        if (hasBands) {
            while (this._bandRows().length < this._minBands(kind)) this.addBandRow();
            this._updateBandControls();
        }
    },

    /** The fewest bands a kind has: 1 narrowband, 2 multi-band, else none */
    _minBands(kind) {
        return { narrowband: 1, multiband: 2 }[kind] ?? 0;
    },

    _bandRows() {
        return [...document.querySelectorAll('#filter-bands-list .filter-band-row')];
    },

    /**
     * Add a band row; picking its line fills in the line's wavelength,
     * which stays editable since a filter's center can sit a little off it
     */
    addBandRow(band = {}) {
        const list = document.getElementById('filter-bands-list');
        const row = document.createElement('div');
        row.className = 'filter-band-row';
        const line = APP_CONFIG.EMISSION_LINES.find(l => l.id === band.line);
        row.dataset.line = line?.id ?? '';
        row.innerHTML = `
            <div class="astryx-dropdown filter-band-line">
                <div class="astryx-dropdown-trigger" aria-label="Emission line">
                    <span class="filter-band-line-label">${HtmlUtils.escapeHtml(line?.label ?? 'Line')}</span>
                    <span class="astryx-dropdown-arrow">▼</span>
                </div>
                <div class="astryx-dropdown-menu">
                    ${APP_CONFIG.EMISSION_LINES.map(l =>
                        `<div class="astryx-dropdown-item${l.id === line?.id ? ' selected' : ''}" data-value="${HtmlUtils.escapeHtml(l.id)}">${HtmlUtils.escapeHtml(l.label)}</div>`
                    ).join('')}
                </div>
            </div>
            <input type="number" class="filter-band-wavelength" step="0.1" min="0" placeholder="Center nm"
                   aria-label="Center wavelength (nm)" value="${HtmlUtils.escapeHtml(String(band.wavelengthNm ?? ''))}">
            <input type="number" class="filter-band-fwhm" step="0.1" min="0" placeholder="FWHM nm"
                   aria-label="Bandwidth, FWHM (nm)" value="${HtmlUtils.escapeHtml(String(band.fwhmNm ?? ''))}">
            <button class="btn-sm btn-danger filter-band-remove">Remove</button>
        `;
        Dropdown.wire(row.querySelector('.filter-band-line'), {
            label: row.querySelector('.filter-band-line-label'),
            markSelected: true,
            onSelect: item => {
                row.dataset.line = item.dataset.value;
                const wavelength = APP_CONFIG.EMISSION_LINES.find(l => l.id === item.dataset.value)?.wavelengthNm;
                if (wavelength !== null && wavelength !== undefined) {
                    row.querySelector('.filter-band-wavelength').value = wavelength;
                }
            },
        });
        row.querySelector('.filter-band-remove').addEventListener('click', () => {
            row.remove();
            this._updateBandControls();
        });
        list.appendChild(row);
    },

    /**
     * A narrowband filter has one band: no Add Band once it has it. No row
     * can be removed below the kind's fewest.
     */
    _updateBandControls() {
        const rows = this._bandRows();
        document.getElementById('filter-add-band-btn').hidden = this._kind === 'narrowband' && rows.length >= 1;
        const canRemove = rows.length > this._minBands(this._kind);
        rows.forEach(row => { row.querySelector('.filter-band-remove').hidden = !canRemove; });
    },

    /**
     * The filter's details from the form, only those its kind has, blanks
     * left out. Returns { details } or { error } for a toast.
     */
    readFilterDetails() {
        const details = this._readText(this.FILTER_TEXT_FIELDS);
        const kind = this._kind;
        if (kind === '') return { details };
        details.kind = kind;

        if (kind === 'broadband') {
            const curve = document.getElementById('filter-spcc-curve').value.trim();
            if (curve !== '') details.spccCurve = curve;
        }

        if (this._minBands(kind) > 0) {
            const rows = this._bandRows();
            if (kind === 'narrowband' && rows.length !== 1) return { error: 'A narrowband filter has one band' };
            if (kind === 'multiband' && rows.length < 2) return { error: 'A multi-band filter has two or more bands' };
            const bands = [];
            for (const row of rows) {
                const wavelengthNm = parseFloat(row.querySelector('.filter-band-wavelength').value);
                const fwhmNm = parseFloat(row.querySelector('.filter-band-fwhm').value);
                if (row.dataset.line === '') return { error: 'Pick each band\'s line' };
                if (!(wavelengthNm > 0) || !(fwhmNm > 0)) {
                    return { error: 'Each band needs a center and a bandwidth (FWHM) greater than zero' };
                }
                bands.push({ line: row.dataset.line, wavelengthNm, fwhmNm });
            }
            details.bands = bands;
        }
        return { details };
    },

    /** Fill the filter form from a saved filter, to change it */
    fillFilterForm(name, filter) {
        this.clearFilterForm();
        document.getElementById('filter-name').value = name;
        this._fillText(this.FILTER_TEXT_FIELDS, filter);
        document.getElementById('filter-spcc-curve').value = filter.spccCurve ?? '';
        (filter.bands ?? []).forEach(band => this.addBandRow(band));
        this.setKind(filter.kind ?? '');
    },

    /** Empty the filter form, kind not set */
    clearFilterForm() {
        document.getElementById('filter-name').value = '';
        this._fillText(this.FILTER_TEXT_FIELDS, {});
        document.getElementById('filter-spcc-curve').value = '';
        document.getElementById('filter-bands-list').innerHTML = '';
        this.setKind('');
    },

    /** A filter's details as card detail lines (escaped HTML) */
    describeFilter(filter) {
        const lines = [];
        const kind = APP_CONFIG.FILTER_KINDS.find(k => k.id === filter.kind);
        if (kind) lines.push(HtmlUtils.escapeHtml(kind.label));
        if (filter.bands?.length > 0) {
            lines.push(filter.bands.map(band => {
                const line = APP_CONFIG.EMISSION_LINES.find(l => l.id === band.line)?.label ?? band.line;
                return HtmlUtils.escapeHtml(`${line} ${band.wavelengthNm} nm, ${band.fwhmNm} nm wide`);
            }).join('<br>'));
        }
        if (filter.spccCurve) lines.push(`SPCC curve: ${HtmlUtils.escapeHtml(filter.spccCurve)}`);
        const makerModel = [filter.maker, filter.model].filter(Boolean).join(' ');
        if (makerModel) lines.push(HtmlUtils.escapeHtml(makerModel));
        return lines;
    },

    // ── Shared ───────────────────────────────────────────────────────────────

    _readText(fields) {
        const values = {};
        fields.forEach(([field, id]) => {
            const value = document.getElementById(id)?.value.trim() ?? '';
            if (value !== '') values[field] = value;
        });
        return values;
    },

    _fillText(fields, record) {
        fields.forEach(([field, id]) => {
            const input = document.getElementById(id);
            if (input) input.value = record[field] ?? '';
        });
    },
};
