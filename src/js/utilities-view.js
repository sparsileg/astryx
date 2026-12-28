/**
 * utilities-view.js
 * Utilities view: its cards, each opened and closed by its title (Issue
 * #558), the sky-condition links and the Dust Mote Estimator. The other cards
 * are guide-settings-view.js, close-pass-view.js and visibility-limit-view.js
 */

const UtilitiesView = {
    // Sky Conditions links: each site takes the location's coordinates in
    // its own URL format
    SKY_LINKS: [
        { label: 'Astrospheric', url: (lat, lon) => `https://astrospheric.com/?Latitude=${lat}&Longitude=${lon}&Loc=Forecast` },
        { label: 'Clear Outside', url: (lat, lon) => `https://clearoutside.com/forecast/${lat}/${lon}?view=current` },
        { label: 'Clouds', url: (lat, lon) => `https://zoom.earth/maps/satellite/#view=${lat},${lon},8z` },
        { label: 'Light Pollution', url: (lat, lon) => `https://www.lightpollutionmap.info/#zoom=16.0&lat=${lat}&lon=${lon}` }
    ],

    OPEN_CARDS_KEY: 'utilitiesOpenCards',   // localStorage key: the open cards' ids

    // Location chosen in the Sky Conditions dropdown
    _skyLocation: null,

    /**
     * Initialize the view
     */
    init() {
        this.initCards();
        this.initSkyConditions();
        this.renderDustMoteCalculator();
        GuideSettingsView.init();
        ClosePassView.init();
        VisibilityLimitView.init();

        // Listen for location updates
        this._locationsHandler = () => this.renderSkyConditions();
        document.addEventListener('locations-updated', this._locationsHandler);
        // A new current location becomes the Sky Conditions location
        this._selectedLocationHandler = (e) => {
            this._skyLocation = e.detail.locationName;
            this.renderSkyConditions();
        };
        document.addEventListener('selected-location-changed', this._selectedLocationHandler);
        // Equipment added from the calculator's own "Manage equipment…" (Issue #493)
        this._equipmentHandler = () => this.fillDustEquipmentMenus();
        document.addEventListener('telescopes-updated', this._equipmentHandler);
        document.addEventListener('sensors-updated', this._equipmentHandler);
    },

    /** Open the cards left open, and wire each title to open and close its card */
    initCards() {
        const open = this._savedOpenCards();
        document.querySelectorAll('.utility-header').forEach(header => {
            const card = header.closest('.card');
            header.tabIndex = 0;
            header.setAttribute('role', 'button');
            this._setCardOpen(card, open.includes(card.id));
            const toggle = () => {
                this._setCardOpen(card, header.getAttribute('aria-expanded') === 'false');
                this._saveOpenCards();
            };
            header.addEventListener('click', (e) => {
                if (!e.target.closest('.tooltip-icon')) toggle();
            });
            header.addEventListener('keydown', (e) => {
                if (!Dropdown.isPickKey(e.key)) return;
                e.preventDefault();
                toggle();
            });
        });
    },

    /** Open a card, for a tutorial step inside it */
    openCard(id) {
        const card = document.getElementById(id);
        if (!card) return;
        this._setCardOpen(card, true);
        this._saveOpenCards();
    },

    _setCardOpen(card, open) {
        card.querySelector('.utility-header').setAttribute('aria-expanded', String(open));
        card.querySelector('.card-body').hidden = !open;
    },

    _savedOpenCards() {
        try {
            return JSON.parse(localStorage.getItem(this.OPEN_CARDS_KEY)) ?? [];
        } catch (e) {
            Log.debug('Open utilities not read:', e);
            return [];
        }
    },

    _saveOpenCards() {
        const open = [...document.querySelectorAll('.utility-header[aria-expanded="true"]')].map(h => h.closest('.card').id);
        try {
            localStorage.setItem(this.OPEN_CARDS_KEY, JSON.stringify(open));
        } catch (e) {
            Log.debug('Open utilities not saved:', e);
        }
    },

    /**
     * Wire the Sky Conditions location dropdown and render the card
     */
    initSkyConditions() {
        const dropdown = document.getElementById('sky-location-dropdown');
        if (!dropdown) return;

        this._skyLocation = SettingsManager.getSelectedLocation();

        Dropdown.wire(dropdown, {
            onSelect: (item) => {
                this._skyLocation = item.dataset.value;
                this.renderSkyConditions();
            }
        });

        this.renderSkyConditions();
    },

    /**
     * Fill the location menu and point the links at the chosen location,
     * the current location to start with (Issue #286)
     */
    renderSkyConditions() {
        const row = document.getElementById('sky-conditions-row');
        const empty = document.getElementById('sky-conditions-empty');
        const menu = document.getElementById('sky-location-menu');
        const label = document.getElementById('sky-location-label');
        const links = document.getElementById('sky-conditions-links');
        if (!row || !empty || !menu || !label || !links) return;

        const locations = DataManager.getLocations();
        const names = Object.keys(locations);
        row.hidden = names.length === 0;
        empty.hidden = names.length > 0;
        if (names.length === 0) return;

        if (!locations[this._skyLocation]) this._skyLocation = names[0];
        const location = locations[this._skyLocation];

        menu.innerHTML = '';
        names.forEach(name => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = name;
            item.textContent = name;
            if (name === this._skyLocation) item.classList.add('selected');
            menu.appendChild(item);
        });
        label.textContent = this._skyLocation;

        links.innerHTML = '';
        this.SKY_LINKS.forEach((link, i) => {
            if (i > 0) {
                const separator = document.createElement('span');
                separator.className = 'sky-link-separator';
                separator.textContent = '•';
                links.appendChild(separator);
            }
            const a = document.createElement('a');
            a.className = 'block-link';
            a.href = link.url(location.latitude, location.longitude);
            a.target = '_blank';
            a.textContent = link.label;
            links.appendChild(a);
        });
    },

    /**
     * Fill the dust mote calculator's dropdowns and wire them
     */
    renderDustMoteCalculator() {
        const telescopeDropdown = document.getElementById('dust-telescope-dropdown');
        const sensorDropdown = document.getElementById('dust-sensor-dropdown');
        if (!telescopeDropdown || !sensorDropdown) return;

        this.fillDustEquipmentMenus();

        Dropdown.wire(telescopeDropdown, {
            label: document.getElementById('dust-telescope-label'),
            markSelected: true,
            onSelect: (item) => {
                const tel = DataManager.getTelescope(item.dataset.value);
                const focalRatioInput = document.getElementById('dust-focal-ratio');
                if (tel && focalRatioInput) {
                    // The filters and sensor window sit in the reduced (or Barlowed) beam
                    const effectiveFocalLength = FOVCalculations.getEffectiveFocalLength(tel.focalLength, tel.multiplier);
                    focalRatioInput.value = (effectiveFocalLength / tel.aperture).toFixed(1);
                } else if (focalRatioInput) {
                    focalRatioInput.value = '';
                }
                this.calculateDustMote();
            }
        });

        Dropdown.wire(sensorDropdown, {
            label: document.getElementById('dust-sensor-label'),
            markSelected: true,
            onSelect: (item) => {
                const sensor = DataManager.getSensor(item.dataset.value);
                const pixelSizeInput = document.getElementById('dust-pixel-size');
                if (sensor && pixelSizeInput) {
                    pixelSizeInput.value = ((sensor.pixelSizeX + sensor.pixelSizeY) / 2).toFixed(2);
                } else if (pixelSizeInput) {
                    pixelSizeInput.value = '';
                }
                this.calculateDustMote();
            }
        });

        // Dynamically recalculate when manual inputs change
        ['dust-focal-ratio', 'dust-pixel-size', 'dust-spot-pixels'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', () => this.calculateDustMote());
        });
    },

    /**
     * Fill the dust mote calculator's telescope and sensor menus, each
     * ending in "Manage equipment…" (Issue #493). Refilled when equipment
     * changes, keeping a pick that still exists; a deleted one goes back
     * to the placeholder, its value left in the field
     */
    fillDustEquipmentMenus() {
        const lists = [
            { id: 'dust-telescope', names: Object.keys(DataManager.getImagingTelescopes()), placeholder: 'Select telescope...', tab: 'telescopes' },
            { id: 'dust-sensor', names: Object.keys(DataManager.getImagingSensors()), placeholder: 'Select sensor...', tab: 'sensors' }
        ];
        lists.forEach(({ id, names, placeholder, tab }) => {
            const menu = document.getElementById(`${id}-menu`);
            const label = document.getElementById(`${id}-label`);
            if (!menu || !label) return;
            const picked = menu.querySelector('.astryx-dropdown-item.selected')?.dataset.value;
            menu.innerHTML = '';
            ['', ...names].forEach(name => {
                const item = document.createElement('div');
                item.className = 'astryx-dropdown-item';
                item.dataset.value = name;
                item.textContent = name || placeholder;
                item.classList.toggle('selected', !!picked && name === picked);
                menu.appendChild(item);
            });
            Dropdown.appendManageItem(menu, 'Manage equipment…', () => UIManager.openManageEquipmentModal(tab));
            if (picked && !names.includes(picked)) label.textContent = placeholder;
        });
    },

    /**
     * Calculate dust mote distance and display results
     */
    calculateDustMote() {
        const fRatio = parseFloat(document.getElementById('dust-focal-ratio').value);
        const pixelSize = parseFloat(document.getElementById('dust-pixel-size').value);
        const spotPixels = parseFloat(document.getElementById('dust-spot-pixels').value);

        if (isNaN(fRatio) || isNaN(pixelSize) || isNaN(spotPixels) ||
            fRatio <= 0 || pixelSize <= 0 || spotPixels <= 0) {
            const result = document.getElementById('dust-result');
            const sum = document.getElementById('dust-mote-summary');
            if (result) result.textContent = '—';
            if (sum)  sum.textContent = '—';
            return;
        }

        // Convert spot diameter from pixels to mm
        const spotDiameterMm = (spotPixels * pixelSize) / 1000;

        // The beam from an f/N telescope narrows by 1 mm of width per N mm of
        // travel, so a speck d mm from the sensor casts a shadow whose edge
        // fades from d/N - s to d/N + s across (s = speck size). Measured
        // where the edge has faded halfway, the diameter is d/N.
        // Hence distance = spot_diameter_mm * f_ratio.
        const distanceMm = spotDiameterMm * fRatio;

        const result  = document.getElementById('dust-result');
        const summary = document.getElementById('dust-mote-summary');
        if (result)  result.textContent  = `${distanceMm.toFixed(1)} mm`;
        if (summary)  summary.textContent  = `${spotDiameterMm.toFixed(3)} mm`;
    },

    /**
     * Cleanup when view is destroyed
     */
    destroy() {
        GuideSettingsView.destroy();
        ClosePassView.destroy();
        VisibilityLimitView.destroy();
        if (this._locationsHandler) {
            document.removeEventListener('locations-updated', this._locationsHandler);
            this._locationsHandler = null;
        }
        if (this._selectedLocationHandler) {
            document.removeEventListener('selected-location-changed', this._selectedLocationHandler);
            this._selectedLocationHandler = null;
        }
        if (this._equipmentHandler) {
            document.removeEventListener('telescopes-updated', this._equipmentHandler);
            document.removeEventListener('sensors-updated', this._equipmentHandler);
            this._equipmentHandler = null;
        }
    }

};

// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
