/**
 * ui-manager.js
 * Manages common UI elements (modals, theme selector, toasts, etc.)
 */

const UIManager = {
    currentModal: null,
    _modalOpener: null,

    /**
     * Initialize UI components
     */
    init() {
        this.setupThemeSelector();
        this.setupFontSizeSelector();
        this.setupWindowSizeSelector();
        this.setupSystemMenus();
        this.setupModalCloseHandlers();
        this.initializeSidebarLocationDropdown();
    },

    /**
     * Setup theme selector dropdown
     */
    setupThemeSelector() {
        const themeDropdown = document.getElementById('theme-dropdown');
        const themeMenu = document.getElementById('theme-dropdown-menu');
        const themeLabel = document.getElementById('theme-dropdown-label');

        if (!themeDropdown || !themeMenu || !themeLabel) return;

        // Set initial label
        const currentTheme = SettingsManager.getTheme();
        const initialItem = themeMenu.querySelector(`[data-value="${currentTheme}"]`);
        if (initialItem) themeLabel.textContent = initialItem.textContent;

        Dropdown.wire(themeDropdown, {
            label: themeLabel,
            onSelect: item => SettingsManager.updateTheme(item.dataset.value)
        });
    },

    /**
     * Font size dropdown beside the theme; sizes come from APP_CONFIG (issue #272)
     */
    setupFontSizeSelector() {
        const dropdown = document.getElementById('font-size-dropdown');
        const menu = document.getElementById('font-size-dropdown-menu');
        if (!dropdown || !menu) return;

        for (let px = APP_CONFIG.FONT_SIZE_MIN_PX; px <= APP_CONFIG.FONT_SIZE_MAX_PX; px++) {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = px;
            item.textContent = `${px} px`;
            menu.appendChild(item);
        }

        Dropdown.wire(dropdown, {
            onSelect: item => SettingsManager.updateFontSize(Number(item.dataset.value))
        });
    },

    /**
     * Setup the Window Size dropdown: desktop only, since a web page can't
     * resize its own browser window (Issue #357)
     */
    setupWindowSizeSelector() {
        const row = document.getElementById('window-size-row');
        const dropdown = document.getElementById('window-size-dropdown');
        const menu = document.getElementById('window-size-dropdown-menu');
        const label = document.getElementById('window-size-dropdown-label');
        if (!window.__TAURI__ || !row || !dropdown || !menu || !label) return;

        row.hidden = false;

        // The label reads "Window size" at start-up, then shows the window's
        // size from the first resize (a preset or a drag) or after a delay,
        // whichever comes first
        const showSize = () => {
            clearTimeout(labelTimer);
            label.textContent = `${window.innerWidth}×${window.innerHeight}`;
        };
        const labelTimer = setTimeout(showSize, APP_CONFIG.WINDOW_SIZE_LABEL_DELAY_MS);
        window.addEventListener('resize', showSize);

        APP_CONFIG.WINDOW_SIZE_PRESETS.forEach((preset, index) => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = index;
            item.textContent = `${preset.label} (${preset.width}×${preset.height})`;
            menu.appendChild(item);
        });

        Dropdown.wire(dropdown, {
            onSelect: item => this.applyWindowSize(APP_CONFIG.WINDOW_SIZE_PRESETS[Number(item.dataset.value)])
        });
    },

    /**
     * Resize the desktop window to a preset and centre it. The preset is
     * capped to the monitor's usable area (less taskbar/panels and the
     * window's own title bar and borders); only the height is cut when the
     * screen is short, so the width stays at the preset (Issue #357).
     * Then sets the preset's font size, saved like a choice from the Font
     * Size dropdown.
     * @param {{label: string, width: number, height: number, fontSizePx: number}} preset - sizes in logical px
     */
    async applyWindowSize(preset) {
        const { getCurrentWindow, currentMonitor } = window.__TAURI__.window;
        const { LogicalSize } = window.__TAURI__.dpi;
        try {
            const appWindow = getCurrentWindow();
            // setSize has no effect on a maximized window
            if (await appWindow.isMaximized()) await appWindow.unmaximize();

            let width = preset.width;
            let height = preset.height;
            const monitor = await currentMonitor();
            if (monitor) {
                const scale = monitor.scaleFactor;
                const inner = await appWindow.innerSize();
                const outer = await appWindow.outerSize();
                const usableWidth = (monitor.workArea.size.width - (outer.width - inner.width)) / scale;
                const usableHeight = (monitor.workArea.size.height - (outer.height - inner.height)) / scale;
                width = Math.floor(Math.min(width, usableWidth));
                height = Math.floor(Math.min(height, usableHeight));
            }

            await appWindow.setSize(new LogicalSize(width, height));
            await appWindow.center();
            await SettingsManager.updateFontSize(preset.fontSizePx);
        } catch (error) {
            this.showToast(`Could not resize the window: ${error.message ?? error}`, 'error');
        }
    },

    /**
     * The system menus (Issue #493): ⚙ for setup and data, ? for the
     * tutorials and help, where ≡ was. Each button with the menu it opens.
     */
    SYSTEM_MENUS: [
        { button: 'setup-menu-btn', menu: 'setup-menu' },
        { button: 'help-menu-btn', menu: 'help-menu' }
    ],

    /**
     * Wire the system menus, and close an open one on a click outside it
     */
    setupSystemMenus() {
        // Populate tutorials submenu dynamically
        const tutorialsSubmenu = document.getElementById('tutorials-submenu');
        if (tutorialsSubmenu) {
            // Numbered, so the order they're meant to be taken in reads
            // the same in either column (Issue #448)
            TutorialManager.tutorialsInOrder().forEach((tutorial, index) => {
                const item = document.createElement('div');
                item.className = 'menu-item submenu-item';
                item.dataset.action = `tutorial-${tutorial.id}`;
                item.textContent = `${index + 1}. ${tutorial.title}`;
                tutorialsSubmenu.appendChild(item);
            });
        }

        // What the web preview lacks, on the web only (Issue #509); the check
        // for a new version on desktop only, since the web is always the
        // latest (Issue #535)
        document.getElementById(window.__TAURI__ ? 'new-version-item' : 'web-preview-item')?.removeAttribute('hidden');

        this.SYSTEM_MENUS.forEach(({ button, menu }) =>
            this.setupSystemMenu(document.getElementById(button), document.getElementById(menu)));

        // Close when clicking outside
        document.addEventListener('click', (e) => {
            this.SYSTEM_MENUS.forEach(({ button, menu }) => {
                const systemBtn = document.getElementById(button);
                const systemMenu = document.getElementById(menu);
                if (systemMenu?.classList.contains('active') && !systemMenu.contains(e.target) && !systemBtn.contains(e.target)) {
                    this.closeSystemMenu(systemMenu);
                }
            });
        });
    },

    /**
     * Wire one system menu and the button that opens it
     */
    setupSystemMenu(systemBtn, systemMenu) {
        if (!systemBtn || !systemMenu) return;

        systemBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (systemMenu.classList.contains('active')) {
                this.closeSystemMenu(systemMenu);
            } else {
                this.openSystemMenu(systemMenu);
                // Issue #444: opened with Enter or Space (a click with no
                // mouse press), the focus goes to the first item
                if (e.detail === 0) Dropdown.focusItem(this.systemMenuItems(systemMenu)[0]);
            }
        });

        // Keyboard (Issue #444): Down on the button opens the menu too; the
        // menu's keys are the dropdowns', and Escape closes it, back to
        // the button
        systemBtn.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowDown') return;
            e.preventDefault();
            if (!systemMenu.classList.contains('active')) this.openSystemMenu(systemMenu);
            Dropdown.focusItem(this.systemMenuItems(systemMenu)[0]);
        });
        systemMenu.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                this.closeSystemMenu(systemMenu);
                return;
            }
            Dropdown.menuKeydown(e, this.systemMenuItems(systemMenu));
        });

        // Handle menu item clicks
        systemMenu.querySelectorAll('.menu-item').forEach(item => {
            item.addEventListener('click', (e) => {
                const action = item.dataset.action;
                // A parent unfolds its submenu; the menu stays open
                if (item.dataset.submenu) {
                    e.stopPropagation();
                    this.toggleSubmenu(item);
                    return;
                }
                // Handle tutorial launches
                if (action.startsWith('tutorial-')) {
                    TutorialEngine.start(action.replace('tutorial-', ''));
                } else {
                    this.handleSystemAction(action);
                }
                this.closeSystemMenu(systemMenu);
            });
        });
    },

    /**
     * Unfold or fold a menu parent's submenu (Maintenance, Tutorials)
     */
    toggleSubmenu(parent) {
        const submenu = document.getElementById(parent.dataset.submenu);
        if (!submenu) return;
        parent.classList.toggle('expanded');
        submenu.classList.toggle('expanded');
    },

    /**
     * Open the User Guide PDF on astryx.tools: in a new browser tab on the
     * web, in the system browser on desktop (the webview can't show PDFs)
     */
    openUserGuide() {
        return this.openExternal(APP_CONFIG.USER_GUIDE_URL, 'the User Guide');
    },

    /** A web page in the browser: a new tab on the web, the system's browser on desktop */
    async openExternal(url, what) {
        if (!window.__TAURI__) {
            window.open(url, '_blank');
            return;
        }
        try {
            await window.__TAURI__.opener.openUrl(url);
        } catch (error) {
            this.showToast(`Could not open ${what}: ${error.message ?? error}`, 'error');
        }
    },

    /** The button that opens a system menu */
    systemMenuButton(systemMenu) {
        const entry = this.SYSTEM_MENUS.find(({ menu }) => menu === systemMenu.id);
        return entry ? document.getElementById(entry.button) : null;
    },

    /**
     * Open a system menu below its button, closing the other
     */
    openSystemMenu(systemMenu) {
        const systemBtn = this.systemMenuButton(systemMenu);
        if (!systemBtn) return;
        this.closeSystemMenu();
        systemBtn.classList.add('active');
        systemBtn.setAttribute('aria-expanded', 'true');
        systemMenu.classList.add('active');

        // Position menu below button
        const rect = systemBtn.getBoundingClientRect();
        systemMenu.style.top = `${rect.bottom + APP_CONFIG.SYSTEM_MENU_OFFSET_PX}px`;
        systemMenu.style.left = `${rect.left}px`;
    },

    /** A system menu's items on show: not hidden, and in an open submenu */
    systemMenuItems(systemMenu) {
        return [...systemMenu.querySelectorAll('.menu-item')].filter(item => !item.hidden
            && (!item.classList.contains('submenu-item') || item.parentElement.classList.contains('expanded')));
    },

    /**
     * Close a system menu, or both when none is given. The focus, if it was
     * in the menu, goes back to its button (Issue #444)
     */
    closeSystemMenu(systemMenu = null) {
        const menus = systemMenu ? [systemMenu]
            : this.SYSTEM_MENUS.map(({ menu }) => document.getElementById(menu)).filter(Boolean);
        menus.forEach(menu => {
            const systemBtn = this.systemMenuButton(menu);
            if (!systemBtn) return;
            if (menu.contains(document.activeElement)) systemBtn.focus();
            systemBtn.classList.remove('active');
            systemBtn.setAttribute('aria-expanded', 'false');
            menu.classList.remove('active');
            // Collapse all submenus
            menu.querySelectorAll('.menu-submenu.expanded').forEach(el => el.classList.remove('expanded'));
            menu.querySelectorAll('.menu-parent.expanded').forEach(el => el.classList.remove('expanded'));
        });
    },

    /**
     * Show/hide Resume Tutorial menu item based on in-progress tutorial.
     * The clicks are handled once, in handleSystemAction (Issue #327).
     * @param {Object|null} inProgressTutorial - tutorial object or null
     */
    updateTutorialMenuItems(inProgressTutorial) {
        this._inProgressTutorial = inProgressTutorial;
        const resumeItem = document.getElementById('resume-tutorial-item');
        if (resumeItem) resumeItem.hidden = !inProgressTutorial;
        // "Resume tutorial" over the tutorial's name, so it says what it resumes (Issue #493)
        const resumeLabel = document.getElementById('resume-tutorial-label');
        if (resumeLabel && inProgressTutorial) resumeLabel.textContent = inProgressTutorial.title;
    },

    /**
     * Handle system menu actions
     */
    handleSystemAction(action) {
        switch (action) {
        case 'settings':
            this.openSettingsModal();
            break;
        case 'calculate-best-months':
            this.openBestMonthsModal();
            break;
        case 'manage-locations':
            this.openManageLocationsModal();
            break;
        case 'manage-equipment':
            this.openManageEquipmentModal();
            break;
        case 'new-backup':
            this.openNewBackupModal();
            break;
        case 'new-restore':
            if (typeof window.__TAURI__ !== 'undefined') {
                BackupManager.handleRestoreFileSelected();
            } else {
                this.openNewRestoreModal();
            }
            break;
        case 'check-target-updates':
            this.checkForTargetUpdates();
            break;
        case 'reload-target-database':
            this.reloadTargetDatabase();
            break;
        case 'start-tutorial':
            TutorialEngine.start('getting-started');
            break;
        case 'resume-tutorial':
            // Read when clicked, so it's always the current in-progress one (Issue #327)
            if (this._inProgressTutorial) TutorialEngine.start(this._inProgressTutorial.id);
            break;
        case 'guide':
            window.location.hash = '#guide';
            break;
        case 'help-here':
            HelpPopup.openForHere();
            break;
        case 'guide-pdf':
            this.openUserGuide();
            break;
        case 'web-preview':
            HelpPopup.open(GuideManager.WEB_PREVIEW, false);
            break;
        case 'new-version':
            this.openNewVersionModal();
            break;
        case 'about':
            this.openAboutModal();
            break;
        }
    },

    /**
     * Setup modal close handlers
     */
    setupModalCloseHandlers() {
        const modal = document.getElementById('modal');
        if (modal) {
            // Close button
            const closeBtn = document.getElementById('modal-close');
            if (closeBtn) {
                closeBtn.addEventListener('click', () => this.closeModal());
            }
        }

        // Escape key closes modal; Tab stays inside it (Issue #444)
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.currentModal) {
                this.closeModal();
            } else if (e.key === 'Tab' && this.currentModal) {
                this.keepTabInModal(e);
            }
        });
    },

    /**
     * Open a modal with content from template. headerButton, when given, is
     * the caller's { label, action, disabled } button beside Close
     * (#modal-save-btn), which calls onAction(action) (Issue #444).
     * The dialog takes the focus; closeModal gives it back to what had it
     * (for a system menu item, its ⚙ or ? button), kept from the first of dialogs opened
     * one over another (Issue #444)
     */
    openModal(templateId, title, onAction, headerButton) {
        const modal = document.getElementById('modal');
        const modalTitle = document.getElementById('modal-title');
        const modalBody = document.getElementById('modal-body');
        const headerButtons = document.getElementById('modal-header-buttons');
        if (!modal || !modalTitle || !modalBody) return;

        // Clear any existing custom header buttons
        document.getElementById('modal-pin-btn')?.remove();
        document.getElementById('modal-todo-btn')?.remove();
        document.getElementById('modal-save-btn')?.remove();

        // Set title
        modalTitle.textContent = title;

        if (headerButton && headerButtons) {
            const saveBtn = document.createElement('button');
            saveBtn.id = 'modal-save-btn';
            saveBtn.className = 'btn-primary btn-sm';
            saveBtn.textContent = headerButton.label;
            saveBtn.disabled = headerButton.disabled ?? false;
            saveBtn.addEventListener('click', () => onAction(headerButton.action, modalBody));
            headerButtons.appendChild(saveBtn);
        }

        // Load template content
        const template = document.getElementById(templateId);
        if (template) {
            const content = template.content.cloneNode(true);
            modalBody.innerHTML = '';
            modalBody.appendChild(content);

            // Setup action handlers for buttons in template
            if (onAction) {
                modalBody.querySelectorAll('[data-action]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const action = btn.dataset.action;
                        onAction(action, modalBody);
                    });
                });
            }
        }

        // Show modal
        if (!this.currentModal) {
            const opener = document.activeElement;
            const systemMenu = opener?.closest('.system-menu');
            this._modalOpener = systemMenu ? this.systemMenuButton(systemMenu) : opener;
        }
        modal.classList.add('active');
        this.currentModal = templateId;
        modal.querySelector('.modal-content').focus();
    },

    /**
     * Tab and Shift+Tab go round the open dialog's controls instead of on
     * to the page behind it. A tutorial's callout over the dialog is in
     * the round, so its Next button can still be reached (Issue #444)
     */
    keepTabInModal(e) {
        const visible = el => !el.disabled && el.getClientRects().length > 0;
        const selector = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
        const rounds = [document.querySelector('#modal .modal-content'),
            ...document.querySelectorAll('.tutorial-callout, .tutorial-modal')].filter(Boolean);
        const focusable = rounds.flatMap(el => [...el.querySelectorAll(selector)]).filter(visible);
        if (focusable.length === 0) {
            e.preventDefault();
            return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        // On the dialog itself (as it opens) or somewhere behind it, Tab
        // goes to the first control and Shift+Tab to the last
        const active = document.activeElement;
        const inside = active !== rounds[0] && rounds.some(el => el.contains(active));
        if (e.shiftKey && (!inside || active === first)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (!inside || active === last)) {
            e.preventDefault();
            first.focus();
        }
    },

    /**
     * Back to the top of the dialog after a save or delete, once its list
     * has redrawn (Issue #453)
     */
    _scrollModalToTop() {
        setTimeout(() => {
            const mb = document.getElementById('modal-body');
            if (mb) mb.scrollTop = 0;
        }, APP_CONFIG.MODAL_SCROLL_TOP_DELAY_MS);
    },

    /**
     * Close current modal
     */
    closeModal() {
        const modal = document.getElementById('modal');
        if (modal) {
            modal.classList.remove('active');
            this.currentModal = null;
            this._modalOpener?.focus();
            this._modalOpener = null;
        }
    },


    /**
     * Open settings modal
     */
    openSettingsModal() {
        this.openModal('settings-template', 'Settings', async (action, modalBody) => {
            if (action === 'save') {
                // Stays open on a rejected value (Issue #329)
                if (await this.saveSettingsFromModal(modalBody)) this.closeModal();
            } else if (action === 'cancel') {
                this.closeModal();
            }
        }, { label: 'Save Settings', action: 'save' });

        // Populate current settings
        this.populateSettingsModal();
    },

    /**
     * Open about modal
     */
    async openAboutModal() {
        this.openModal('about-template', 'About', (action, modalBody) => {
            if (action === 'close') {
                this.closeModal();
            } else if (action === 'internet-use') {
                HelpPopup.open(GuideManager.INTERNET_USE, true);
            }
        });

        // The same versions as the sidebar line, the targets loaded, and on
        // desktop where the database is (Issues #361, #363)
        const v = await App.versionInfo();
        const set = (id, text) => {
            const el = document.getElementById(id);
            if (el) el.textContent = text;
        };
        set('about-app-version', v.app);
        set('about-schema-version', v.schema);
        set('about-target-version', v.targetCount > 0
            ? `${v.target} (${v.targetCount.toLocaleString()} targets)`
            : v.target);
        if (v.folder) {
            set('about-database-folder', v.folder);
            document.getElementById('about-database-folder-row')?.removeAttribute('hidden');
        }
    },

    /**
     * Ask GitHub once whether a newer Astryx is out (Issue #535). Installs
     * nothing: the button opens the downloads page in the browser.
     */
    async openNewVersionModal() {
        let found = null;
        this.openModal('new-version-template', 'Check for a New Version', async action => {
            if (action !== 'download') return;
            try {
                await window.__TAURI__.opener.openUrl(found.downloads);
                this.closeModal();
            } catch (e) {
                console.warn('Opening the downloads page failed:', e);
                error.textContent = `No browser opened. The downloads page is ${found.downloads}`;
            }
        });
        // This dialog's own, in case it's closed before the answer comes
        const [status, note, error, button] = ['status', 'note', 'error', 'download-btn']
            .map(id => document.getElementById(`new-version-${id}`));
        try {
            found = await window.__TAURI__.core.invoke('check_new_version');
        } catch (e) {
            status.textContent = '';
            error.textContent = String(e.message ?? e);
            return;
        }
        status.textContent = found.newer
            ? `Version ${found.newer} is available. You have ${found.current}.`
            : `You have the latest version, ${found.current}.`;
        note.hidden = button.hidden = !found.newer;
    },

    /**
     * Open manage locations modal
     */
    openManageLocationsModal() {
        // Issue #470: the form's own Delete, Clear and Save buttons; the
        // dialog stays open to add or edit another location
        this.openModal('manage-locations-template', 'Manage Locations', action => {
            if (action === 'save') {
                this.saveLocationFromForm();
            } else if (action === 'clear') {
                this.resetLocationForm();
                document.getElementById('manage-location-name').focus();
            } else if (action === 'delete') {
                this.deleteLocation(document.getElementById('manage-location-name').value);
            }
        });

        // Suggest every zone the runtime knows
        const zoneList = document.getElementById('manage-time-zone-list');
        if (zoneList) {
            zoneList.innerHTML = Intl.supportedValuesOf('timeZone')
                .map(zone => `<option value="${HtmlUtils.escapeHtml(zone)}"></option>`).join('');
        }

        const dropdown = document.getElementById('manage-bortle-dropdown');
        if (dropdown) Dropdown.wire(dropdown, { label: document.getElementById('manage-bortle-label'), markSelected: true });

        // The Location dropdown: "+ New location" or a saved one to edit
        Dropdown.wire(document.getElementById('manage-location-pick-dropdown'), {
            label: document.getElementById('manage-location-pick-label'),
            markSelected: true,
            onSelect: item => item.dataset.value ? this.editLocation(item.dataset.value) : this.resetLocationForm()
        });

        this.populateManageLocationsModal();
        this.resetLocationForm();
        // Opens on the sidebar's location, if one is chosen
        const current = SettingsManager.getSelectedLocation();
        if (current && DataManager.getLocation(current)) this.editLocation(current);
    },

    /**
     * Fill the Location dropdown: "+ New location", then the saved
     * locations in name order
     */
    populateManageLocationsModal() {
        const menu = document.getElementById('manage-location-pick-menu');
        if (!menu) return;
        const names = Object.keys(DataManager.getLocations()).sort((a, b) => a.localeCompare(b));

        menu.innerHTML = '';
        ['', ...names].forEach(name => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = name;
            item.textContent = name || '+ New location';
            menu.appendChild(item);
        });
    },

    /**
     * Put the Manage Locations form back to a new, empty location, with the
     * default Bortle and horizon
     */
    resetLocationForm() {
        const nameInput = document.getElementById('manage-location-name');
        nameInput.value = '';
        nameInput.readOnly = false;
        ['manage-time-zone', 'manage-latitude', 'manage-longitude', 'manage-elevation', 'manage-horizon'].forEach(id => {
            document.getElementById(id).value = '';
        });
        this._setLocationBortle(APP_CONFIG.DEFAULT_BORTLE);
        this._setLocationFormMode(null);
    },

    /**
     * Show which location the form is working on, null for a new one: the
     * Location dropdown's pick, the heading, and whether Delete can be used
     */
    _setLocationFormMode(locationName) {
        const value = locationName ?? '';
        const menu = document.getElementById('manage-location-pick-menu');
        menu.querySelectorAll('.astryx-dropdown-item').forEach(item => {
            item.classList.toggle('selected', item.dataset.value === value);
        });
        document.getElementById('manage-location-pick-label').textContent =
            menu.querySelector('.astryx-dropdown-item.selected')?.textContent ?? '';
        document.getElementById('location-form-title').textContent =
            locationName === null ? 'New Location' : `Editing "${locationName}"`;
        document.getElementById('manage-location-delete-btn').disabled = locationName === null;
    },

    /**
     * Show a Bortle class in the Manage Locations form's dropdown
     */
    _setLocationBortle(bortle) {
        const bortleMenu = document.getElementById('manage-bortle-menu');
        bortleMenu.querySelectorAll('.astryx-dropdown-item').forEach(item => {
            item.classList.toggle('selected', item.dataset.value === String(bortle));
        });
        const selected = bortleMenu.querySelector('.astryx-dropdown-item.selected');
        if (selected) document.getElementById('manage-bortle-label').textContent = selected.textContent;
    },

    /**
     * Fill the form with a saved location, to edit or delete it
     */
    editLocation(locationName) {
        const location = DataManager.getLocation(locationName);
        if (!location) return;

        // Populate form
        // The name keys the location's data (sessions, best months), so it can't change here
        const nameInput = document.getElementById('manage-location-name');
        nameInput.value = locationName;
        nameInput.readOnly = true;
        document.getElementById('manage-latitude').value = location.latitude;
        document.getElementById('manage-longitude').value = location.longitude;
        document.getElementById('manage-elevation').value = location.elevation;
        document.getElementById('manage-time-zone').value = location.timeZone ?? '';
        this._setLocationBortle(location.bortle);
        this._setLocationFormMode(locationName);

        // Populate horizon data
        const horizonTextarea = document.getElementById('manage-horizon');
        if (location.horizon && location.horizon.length > 0) {
            const horizonText = location.horizon.map(point => `${point.azimuth} ${point.elevation}`).join('\n');
            horizonTextarea.value = horizonText;
        } else {
            // Show the default horizon
            horizonTextarea.value = APP_CONFIG.NOTIONAL_HORIZON.map(point => `${point.azimuth} ${point.elevation}`).join('\n');
        }
    },

    /**
     * Delete a location
     */
    async deleteLocation(locationName) {
        if (await ImagingLogManager.isEquipmentInUse('location', locationName)) {
            this.showToast(`Location "${locationName}" is used by one or more imaging sessions and can't be deleted.`, 'error');
            return;
        }
        if (!await this.confirm(`Are you sure you want to delete location "${locationName}"?`)) {
            return;
        }

        await DataManager.deleteLocation(locationName);
        this.showToast(`Location "${locationName}" deleted`, 'success');
        this.markDataChanged();
        this.populateManageLocationsModal();
        this.resetLocationForm();
        document.dispatchEvent(new CustomEvent('locations-updated'));
        this._scrollModalToTop();
    },

    /**
     * Save location from form
     */
    async saveLocationFromForm() {
        const nameInput = document.getElementById('manage-location-name');
        const latInput = document.getElementById('manage-latitude');
        const lonInput = document.getElementById('manage-longitude');
        const elevInput = document.getElementById('manage-elevation');
        const timeZoneInput = document.getElementById('manage-time-zone');
        const bortleInput = document.getElementById('manage-bortle-menu');
        const horizonInput = document.getElementById('manage-horizon');

        const name = nameInput.value.trim();
        // Number, not parseFloat, which reads 38 off '38:59:28' (Issue #372)
        const decimal = text => text.trim() === '' ? NaN : Number(text);
        const latitude = decimal(latInput.value);
        const longitude = decimal(lonInput.value);
        const elevation = parseInt(elevInput.value);
        const timeZone = timeZoneInput.value.trim();
        const bortle = parseInt(bortleInput?.querySelector('.astryx-dropdown-item.selected')?.dataset.value ?? APP_CONFIG.DEFAULT_BORTLE);

        // Validation
        if (!name) {
            this.showToast('Please enter a location name', 'error');
            return;
        }
        // Editing keeps the name (read-only); adding can't reuse one (Issue #326)
        const existing = DataManager.existingName(DataManager.getLocations(), name);
        if (!nameInput.readOnly && existing !== undefined) {
            this.showToast(`Location "${existing}" already exists`, 'error');
            return;
        }
        if (isNaN(latitude) || latitude < -90 || latitude > 90) {
            this.showToast('Latitude must be decimal degrees between -90 and 90', 'error');
            return;
        }
        if (isNaN(longitude) || longitude < -180 || longitude > 180) {
            this.showToast('Longitude must be decimal degrees between -180 and 180', 'error');
            return;
        }
        const minElevation = APP_CONFIG.LOCATION_ELEVATION_MIN_M;
        const maxElevation = APP_CONFIG.LOCATION_ELEVATION_MAX_M;
        if (isNaN(elevation) || elevation < minElevation || elevation > maxElevation) {
            this.showToast(`Elevation must be between ${minElevation} and ${maxElevation} m`, 'error');
            return;
        }
        if (timeZone === '' || !TimeUtils.isValidTimeZone(timeZone)) {
            this.showToast('Please enter a time zone, such as America/New_York', 'error');
            return;
        }
        if (isNaN(bortle) || bortle < 1 || bortle > 9) {
            this.showToast('Bortle scale must be between 1 and 9', 'error');
            return;
        }

        // Parse and validate horizon data
        const horizonText = horizonInput.value.trim();
        let horizon;

        if (horizonText === '') {
            // Empty textarea - revert to the default horizon
            horizon = APP_CONFIG.NOTIONAL_HORIZON.map(point => ({ ...point }));
        } else {
            // Parse horizon data
            const lines = horizonText.split('\n').filter(line => line.trim() !== '');

            if (lines.length < 4) {
                this.showToast('Horizon profile must have at least 4 points', 'error');
                return;
            }

            horizon = [];
            for (let i = 0; i < lines.length; i++) {
                const parts = lines[i].trim().split(/\s+/);

                if (parts.length !== 2) {
                    this.showToast(`Invalid horizon format at line ${i + 1}. Expected: azimuth elevation`, 'error');
                    return;
                }

                const azimuth = parseFloat(parts[0]);
                const elevation = parseFloat(parts[1]);

                if (isNaN(azimuth) || azimuth < 0 || azimuth > 360) {
                    this.showToast(`Invalid azimuth at line ${i + 1}. Must be 0-360 degrees`, 'error');
                    return;
                }

                if (isNaN(elevation) || elevation < -90 || elevation > 90) {
                    this.showToast(`Invalid elevation at line ${i + 1}. Must be -90 to 90 degrees`, 'error');
                    return;
                }

                horizon.push({ azimuth, elevation });
            }
        }

        // Save location
        const before = DataManager.getLocation(name);
        const location = { latitude, longitude, elevation, timeZone, bortle, horizon };
        await DataManager.saveLocation(name, location);

        this.showToast(`Location "${name}" saved successfully`, 'success');
        this.markDataChanged();
        // The dialog stays open, ready for the next location (Issue #470)
        this.populateManageLocationsModal();
        this.resetLocationForm();
        this._scrollModalToTop();
        // Notify other components to refresh their location lists
        document.dispatchEvent(new CustomEvent('locations-updated'));

        // Best Months worked out for the old place are redone (Issue #372)
        if (before && BestMonths.siteChanged(before, location) && SettingsManager.getBestMonthsLocations().includes(name)) {
            await SettingsManager.markBestMonthsStale(name);
            await this.autoCalculateBestMonths(name);
        }
    },


    /**
     * Open Manage Equipment modal
     */
    openManageEquipmentModal(tab = 'telescopes') {
        this.openModal('manage-equipment-template', 'Manage Equipment');
        setTimeout(() => this._initEquipmentModal(tab), 0);
    },

    _initEquipmentModal(activeTab) {
        // Wire up tab switching
        document.querySelectorAll('.imaging-log-tab-btn[data-tab]').forEach(btn => {
            if (!btn.closest('.imaging-log-tabs')) return;
            // Only target equipment tabs, not imaging log tabs
            const panel = document.getElementById(`equipment-panel-${btn.dataset.tab}`);
            if (!panel) return;
            btn.addEventListener('click', () => this._switchEquipmentTab(btn.dataset.tab));
        });

        // Wire up save buttons
        const saveTelescopeBtn = document.getElementById('equipment-save-telescope-btn');
        const saveSensorBtn = document.getElementById('equipment-save-sensor-btn');
        const saveFilterBtn = document.getElementById('equipment-save-filter-btn');

        if (saveTelescopeBtn) saveTelescopeBtn.addEventListener('click', () => this.handleSaveTelescope());
        if (saveSensorBtn) saveSensorBtn.addEventListener('click', () => this.handleSaveSensor());
        if (saveFilterBtn) saveFilterBtn.addEventListener('click', () => this.handleSaveFilter());

        EquipmentForm.initFilterForm();
        EquipmentForm.initGuideGearForm();
        document.getElementById('equipment-export-btn')?.addEventListener('click', () => this.exportEquipment());

        // Switch to requested tab and refresh all lists
        this._switchEquipmentTab(activeTab);
        this.refreshTelescopeList();
        this.refreshSensorList();
        this.refreshFilterList();
    },

    _switchEquipmentTab(tab) {
        // Update tab buttons
        document.querySelectorAll('.imaging-log-tab-btn').forEach(btn => {
            if (document.getElementById(`equipment-panel-${btn.dataset.tab}`) !== null) {
                btn.classList.toggle('active', btn.dataset.tab === tab);
            }
        });

        // Show/hide panels
        ['telescopes', 'sensors', 'filters'].forEach(t => {
            const panel = document.getElementById(`equipment-panel-${t}`);
            if (panel) panel.hidden = t !== tab;
        });
    },

    /**
     * Open best months tools modal
     */
    openBestMonthsModal() {
        this.openModal('best-months-template', 'Calculate Best Observing Months', (action, modalBody) => {
            if (action === 'calculate') {
                this.startVisibilityCalculation(modalBody);
            } else if (action === 'cancel-calc') {
                BestMonths.cancelCalculation();
            }
        });

        this.populateBestMonthsModal();
    },

    /**
     * Populate best months tools modal
     */
    populateBestMonthsModal() {
        const menu = document.getElementById('best-months-location-menu');
        const label = document.getElementById('best-months-location-label');
        const dropdown = document.getElementById('best-months-location-dropdown');
        if (!menu) return;

        const locations = DataManager.getLocations();
        const currentLocation = SettingsManager.getSelectedLocation();

        menu.innerHTML = '';

        const placeholder = document.createElement('div');
        placeholder.className = 'astryx-dropdown-item';
        placeholder.dataset.value = '';
        placeholder.textContent = 'Select...';
        menu.appendChild(placeholder);

        const allItem = document.createElement('div');
        allItem.className = 'astryx-dropdown-item';
        allItem.dataset.value = '__ALL__';
        allItem.textContent = 'All Locations';
        menu.appendChild(allItem);

        Object.keys(locations).forEach(name => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = name;
            item.textContent = name;
            if (name === currentLocation) item.classList.add('selected');
            menu.appendChild(item);
        });

        if (currentLocation && locations[currentLocation]) {
            if (label) label.textContent = currentLocation;
        }

        if (dropdown) Dropdown.wire(dropdown, { label, markSelected: true });
    },

    /**
     * Start best month calculation
     */
    async startVisibilityCalculation(modalBody) {
        const locationName = modalBody.querySelector('#best-months-location-menu')?.querySelector('.astryx-dropdown-item.selected')?.dataset.value ?? '';
        const calculateAllLocations = (locationName === '__ALL__');

        if (!locationName || locationName === '') {
            this.showToast('Please select a location', 'error');
            return;
        }

        // Get parameters from system settings (used only for visibility window calculation)
        const minAltitude = SettingsManager.getGlobalMinAltitude();
        const minDarkHours = APP_CONFIG.MIN_CONTINUOUS_DARK_HOURS;

        this.showBestMonthsProgress(modalBody, 0, {});
        this.setBestMonthsRunning(modalBody, true);

        try {
            if (calculateAllLocations) {
                // Calculate for all locations
                await this.calculateForAllLocations(modalBody, minAltitude, minDarkHours);
            } else {
                // Calculate for single location
                await this.calculateForSingleLocation(modalBody, locationName, minAltitude, minDarkHours);
            }
        } catch (error) {
            console.error('Calculation error:', error);
            this.showToast('Calculation failed: ' + error.message, 'error');
            this.setBestMonthsRunning(modalBody, false);
        }
    },

    /**
     * Running: Cancel and the progress bar, the results hidden; else
     * Calculate. A finished run shows its results with showBestMonthsResults.
     * Both do nothing once the dialog has closed and another took its place.
     */
    setBestMonthsRunning(modalBody, running) {
        if (!modalBody.querySelector('#best-months-results')) return;
        modalBody.querySelector('[data-action="calculate"]').hidden = running;
        modalBody.querySelector('[data-action="cancel-calc"]').hidden = !running;
        modalBody.querySelector('#best-months-progress').hidden = !running;
        if (running) modalBody.querySelector('#best-months-results').hidden = true;
    },

    /** Show a finished or cancelled run's summary */
    showBestMonthsResults(modalBody, html) {
        const resultsDiv = modalBody.querySelector('#best-months-results');
        if (!resultsDiv) return;
        resultsDiv.innerHTML = html;
        resultsDiv.hidden = false;
    },

    /**
     * Set the Best Months progress bar and its three lines of text; a line
     * left out is hidden. Names are set as text (Issue #318)
     * @param {number} fraction - of the bar filled, 0 to 1
     */
    showBestMonthsProgress(modalBody, fraction, { title = '', detail = '', eta = '' }) {
        const bar = modalBody.querySelector('#best-months-progress-bar');
        const text = modalBody.querySelector('#best-months-progress-text');
        if (bar) bar.style.width = Math.round(fraction * 100) + '%';
        if (!text) return;
        text.querySelector('.best-months-progress-title').textContent = title;
        text.querySelector('.best-months-progress-detail').textContent = detail;
        text.querySelector('.best-months-progress-eta').textContent = eta;
    },

    /**
     * Resolve once the page has painted; at once in a hidden tab, where no
     * frame comes (Issue #318)
     */
    afterPaint() {
        if (document.hidden) return Promise.resolve();
        return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    },

    /** "Est. remaining: 45s" or "Est. remaining: 2m 5s" */
    formatRemaining(seconds) {
        const time = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
        return `Est. remaining: ${time}`;
    },

    /**
     * Calculate best months for single location
     */
    async calculateForSingleLocation(modalBody, locationName, minAltitude, minDarkHours) {
        const startTime = Date.now();
        const progressCallback = (processed, total, targetName) => {
            const saving = processed === total;
            this.showBestMonthsProgress(modalBody, processed / total, {
                detail: `Processing ${processed}/${total}: ${targetName}`,
                eta: saving ? 'Saving results...' : this.formatRemaining(BestMonths.remainingSeconds(Date.now() - startTime, processed, total)),
            });
            // Issue #318: paint the full bar before the save, which blocks painting
            if (saving) return this.afterPaint();
        };

        const result = await BestMonths.calculateBestMonths(
            locationName,
            minAltitude,
            minDarkHours,
            progressCallback
        );

        this.setBestMonthsRunning(modalBody, false);

        if (result.cancelled) {
            this.showToast('Calculation cancelled', 'info');
            this.showBestMonthsResults(modalBody, '<p class="best-months-note">Calculation was cancelled.</p>');
        } else {
            this.showToast('Calculation complete!', 'success');
            this.showBestMonthsResults(modalBody, `
                    <h4>Calculation Summary</h4>
                    <p><strong>Total targets:</strong> ${result.totalTargets}</p>
                    <p><strong>Visible targets:</strong> ${result.visibleCount}</p>
                    <p><strong>Not meeting criteria:</strong> ${result.notVisibleCount}</p>
                    <p class="best-months-explanation">
                        <strong>Best month:</strong> Calculated using type-specific altitude thresholds (30° or 40°) and weighted scoring.<br>
                        <strong>Visibility window:</strong> Uses system settings (Min Altitude: ${minAltitude}°, Continuous Dark Hours: ${minDarkHours}h).
                    </p>
               `);
        }
    },

    /**
     * Calculate best months for all locations
     */
    async calculateForAllLocations(modalBody, minAltitude, minDarkHours) {
        const startTime = Date.now();
        const progressCallback = (progress) => {
            const title = `Location ${progress.locationIndex} of ${progress.totalLocations}: ${progress.currentLocation}`;
            if (progress.phase === 'location') {
                this.showBestMonthsProgress(modalBody, 0, { title, eta: 'Initializing...' });
            } else if (progress.phase === 'target') {
                // Issue #318: estimated from the count across every location
                const elapsedMs = Date.now() - startTime;
                const saving = progress.processedTargets === progress.totalTargets;
                this.showBestMonthsProgress(modalBody, progress.processedTargets / progress.totalTargets, {
                    title,
                    detail: `Processing ${progress.processedTargets}/${progress.totalTargets}: ${progress.currentTarget}`,
                    eta: saving ? 'Saving results...' : this.formatRemaining(BestMonths.remainingSeconds(elapsedMs, progress.runProcessed, progress.runTotal)),
                });
                // Issue #318: paint the full bar before the save, which blocks painting
                if (saving) return this.afterPaint();
            }
        };

        const result = await BestMonths.calculateBestMonthsForAllLocations(
            minAltitude,
            minDarkHours,
            progressCallback
        );

        this.setBestMonthsRunning(modalBody, false);

        if (result.cancelled) {
            this.showToast('Calculation cancelled', 'info');
            this.showBestMonthsResults(modalBody, `<p class="best-months-note">Calculation was cancelled after processing ${result.locationsProcessed} location(s).</p>`);
        } else {
            this.showToast('All locations calculated!', 'success');

            // Build summary for all locations
            let summaryHTML = '<h4>Calculation Summary - All Locations</h4>';
            Object.entries(result.locationResults).forEach(([locationName, locResult]) => {
                summaryHTML += `
                    <div class="best-months-location-summary">
                        <strong>${HtmlUtils.escapeHtml(locationName)}</strong><br>
                        <span class="best-months-location-counts">
                            Total: ${locResult.totalTargets} |
                            Visible: ${locResult.visibleCount} |
                            Not visible: ${locResult.notVisibleCount}
                        </span>
                    </div>
                `;
            });
            summaryHTML += `
                <p class="best-months-explanation">
                    <strong>Best month:</strong> Calculated using type-specific altitude thresholds (30° or 40°) and weighted scoring.<br>
                    <strong>Visibility window:</strong> Uses system settings (Min Altitude: ${minAltitude}°, Continuous Dark Hours: ${minDarkHours}h).
                </p>
            `;

            this.showBestMonthsResults(modalBody, summaryHTML);
        }
    },

    /**
     * Show one Settings group and name it in the dropdown and card heading.
     * The tutorial calls this to reach each control (Issue #365)
     */
    showSettingsGroup(groupId) {
        // Settings isn't open, e.g. when TutorialEngine.validate runs the step
        if (!document.getElementById('settings-group-dropdown')) return;
        const groups = document.querySelectorAll('#modal-body .settings-group');
        groups.forEach(section => section.classList.toggle('active', section.dataset.group === groupId));
        const label = document.querySelector(`#modal-body .settings-group[data-group="${groupId}"]`)?.dataset.label ?? '';
        document.getElementById('settings-group-label').textContent = label;
        document.getElementById('settings-group-heading').textContent = label;
        document.querySelectorAll('#settings-group-menu .astryx-dropdown-item').forEach(item =>
            item.classList.toggle('selected', item.dataset.value === groupId));
    },

    /**
     * Build the Settings group dropdown from the template's sections and
     * open on the first (Issue #365)
     */
    _setupSettingsGroups() {
        const dropdown = document.getElementById('settings-group-dropdown');
        const menu = document.getElementById('settings-group-menu');
        const sections = [...document.querySelectorAll('#modal-body .settings-group')];
        sections.forEach(section => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = section.dataset.group;
            item.textContent = section.dataset.label;
            menu.appendChild(item);
        });
        Dropdown.wire(dropdown, { onSelect: item => this.showSettingsGroup(item.dataset.value) });
        this.showSettingsGroup(sections[0].dataset.group);
    },

    /**
     * Populate settings modal with current values
     */
    populateSettingsModal() {
        this._setupSettingsGroups();

        // Date format (issue #274)
        const dateFormatMenu = document.getElementById('date-format-menu');
        const dateFormatLabel = document.getElementById('date-format-label');
        const dateFormatDropdown = document.getElementById('date-format-dropdown');
        if (dateFormatMenu) {
            const dateFormat = SettingsManager.getDateFormat();
            dateFormatMenu.querySelectorAll('.astryx-dropdown-item').forEach(item => {
                item.classList.toggle('selected', item.dataset.value === dateFormat);
            });
            dateFormatLabel.textContent = dateFormatMenu.querySelector('.astryx-dropdown-item.selected').textContent;
            Dropdown.wire(dateFormatDropdown, { label: dateFormatLabel, markSelected: true });
        }

        // Global minimum altitude
        const minAltMenu = document.getElementById('global-min-altitude-menu');
        const minAltLabel = document.getElementById('global-min-altitude-label');
        const minAltDropdown = document.getElementById('global-min-altitude-dropdown');
        if (minAltMenu) {
            const minAlt = String(SettingsManager.getGlobalMinAltitude());
            minAltMenu.querySelectorAll('.astryx-dropdown-item').forEach(item => {
                item.classList.toggle('selected', item.dataset.value === minAlt);
            });
            const selected = minAltMenu.querySelector('.astryx-dropdown-item.selected');
            if (minAltLabel && selected) minAltLabel.textContent = selected.textContent;

            Dropdown.wire(minAltDropdown, { label: minAltLabel, markSelected: true });
        }

        // Filter defaults
        const filterMinSizeInput = document.getElementById('filter-min-size');
        if (filterMinSizeInput) filterMinSizeInput.value = SettingsManager.getFilterMinSize();

        const filterMaxMagInput = document.getElementById('filter-max-mag');
        if (filterMaxMagInput) filterMaxMagInput.value = SettingsManager.getFilterMaxMag();

        // Auto-backup toggle
        const autoBackupCheckbox = document.getElementById('auto-backup-enabled');
        if (autoBackupCheckbox) autoBackupCheckbox.checked = SettingsManager.getAutoBackupEnabled();

        // Backup folder — Tauri only; web has no filesystem access and
        // always saves to the browser's downloads folder.
        const isTauriBuild = typeof window.__TAURI__ !== 'undefined';
        const backupFolderInput = document.getElementById('backup-folder-input');
        const backupFolderBrowseBtn = document.getElementById('backup-folder-browse');
        const backupFolderDownloadsBtn = document.getElementById('backup-folder-downloads');
        if (isTauriBuild) {
            // Empty: automatic backups go to Downloads, a manual backup asks (Issue #288)
            backupFolderInput.value = SettingsManager.getBackupFolder();
            backupFolderInput.placeholder = 'Downloads (default)';
            // Use Downloads only while a folder is set, as in Kansha (Issue #365)
            const showDownloadsBtn = () => { backupFolderDownloadsBtn.hidden = backupFolderInput.value === ''; };
            backupFolderBrowseBtn.hidden = false;
            showDownloadsBtn();
            backupFolderBrowseBtn.addEventListener('click', async () => {
                try {
                    const selected = await window.__TAURI__.dialog.open({ directory: true });
                    if (selected) backupFolderInput.value = selected;
                    showDownloadsBtn();
                } catch (error) {
                    console.error('Backup folder browse failed:', error);
                }
            });
            backupFolderDownloadsBtn.addEventListener('click', () => {
                backupFolderInput.value = '';
                showDownloadsBtn();
            });
            document.getElementById('backup-keep-last').value = SettingsManager.getBackupKeepLast();
            document.getElementById('backup-keep-months').value = SettingsManager.getBackupKeepMonths();
        } else {
            backupFolderInput.value = 'Your browser\'s downloads folder';
            // Only desktop deletes old automatic backups (Issue #365)
            document.querySelectorAll('#modal-body .desktop-only').forEach(el => { el.hidden = true; });
        }
        document.getElementById('backup-note').textContent = this._backupNote(isTauriBuild);

        // Backup delay
        const backupDelayMenu = document.getElementById('backup-delay-menu');
        const backupDelayLabel = document.getElementById('backup-delay-label');
        const backupDelayDropdown = document.getElementById('backup-delay-dropdown');
        if (backupDelayMenu) {
            const delay = String(SettingsManager.getBackupDelayMinutes());
            backupDelayMenu.querySelectorAll('.astryx-dropdown-item').forEach(item => {
                item.classList.toggle('selected', item.dataset.value === delay);
            });
            const selected = backupDelayMenu.querySelector('.astryx-dropdown-item.selected');
            if (backupDelayLabel && selected) backupDelayLabel.textContent = selected.textContent;

            Dropdown.wire(backupDelayDropdown, { label: backupDelayLabel, markSelected: true });
        }

        // Backup reminder interval
        const backupReminderMenu = document.getElementById('backup-reminder-menu');
        const backupReminderLabel = document.getElementById('backup-reminder-label');
        const backupReminderDropdown = document.getElementById('backup-reminder-dropdown');
        if (backupReminderMenu) {
            const days = String(SettingsManager.getBackupReminderDays());
            backupReminderMenu.querySelectorAll('.astryx-dropdown-item').forEach(item => {
                item.classList.toggle('selected', item.dataset.value === days);
            });
            const selected = backupReminderMenu.querySelector('.astryx-dropdown-item.selected');
            if (backupReminderLabel && selected) backupReminderLabel.textContent = selected.textContent;

            Dropdown.wire(backupReminderDropdown, { label: backupReminderLabel, markSelected: true });
        }
    },

    /**
     * The Backups group's note: the last backup, and what is kept (Issue #365)
     */
    _backupNote(isTauriBuild) {
        const lastBackup = SettingsManager.getSetting('lastBackupTimestamp');
        const lastMs = lastBackup ? TimeUtils.dtgToMs(lastBackup) : NaN;
        let last = 'none yet';
        if (!isNaN(lastMs)) {
            const when = new Date(lastMs);
            const time = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
            last = `${TimeUtils.formatDisplayDate(TimeUtils.formatDateForInput(when))} ${time}`;
        }
        const kept = isTauriBuild
            ? 'Manual backups are never deleted.'
            : 'Your browser keeps every backup; delete old ones from its downloads folder yourself.';
        return `Last backup: ${last}. ${kept}`;
    },

    /**
     * Check a typed number in a Settings field. Returns the number, null when
     * the field is blank, or undefined after showing an error. A whole
     * number field refuses fractions (Issue #365).
     */
    _settingsNumber(modalBody, id, label, [min, max], whole = false) {
        const field = modalBody.querySelector('#' + id);
        const raw = field?.value.trim() ?? '';
        if (raw === '') return null;
        const value = Number(raw);
        if (isNaN(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
            const kind = whole ? 'a whole number' : 'a number';
            this.showToast(`${label} must be ${kind} between ${min} and ${max}`, 'error');
            // The field may be in a group that isn't shown (Issue #365)
            this.showSettingsGroup(field.closest('.settings-group').dataset.group);
            field.focus();
            return undefined;
        }
        return value;
    },

    /**
     * Save settings from modal. Every typed value is checked before anything
     * is saved, so a rejected one saves nothing and returns false (Issue #329).
     */
    async saveSettingsFromModal(modalBody) {
        const filterMinSize = this._settingsNumber(modalBody, 'filter-min-size', 'Min Target Size', APP_CONFIG.FILTER_MIN_SIZE_RANGE);
        if (filterMinSize === undefined) return false;
        const filterMaxMag = this._settingsNumber(modalBody, 'filter-max-mag', 'Limiting Magnitude', APP_CONFIG.FILTER_MAX_MAG_RANGE);
        if (filterMaxMag === undefined) return false;
        // Blank on the web, where the fields are hidden
        const backupKeepLast = this._settingsNumber(modalBody, 'backup-keep-last', 'Keep the newest automatic backups', APP_CONFIG.BACKUP_KEEP_LAST_RANGE, true);
        if (backupKeepLast === undefined) return false;
        const backupKeepMonths = this._settingsNumber(modalBody, 'backup-keep-months', 'Months of monthly backups', APP_CONFIG.BACKUP_KEEP_MONTHS_RANGE, true);
        if (backupKeepMonths === undefined) return false;

        // Only an actual change counts toward the automatic backup
        const settingsBefore = JSON.stringify(SettingsManager.getSettings());

        const minAlt = modalBody.querySelector('#global-min-altitude-menu')?.querySelector('.astryx-dropdown-item.selected')?.dataset.value;
        const minAltChanged = minAlt && parseInt(minAlt) !== SettingsManager.getGlobalMinAltitude();
        if (minAlt) {
            await SettingsManager.updateGlobalMinAltitude(parseInt(minAlt));
        }

        const autoBackup = modalBody.querySelector('#auto-backup-enabled')?.checked ?? true;
        await SettingsManager.setAutoBackupEnabled(autoBackup);

        // Backup folder is only meaningful on Tauri — on web the field
        // shows a fixed placeholder string, not a real path.
        if (typeof window.__TAURI__ !== 'undefined') {
            const backupFolder = modalBody.querySelector('#backup-folder-input')?.value.trim() ?? '';
            await SettingsManager.setBackupFolder(backupFolder);
        }

        const backupDelay = modalBody.querySelector('#backup-delay-menu')?.querySelector('.astryx-dropdown-item.selected')?.dataset.value;
        if (backupDelay) {
            await SettingsManager.setBackupDelayMinutes(parseInt(backupDelay));
        }

        const backupReminderDays = modalBody.querySelector('#backup-reminder-menu')?.querySelector('.astryx-dropdown-item.selected')?.dataset.value;
        if (backupReminderDays) {
            await SettingsManager.setBackupReminderDays(parseInt(backupReminderDays));
        }

        if (filterMinSize !== null) {
            await SettingsManager.setFilterMinSize(filterMinSize);
        }
        if (filterMaxMag !== null) {
            await SettingsManager.setFilterMaxMag(filterMaxMag);
        }
        if (backupKeepLast !== null) {
            await SettingsManager.setBackupKeepLast(backupKeepLast);
        }
        if (backupKeepMonths !== null) {
            await SettingsManager.setBackupKeepMonths(backupKeepMonths);
        }

        this.showToast('Settings saved successfully', 'success');
        if (JSON.stringify(SettingsManager.getSettings()) !== settingsBefore) {
            this.markDataChanged();
        }

        // Saved after the data-change check: like the theme, the date format
        // is a preference, not data (#249). Redraw the view in the new format.
        const dateFormat = modalBody.querySelector('#date-format-menu .astryx-dropdown-item.selected')?.dataset.value;
        if (dateFormat && dateFormat !== SettingsManager.getDateFormat()) {
            await SettingsManager.updateDateFormat(dateFormat);
            App.route();
        }

        // Every location's Best Months follow the new Min Altitude, without
        // asking, after the dialog closes (Issue #493)
        if (minAltChanged) this.calculateMissingBestMonths();
        return true;
    },

    /**
     * ⚙ → Maintenance → Reload Target Database: every target replaced with a
     * fresh copy of the newest target database, the way an update does it,
     * then a restart, which recalculates Best Months for every location
     * that had them (Issue #373)
     */
    async reloadTargetDatabase() {
        const confirmed = await this.confirm(
            'Reload the target database?\n\n' +
                'Every target is replaced with a fresh copy of the newest target database, ' +
                'then Astryx restarts and recalculates Best Months for your locations.\n\n' +
                'Locations, equipment, Pinned Targets, the To Do List, your notes on targets and the Imaging Log are kept.'
        );
        if (!confirmed) return;
        const source = await DataManager.fetchNewestTargetMeta(DataManager.targetSources());
        if (!source) {
            this.showToast('Target database not available', 'warning');
            return;
        }
        await this.installTargetUpdate(source);
    },

    /**
     * True when every target holds Best Months for the location. A run sets
     * it on every target (null when never observable), so a target without
     * it came from a catalogue update or import since (Issue #339).
     */
    locationHasBestMonths(locationName) {
        const targets = DataManager.getTargets();
        if (!targets || targets.length === 0) return false;
        return targets.every(t => t.bestMonth?.[locationName] !== undefined);
    },

    /**
     * Calculate Best Months, one location at a time, for the selected
     * location and every location calculated before, wherever targets lack
     * them: after a catalogue update or import only some or none have them
     * (Issue #339). Those calculated an older way are redone too (Issue #304),
     * and those calculated with another Min Altitude than Settings' (Issue
     * #493). Cancel stops the rest; the next start picks them up.
     */
    async calculateMissingBestMonths() {
        const names = [SettingsManager.getSelectedLocation(), ...SettingsManager.getBestMonthsLocations()];
        const missing = [...new Set(names)].filter(name => name && DataManager.getLocation(name) &&
            (!this.locationHasBestMonths(name) || !SettingsManager.bestMonthsCurrent(name) || this.bestMonthsAltitudeStale(name)));
        for (const name of missing) {
            if (await this.autoCalculateBestMonths(name)) break;
        }
    },

    /**
     * True when a location's observable months were calculated with a
     * different minimum altitude than the one in Settings
     */
    bestMonthsAltitudeStale(locationName) {
        return this.locationHasBestMonths(locationName) &&
            SettingsManager.getBestMonthsAltitude(locationName) !== SettingsManager.getGlobalMinAltitude();
    },

    async markDataChanged() {
        await SettingsManager.setLastChangeTimestamp(Date.now());
        if (!SettingsManager.getAutoBackupEnabled()) return;
        BackupManager.scheduleAutoBackup();
    },

    /** Calculate one location's Best Months with a progress toast; true when cancelled */
    async autoCalculateBestMonths(locationName) {
        const minAltitude = SettingsManager.getGlobalMinAltitude();
        const minDarkHours = APP_CONFIG.MIN_CONTINUOUS_DARK_HOURS;

        this.showProgressToast(`Calculating Best Months for ${locationName}: 0%`, () => BestMonths.cancelCalculation());

        try {
            const result = await BestMonths.calculateBestMonths(locationName, minAltitude, minDarkHours, (processed, total) => {
                const percent = Math.round((processed / total) * 100);
                this.updateProgressToast(`Calculating Best Months for ${locationName}: ${percent}%`);
            });

            this.dismissProgressToast();
            // Issue #371
            if (result.cancelled) {
                this.showToast(`Best Months for ${locationName} cancelled`, 'warning');
            } else {
                this.showToast(`Best Months calculated for ${locationName}`, 'success');
            }
            return result.cancelled;
        } catch (error) {
            this.dismissProgressToast();
            this.showToast(`Best Months calculation failed: ${error.message}`, 'error');
            console.error('Auto Best Months error:', error);
            return false;
        }
    },

    /**
     * ⚙ → Maintenance → Check for Target Updates: the newest of the bundled
     * database and, on desktop, the one on astryx.tools (Issue #344)
     */
    async checkForTargetUpdates() {
        const source = await DataManager.fetchNewestTargetMeta(DataManager.targetSources());
        if (!source) {
            this.showToast('Target update file not available', 'warning');
            return;
        }
        if (!await DataManager.isNewerThanStored(source.meta)) {
            this.showToast('Target database is already up to date', 'success');
            return;
        }
        await this.installTargetUpdate(source);
    },

    /**
     * Download and store a newer target database, then reload. Best Months
     * are recalculated for every location at the restart. True when the
     * reload is scheduled.
     */
    async installTargetUpdate(source) {
        this.showToast('Updating target database...', 'info');
        const loaded = await DataManager.fetchAndLoadTargets(source.meta, source.base);
        if (loaded) {
            TargetFilter.initialize();
            await App.updateVersionDisplay();
            this.showToast('Target database updated - reloading...', 'success');
            setTimeout(() => location.reload(), APP_CONFIG.TARGET_UPDATE_RELOAD_DELAY_MS);
        } else {
            this.showToast('Failed to update target database', 'error');
        }
        return loaded;
    },

    /**
     * The stack toasts go in, newest at the top, so one never covers
     * another (Issue #413)
     */
    _toastStack() {
        let stack = document.getElementById('toast-stack');
        if (!stack) {
            stack = document.createElement('div');
            stack.id = 'toast-stack';
            stack.className = 'toast-stack';
            document.body.appendChild(stack);
        }
        return stack;
    },

    /**
     * Add a toast to the top of the stack and fade it in. Errors are
     * announced at once by screen readers, the rest politely
     */
    _addToast(toast, type) {
        toast.classList.add('toast', `toast-${type}`);
        toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
        this._toastStack().prepend(toast);
        setTimeout(() => toast.classList.add('show'), APP_CONFIG.TOAST_SHOW_DELAY_MS);
    },

    /**
     * Fade a toast out, then remove it
     */
    _removeToast(toast) {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), APP_CONFIG.TOAST_FADE_MS);
    },

    /**
     * Show a toast that stays until dismissProgressToast, for a long task;
     * with onCancel it carries a Cancel button (Issue #493)
     */
    showProgressToast(message, onCancel = null) {
        document.getElementById('progress-toast')?.remove();

        const toast = document.createElement('div');
        toast.id = 'progress-toast';
        const text = document.createElement('span');
        text.className = 'progress-toast-text';
        text.textContent = message;
        toast.append(text);
        if (onCancel) {
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'progress-toast-cancel';
            cancel.textContent = 'Cancel';
            cancel.addEventListener('click', () => {
                cancel.disabled = true;
                onCancel();
            });
            toast.append(cancel);
        }
        this._addToast(toast, 'info');
    },

    updateProgressToast(message) {
        const text = document.querySelector('#progress-toast .progress-toast-text');
        if (text) text.textContent = message;
    },

    dismissProgressToast() {
        const toast = document.getElementById('progress-toast');
        if (toast) this._removeToast(toast);
    },

    showToast(message, type = 'info', duration = APP_CONFIG.TOAST_DURATION_MS) {
        const toast = document.createElement('div');
        toast.textContent = message;
        this._addToast(toast, type);
        setTimeout(() => this._removeToast(toast), duration);
    },

    /**
     * Ask the user to confirm an action. Resolves true if confirmed.
     * The Tauri webview does not show window.confirm(), so desktop uses the
     * dialog plugin's native dialog. If that fails, the action is not taken.
     */
    async confirm(message) {
        if (typeof window.__TAURI__ === 'undefined') {
            return window.confirm(message);
        }
        try {
            return await window.__TAURI__.dialog.confirm(message, { kind: 'warning' });
        } catch (error) {
            console.error('Confirmation dialog failed:', error);
            this.showToast('Could not show confirmation dialog: ' + error, 'error');
            return false;
        }
    },

    /**
     * Open target detail modal
     */
    openObjectDetailModal(target) {
        this.openModal('target-detail-template', `Target Details: ${target.object}`, (action, modalBody) => {
            if (action === 'close') {
                this.closeModal();
            }
        });

        // Fetch fresh target from DataManager to ensure we have latest bestMonth data
        const freshTarget = MinorPlanetOrbits.isFromCheck(target) ? target : DataManager.getTarget(target.object);

        // Populate target details with fresh data
        this.populateObjectDetail(freshTarget || target, document.getElementById('modal-body'));
        this.addTargetActionButtons(freshTarget || target);
    },

    /**
     * Add Pin and To Do List buttons to the target detail modal header
     */
    addTargetActionButtons(target) {
        const headerButtons = document.getElementById('modal-header-buttons');
        if (!headerButtons) return;

        // Remove any existing target buttons
        document.getElementById('modal-pin-btn')?.remove();
        document.getElementById('modal-todo-btn')?.remove();

        const pinBtn = document.createElement('button');
        pinBtn.id = 'modal-pin-btn';
        pinBtn.className = 'btn-primary';

        // Pinned or on the To Do List under any of its names, as the result
        // badges show it (Issue #424)
        const updatePinState = () => {
            pinBtn.textContent = TargetFilter.pinnedDesignator(target) !== undefined ? 'Unpin' : 'Pin';
        };
        updatePinState();

        pinBtn.addEventListener('click', async () => {
            const pinnedName = TargetFilter.pinnedDesignator(target);
            if (pinnedName !== undefined) {
                await DataManager.unpinTarget(pinnedName);
                this.showToast(`Unpinned ${pinnedName}`, 'success');
            } else {
                await DataManager.pinTarget(DataManager.pinnedRecord(target));
                this.showToast(`Pinned ${target.object}`, 'success');
            }
            this.markDataChanged();
            updatePinState();
            VisibilityTargets.updatePinnedDisplay();
            TargetFilter.refreshResultBadges();
        });

        const todoBtn = document.createElement('button');
        todoBtn.id = 'modal-todo-btn';
        todoBtn.className = 'btn-primary';

        const updateToDoState = () => {
            todoBtn.textContent = TargetFilter.toDoDesignator(target) !== undefined
                ? 'Remove from To Do List'
                : 'Add to To Do List';
        };
        updateToDoState();

        todoBtn.addEventListener('click', async () => {
            const toDoName = TargetFilter.toDoDesignator(target);
            if (toDoName !== undefined) {
                await ToDoManager.removeFromToDoList(toDoName);
                this.showToast(`Removed ${toDoName} from To Do List`, 'success');
            } else {
                await ToDoManager.addToToDoList(target.object);
                this.showToast(`Added ${target.object} to To Do List`, 'success');
            }
            this.markDataChanged();
            updateToDoState();
            TargetFilter.refreshResultBadges();
        });

        // Pins and the To Do List are kept by designation in the target
        // database (Issue #532)
        if (MinorPlanetOrbits.isFromCheck(target)) {
            for (const button of [pinBtn, todoBtn]) {
                button.disabled = true;
                button.title = 'This asteroid isn\'t in the target database';
            }
        }

        headerButtons.appendChild(pinBtn);
        headerButtons.appendChild(todoBtn);
    },

    /**
     * Populate object detail modal with target data
     */
    populateObjectDetail(target, root = document) {
        // Look up within root, so the template's IDs never clash with the page's.
        const $ = (id) => root.querySelector('#' + id);
        const detailObject = $('detail-object');
        if (target.object) {
            detailObject.innerHTML = `<a href="https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(target.object).replace(/%20/g, '+')}&go=Go" target="_blank" class="wiki-link">${HtmlUtils.escapeHtml(target.object)}</a>`;
        } else {
            detailObject.textContent = '—';
        }
        const detailType = $('detail-type');
        if (target.type) {
            const typeDisplay = OBJECT_TYPES[target.type] || target.type;
            detailType.innerHTML = `<a href="https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(typeDisplay).replace(/%20/g, '+')}&go=Go" target="_blank" class="wiki-link">${HtmlUtils.escapeHtml(typeDisplay)}</a>`;
        } else {
            detailType.textContent = '—';
        }

        const detailCommon = $('detail-common');
        if (target.common) {
            const names = target.common.split(',').map(n => n.trim());
            detailCommon.innerHTML = names.map(name =>
                `<a href="https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(name).replace(/%20/g, '+')}&go=Go" target="_blank" class="wiki-link">${HtmlUtils.escapeHtml(name)}</a>`
            ).join(', ');
        } else {
            detailCommon.textContent = '—';
        }

        $('detail-other').textContent = target.other || '—';
        $('detail-catalogue').textContent = target.catalogue || '—';
        // A position still to come from an earlier object is not this one's
        const positionRequest = this._minorPlanetPositionRequest = {};
        if (isMajorPlanet(target)) {
            // Worked out from the planet's elements, no fetch (Issue #464)
            this.showPlanetPosition(target, root);
        } else if (!hasFixedPosition(target)) {
            // The catalogue's RA/Dec is a placeholder (Issue #374); the
            // position is worked out from the orbit (Issue #462)
            $('detail-ra').textContent = 'Fetching the orbit…';
            $('detail-dec').textContent = 'Fetching the orbit…';
            this.showMinorPlanetPosition(target, root, positionRequest);
        } else {
            $('detail-ra').textContent = (target.ra != null && target.dec != null) ? TimeUtils.formatRAHMS(target.ra) : '—';
            $('detail-dec').textContent = (target.ra != null && target.dec != null) ? TimeUtils.formatDecDMS(target.dec) : '—';
        }
        $('detail-const').textContent = target.constellation ? (CONSTELLATIONS[target.constellation] || target.constellation) : '—';
        $('detail-size-max').textContent = target.size_max ? `${target.size_max}′` : '—';
        $('detail-size-min').textContent = target.size_min ? `${target.size_min}′` : '—';
        $('detail-pos-angle').textContent = target.pos_angle !== null && target.pos_angle !== undefined ? `${target.pos_angle}°` : '—'; // Issue #467
        $('detail-mag').textContent = target.mag || '—';
        $('detail-subr').textContent = target.subr || '—';
        this.populateObservabilitySection(target, root);
        // Notes are kept by designation in the target database too (Issue #532)
        $('target-notes-section').hidden = MinorPlanetOrbits.isFromCheck(target);
        TargetNotesView.render(target, $('target-detail-notes'));
    },

    /**
     * A minor planet's RA/Dec and altitude/azimuth now, from its orbit, with
     * the orbit's epoch and how far to trust the position (Issue #462)
     */
    async showMinorPlanetPosition(target, root, positionRequest) {
        const $ = (id) => root.querySelector('#' + id);
        const fromCheck = MinorPlanetOrbits.isFromCheck(target);
        const { orbit, fetchedAt, note } = fromCheck
            ? { orbit: target.elements, note: null } : await MinorPlanetOrbits.get(target);
        if (this._minorPlanetPositionRequest !== positionRequest) return;

        const notes = note ? [note] : [];
        if (!orbit) {
            $('detail-ra').textContent = 'Changes nightly';
            $('detail-dec').textContent = 'Changes nightly';
        } else {
            const position = this._showPositionNow(root, (jd, location) => getMinorPlanetPosition(orbit, jd, location));
            const epoch = `epoch ${jdToDate(orbit.epochJD).toISOString().slice(0, 10)}`;
            $('detail-orbit').textContent = fromCheck
                ? `JPL, ${epoch}`
                : `Minor Planet Center, ${epoch}, fetched ${MinorPlanetOrbits.formatUTC(fetchedAt)}`;
            $('detail-orbit-row').hidden = false;
            notes.push(position.approximate
                ? `${position.distance.toFixed(3)} AU from the Earth: this two-body position is approximate this close; check it against JPL Horizons.`
                : 'A two-body position from the orbit, good to about an arcminute for months around its epoch.');
        }
        if (fromCheck) {
            notes.push('It comes from the asteroid check and isn\'t in the target database, so it can\'t be pinned or added to the To Do List.');
        }
        const noteElement = $('detail-position-note');
        noteElement.textContent = notes.join(' ');
        noteElement.hidden = false;
    },

    /**
     * A major planet's RA/Dec and altitude/azimuth now, with how far to
     * trust them (Issue #464)
     */
    showPlanetPosition(target, root) {
        const position = this._showPositionNow(root, (jd, location) => getPlanetPosition(target.object, jd, location));
        const noteElement = root.querySelector('#detail-position-note');
        noteElement.textContent = `Worked out from published planetary theory (JPL's approximate elements; VSOP87 for Jupiter and Saturn), good to about ${position.errorArcmin}′.`;
        noteElement.hidden = false;
    },

    /**
     * Show a moving object's RA/Dec now, and its altitude/azimuth from the
     * selected location (Issues #462, #464)
     * @param {Function} positionAt - (jd, location or null) => { ra, dec, ... },
     *   geocentric without a location
     * @returns {Object} the position
     */
    _showPositionNow(root, positionAt) {
        const $ = (id) => root.querySelector('#' + id);
        const now = new Date();
        const jd = dateToJD(now);
        const location = DataManager.getLocation(SettingsManager.getSelectedLocation());
        const position = positionAt(jd, location);
        $('detail-ra').textContent = TimeUtils.formatRAHMS(position.ra);
        $('detail-dec').textContent = TimeUtils.formatDecDMS(position.dec);
        $('detail-position-time').textContent = location
            ? `${TimeUtils.formatLocalTimeWithDate(now, location)}, from ${SettingsManager.getSelectedLocation()}`
            : `${MinorPlanetOrbits.formatUTC(now.getTime())}, from the Earth's centre`;
        $('detail-position-time-row').hidden = false;
        if (location) {
            const { altitude, azimuth } = getAltAz(jd, position.ra, position.dec, location.latitude, location.longitude);
            $('detail-altaz').textContent = `${altitude.toFixed(1)}° / ${azimuth.toFixed(1)}°`;
            $('detail-altaz-row').hidden = false;
        }
        return position;
    },

    /**
     * Populate observability section of object detail modal
     */
    populateObservabilitySection(target, root = document) {
        const observabilitySection = root.querySelector('#target-detail-observability');
        if (!observabilitySection) return;

        const lastDarkHours = SettingsManager.getLastBestMonthsDarkHours();
        const obsLocation = SettingsManager.getSelectedLocation();
        const lastCalculated = SettingsManager.getBestMonthsCalculated(obsLocation);

        // Format timestamp
        let calculatedDisplay = 'Never calculated';
        if (lastCalculated) {
            // Parse YYYYMMDD-HHMMSSZ format
            const year = lastCalculated.substr(0, 4);
            const month = lastCalculated.substr(4, 2);
            const day = lastCalculated.substr(6, 2);
            const time = lastCalculated.substr(9, 6);
            calculatedDisplay = `${year}-${month}-${day} ${time.substr(0,2)}:${time.substr(2,2)}:${time.substr(4,2)} UTC`;
        }

        // build Observability title from location
        const obTitle = root.querySelector('#target-detail-ob-title');
        obTitle.innerHTML = `Observability from ${HtmlUtils.escapeHtml(obsLocation)}`;

        // Tonight, where it is at each time; Best Months leaves it out
        // (Issues #374, #462 step 2)
        if (!hasFixedPosition(target)) {
            this._observabilityTarget = target;
            MinorPlanetOrbits.refresh([target]).then(fetched => {
                if (fetched && this._observabilityTarget === target && observabilitySection.isConnected) {
                    this.populateObservabilitySection(target, root);
                }
            });
            observabilitySection.innerHTML = `
            <div class="detail-group">
                ${this.tonightObservabilityHTML(target, DataManager.getLocation(obsLocation))}
            </div>
            <p class="detail-note">Its position changes nightly: every view but Best Months and the Optimizer places it where it is at each time.</p>`;
            return;
        }

        // Get current location
        const selectedLocation = SettingsManager.getSelectedLocation();
        const bestMonthsAltitude = SettingsManager.getBestMonthsAltitude(selectedLocation);
        const staleAltitudeNote = this.bestMonthsAltitudeStale(selectedLocation)
              ? `<br>Settings now ${SettingsManager.getGlobalMinAltitude()}°: Best Months will be recalculated`
              : '';

        // Check if target meets criteria - all properties are now per-location
        const bestMonth = target.bestMonth?.[selectedLocation];
        const visibilityStart = target.visibilityStart?.[selectedLocation];
        const visibilityEnd = target.visibilityEnd?.[selectedLocation];
        const peakAltitude = target.peakAltitude?.[selectedLocation];
        const peakAltitudeDisplay = (peakAltitude !== undefined && peakAltitude !== null)
              ? `${peakAltitude}°`
              : 'N/A';

        // Build criteria fields (used standalone in the not-observable case,
        // and merged with the result fields below when observable)
        const criteriaFieldsHTML = `
            <div class="detail-item">
                <span class="detail-label tooltip-host has-tip" data-tooltip-key="td_criteria">Criteria:</span>
                <span class="detail-value">Min Altitude ${bestMonthsAltitude ?? 'N/A'}°<br>${lastDarkHours || 'N/A'}h darkness${staleAltitudeNote}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label tooltip-host has-tip" data-tooltip-key="td_peakAlt">Peak Altitude:</span>
                <span class="detail-value">${peakAltitudeDisplay}</span>
            </div>
    `;

        if (!bestMonth || !visibilityStart) {
            observabilitySection.innerHTML = `
            <div class="detail-group">
                ${criteriaFieldsHTML}
                <div class="detail-item" style="grid-column: 1 / -1;">
                    <span class="detail-value" style="color: var(--text-secondary); font-style: italic;">
                        ${bestMonth === undefined ? 'Best Months not calculated for this location' : 'Not observable with current criteria'}
                    </span>
                </div>
            </div>
        `;
            return;
        }

        // Convert month numbers to names
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                            'July', 'August', 'September', 'October', 'November', 'December'];

        const bestMonthName = monthNames[bestMonth - 1];
        const startMonthName = monthNames[visibilityStart - 1];

        // Handle wrap-around for end month
        let endMonth = visibilityEnd;
        if (endMonth > 12) endMonth = endMonth - 12; // Convert 13->1, 14->2, etc.
        const endMonthName = monthNames[endMonth - 1];

        observabilitySection.innerHTML = `
        <div class="detail-group">
            ${criteriaFieldsHTML}
            <div class="detail-item">
                <span class="detail-label tooltip-host has-tip" data-tooltip-key="td_bestMonth">Best Month:</span>
                <span class="detail-value">${bestMonthName}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label tooltip-host has-tip" data-tooltip-key="td_observable">Observable:</span>
                <span class="detail-value">${startMonthName} - ${endMonthName}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label tooltip-host has-tip" data-tooltip-key="td_calculated">Calculated:</span>
                <span class="detail-value">${calculatedDisplay}</span>
            </div>
        </div>
    `;
    },

    /**
     * Object Detail's tonight fields for a planet or minor planet: its peak
     * in the darkest window and its longest stretch above the minimum
     * altitude and horizon, sampled as the To Do List does (Issue #462 step
     * 2), and at the peak its angular size and speed (Issue #548)
     */
    tonightObservabilityHTML(target, location) {
        const item = (label, value, tooltipKey) => `
                <div class="detail-item">
                    <span class="detail-label${tooltipKey ? ` tooltip-host has-tip" data-tooltip-key="${tooltipKey}` : ''}">${label}</span>
                    <span class="detail-value">${HtmlUtils.escapeHtml(value)}</span>
                </div>`;
        if (!location) return item('Tonight:', 'No location selected');
        const position = MinorPlanetOrbits.positionOf(target, location);
        if (!position) return item('Tonight:', MinorPlanetOrbits.noPositionText(target));

        const [year, month, day] = TimeUtils.getTonightStringAt(location).split('-').map(Number);
        const night = new Date(year, month - 1, day, 12, 0, 0);
        const isDST = SettingsManager.isDSTOnDate(night, location);
        const darkWindow = findDarkestWindow(night, location.latitude, location.longitude, location.timezone, isDST);
        if (!darkWindow) return item('Tonight:', 'The sun doesn\'t set');
        const { duskJD, dawnJD } = darkWindow;

        const minAltitude = SettingsManager.getGlobalMinAltitude();
        const peak = getPeakAltitude(duskJD, dawnJD, position.ra, position.dec, location.latitude, location.longitude);
        const { longestHours } = getHoursAboveAltitude(getNightSamples(duskJD, dawnJD, location.longitude),
            position.ra, position.dec, location.latitude, minAltitude, location.horizon);
        const note = MinorPlanetOrbits.closeApproachNote(position.ra, peak.jd);
        const diameterKm = DataManager.diameterOf(target);
        const size = diameterKm === null ? ''
            : item('Angular Size:', this.angularSizeText(getAngularDiameter(diameterKm, position.ra(peak.jd).distance)), 'td_angularSize');
        return item('Tonight\'s Peak:', `${Math.round(peak.altitude)}° at ${TimeUtils.formatLocalTime(jdToDate(peak.jd), location)}`)
            + item(`Above ${minAltitude}°:`, `${longestHours.toFixed(1)}h in darkness`)
            + size
            + item('Speed:', this.angularSpeedText(getAngularSpeed(position.ra, peak.jd)), 'td_speed')
            + (note ? item('Note:', note) : '');
    },

    /** An angular size in arcseconds, as text; a tiny one is never shown as 0 (Issue #548) */
    angularSizeText(arcsec) {
        if (arcsec < 0.01) return 'under 0.01″';
        return `${arcsec.toFixed(arcsec < 1 ? 2 : 1)}″`;
    },

    /** A speed against the stars, as text; near a standstill it's never shown as 0 (Issue #548) */
    angularSpeedText(arcsecPerHour) {
        if (arcsecPerHour < 0.1) return 'under 0.1″ an hour';
        return `${arcsecPerHour.toFixed(arcsecPerHour < 10 ? 1 : 0)}″ an hour`;
    },

    /**
     * Initialize sidebar location dropdown
     */
    initializeSidebarLocationDropdown() {
        const trigger = document.getElementById('location-dropdown-trigger');
        const dropdown = document.getElementById('location-dropdown');
        const menu = document.getElementById('location-dropdown-menu');
        if (!trigger || !dropdown || !menu) return;

        // Populate dropdown
        this.updateSidebarLocationDropdown();

        Dropdown.wire(dropdown, {
            label: document.getElementById('location-dropdown-label'),
            onSelect: async (item) => {
                const locationName = item.dataset.value;
                await SettingsManager.setSelectedLocation(locationName);
                // Missing, or left with an old Min Altitude by a cancelled
                // run: calculated without asking (Issue #493)
                if (!this.locationHasBestMonths(locationName) || this.bestMonthsAltitudeStale(locationName)) {
                    await this.autoCalculateBestMonths(locationName);
                }
            }
        });

        // Listen for location updates
        document.addEventListener('locations-updated', () => {
            this.updateSidebarLocationDropdown();
        });
    },

    /**
     * Update sidebar location dropdown
     */
    updateSidebarLocationDropdown() {
        const menu = document.getElementById('location-dropdown-menu');
        const label = document.getElementById('location-dropdown-label');
        if (!menu) return;

        const locations = DataManager.getLocations();
        const savedLocation = SettingsManager.getSelectedLocation();

        menu.innerHTML = '';

        // Only locations: a placeholder item would change the label but
        // not the location. The label shows it when none is saved (Issue #412)
        Object.keys(locations).forEach(name => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = name;
            item.textContent = name;
            menu.appendChild(item);
        });
        // Locations are managed from where they're chosen (Issue #493)
        Dropdown.appendManageItem(menu, 'Manage locations…', () => this.openManageLocationsModal());

        // Restore saved selection label
        if (savedLocation && locations[savedLocation]) {
            if (label) label.textContent = savedLocation;
        } else {
            if (label) label.textContent = 'Select a location...';
        }
    },

    updateSidebarCurrentTarget(targetName) {
        const el = document.getElementById('sidebar-current-target');
        if (el) {
            el.textContent = targetName || 'No current target';

            // Remove old listener by cloning
            const newEl = el.cloneNode(true);
            el.parentNode.replaceChild(newEl, el);

            // Only a target opens anything, so only it shows a pointer (Issue #444)
            newEl.classList.toggle('has-target', !!targetName);
            if (targetName) {
                newEl.addEventListener('click', () => {
                    // An asteroid from the check is only here (Issue #532)
                    const current = VisibilityTargets.currentTarget;
                    const target = MinorPlanetOrbits.isFromCheck(current) ? current : DataManager.getTarget(targetName);
                    if (target) this.openObjectDetailModal(target);
                });
            }
        }
    },

    /**
     * Create Daily Visibility chart
     */
    createDailyVisibilityChart() {
        // Ensure a current target is set
        if (!VisibilityTargets.currentTarget) {
            VisibilityTargets.loadLastTarget();
        }
        if (!VisibilityTargets.currentTarget) {
            // Fall back to default target
            const defaultTarget = DataManager.getTarget(APP_CONFIG.DEFAULT_TARGET);
            // Through setCurrentTarget, so every view holds it (Issue #333)
            if (defaultTarget) VisibilityTargets.setCurrentTarget(defaultTarget);
        }

        const target = VisibilityTargets.currentTarget;
        if (!target) {
            UIManager.showToast('No target available for Daily Visibility', 'error');
            return;
        }

        const locationName = SettingsManager.getSelectedLocation();
        if (!locationName) {
            UIManager.showToast('No location selected', 'error');
            return;
        }

        const minAltitude = SettingsManager.getGlobalMinAltitude();
        const useHorizon = true;
        const dateStr = TimeUtils.getTonightStringAt(DataManager.getLocation(locationName));

        const skyglowData = DailyVisibilityCalculations.assembleSkyglowData(
            target, dateStr, locationName, minAltitude, useHorizon
        );

        if (!skyglowData) {
            UIManager.showToast('Location not found', 'error');
            return;
        }

        DailyVisibilityView.currentData = skyglowData;
        window.location.hash = '#daily-visibility';
    },


    /**
     * Pre-calculate yearly observability data then navigate to the view
     */
    createYearlyObservabilityChart() {
        // Ensure a target is set
        if (!VisibilityTargets.currentTarget) {
            VisibilityTargets.loadLastTarget();
        }
        if (!VisibilityTargets.currentTarget) {
            const defaultTarget = DataManager.getTarget(APP_CONFIG.DEFAULT_TARGET);
            // Through setCurrentTarget, so every view holds it (Issue #333)
            if (defaultTarget) VisibilityTargets.setCurrentTarget(defaultTarget);
        }

        if (VisibilityTargets.currentTarget) {
            YearlyObservabilityView.currentTarget = VisibilityTargets.currentTarget;
        }
        const inputs = YearlyObservabilityView.getYearlyInputs();
        if (inputs.targetName && inputs.ra !== null) {
            const altitudeData = YearlyObservabilityCalculations.calculateYearlyAltitudeData(inputs);
            YearlyObservabilityView.lastGraphData = { altitudeData, inputs };
        }

        window.location.hash = '#yearly-observability';
    },


    /**
     * Refresh telescope list in modal
     */
    refreshTelescopeList() {
        const listDiv = document.getElementById('telescope-list');
        if (!listDiv) return;

        const telescopes = DataManager.getTelescopes();
        const telescopeNames = Object.keys(telescopes);

        // The guide scope menu lists the guide scopes (Issue #506)
        EquipmentForm.fillGuideGearMenus();

        if (telescopeNames.length === 0) {
            listDiv.innerHTML = '<p class="saved-list-empty">No telescopes defined yet.</p>';
            const mb = document.getElementById('modal-body');
            if (mb) mb.scrollTop = 0;
            return;
        }

        listDiv.innerHTML = telescopeNames.map(name => {
            const tel = telescopes[name];
            return `
                <div class="info-card saved-item equipment-card">
                    <div class="equipment-card-info">
                        <strong class="equipment-card-name">${HtmlUtils.escapeHtml(name)}</strong>
                        <div class="saved-item-details equipment-card-details">
                            Focal Length: ${tel.focalLength} mm<br>
                            Aperture: ${tel.aperture} mm<br>
                            Multiplier: ${tel.multiplier}x${EquipmentForm.describeTelescope(name, tel).map(line => `<br>${line}`).join('')}
                        </div>
                    </div>
                    ${this._equipmentCardActions('telescope', name)}
                </div>
            `;
        }).join('');

        this._wireEquipmentCardActions(listDiv, 'telescope', name => this.editTelescope(name), name => this.deleteTelescope(name));

        const mb = document.getElementById('modal-body');
        if (mb) mb.scrollTop = 0;
    },

    /** A card's Edit and Delete buttons (Issue #504) */
    _equipmentCardActions(field, name) {
        const escaped = HtmlUtils.escapeHtml(name);
        return `
            <div class="equipment-card-actions">
                <button class="btn-sm btn-secondary" data-action="edit-${field}" data-name="${escaped}">Edit</button>
                <button class="btn-sm btn-danger" data-action="delete-${field}" data-name="${escaped}">Delete</button>
            </div>`;
    },

    _wireEquipmentCardActions(listDiv, field, edit, remove) {
        listDiv.querySelectorAll(`[data-action="edit-${field}"]`).forEach(btn => {
            btn.addEventListener('click', () => edit(btn.dataset.name));
        });
        listDiv.querySelectorAll(`[data-action="delete-${field}"]`).forEach(btn => {
            btn.addEventListener('click', () => remove(btn.dataset.name));
        });
    },

    /**
     * Edit puts a saved item's values in the form above its list, to change
     * and save again under its name (Issue #504)
     */
    _showEquipmentForm(nameInputId) {
        const mb = document.getElementById('modal-body');
        if (mb) mb.scrollTop = 0;
        document.getElementById(nameInputId)?.focus();
    },

    editTelescope(name) {
        const tel = DataManager.getTelescopes()[name];
        if (!tel) return;
        document.getElementById('telescope-name').value = name;
        document.getElementById('telescope-focal-length').value = tel.focalLength;
        document.getElementById('telescope-aperture').value = tel.aperture;
        document.getElementById('telescope-multiplier').value = tel.multiplier;
        EquipmentForm.fillTelescopeGuideGear(tel, name);
        this._showEquipmentForm('telescope-name');
    },

    editSensor(name) {
        const sensor = DataManager.getSensor(name);
        if (!sensor) return;
        document.getElementById('sensor-name').value = name;
        document.getElementById('sensor-resolution-x').value = sensor.resolutionX;
        document.getElementById('sensor-resolution-y').value = sensor.resolutionY;
        document.getElementById('sensor-pixel-size-x').value = sensor.pixelSizeX;
        document.getElementById('sensor-pixel-size-y').value = sensor.pixelSizeY;
        EquipmentForm.fillSensorDetails(sensor);
        this._showEquipmentForm('sensor-name');
    },

    editFilter(name) {
        const filter = DataManager.getFilters()[name];
        if (!filter) return;
        EquipmentForm.fillFilterForm(name, filter);
        this._showEquipmentForm('filter-name');
    },

    /**
     * Save the filters and sensors as JSON, for the PixInsight scripts
     * (Issue #455): through a Save dialog that starts in Downloads on
     * desktop, as a download on the web
     */
    async exportEquipment() {
        const fileName = APP_CONFIG.EQUIPMENT_EXPORT_FILE_NAME;
        const json = JSON.stringify(DataManager.equipmentExport(), null, 2);
        try {
            if (typeof window.__TAURI__ === 'undefined') {
                BackupManagerWeb.downloadBlob(new Blob([json], { type: 'application/json' }), fileName);
                return;
            }
            const { downloadDir, join } = window.__TAURI__.path;
            const path = await window.__TAURI__.dialog.save({
                defaultPath: await join(await downloadDir(), fileName),
                filters: [{ name: 'JSON', extensions: ['json'] }]
            });
            if (!path) return; // cancelled
            await window.__TAURI__.fs.writeTextFile(path, json);
            this.showToast(`Filters and sensors saved as ${path.split(/[/\\]/).pop()}`, 'success');
        } catch (error) {
            console.error('Equipment export failed:', error);
            this.showToast('Filters and sensors not saved: ' + (error.message ?? error), 'error');
        }
    },

    /**
     * Ask before an equipment save replaces the item of that name. Sessions
     * record equipment by name, so a session that used it shows the new
     * values afterwards (Issue #326).
     */
    async confirmReplaceEquipment(field, name) {
        const kind = { telescope: 'Telescope', sensor: 'Sensor', filter: 'Filter' }[field];
        let message = `${kind} "${name}" already exists. Replace it with these values?`;
        if (await ImagingLogManager.isEquipmentInUse(field, name)) {
            message += ` Imaging Log sessions that used "${name}" will show the new values too, since sessions refer to equipment by name. To keep the old values for those sessions, save these under a new name instead.`;
        }
        return this.confirm(message);
    },

    /**
     * Whether a save would change an item's role in a way that breaks a
     * link, said in an error toast (Issue #506): guide gear an imaging
     * telescope names stays guide gear, and equipment an Imaging Log
     * session used stays imaging gear
     */
    async _roleChangeBlocked(field, name, role) {
        const kind = field === 'telescope' ? 'Telescope' : 'Sensor';
        const old = field === 'telescope' ? DataManager.getTelescope(name) : DataManager.getSensor(name);
        const wasGuide = DataManager.isGuideGear(old);
        const isGuide = role === APP_CONFIG.EQUIPMENT_ROLE_GUIDE;
        if (wasGuide && !isGuide) {
            const users = DataManager.guideGearUsers(field, name);
            if (users.length > 0) {
                this.showToast(`${kind} "${name}" is the guide ${field === 'telescope' ? 'scope' : 'camera'} of ${users.join(', ')}, so it stays guide gear.`, 'error');
                return true;
            }
        }
        if (old && !wasGuide && isGuide && await ImagingLogManager.isEquipmentInUse(field, name)) {
            this.showToast(`${kind} "${name}" is used by one or more imaging sessions, so it stays imaging gear.`, 'error');
            return true;
        }
        return false;
    },

    /**
     * Whether guide gear can be deleted: not while an imaging telescope
     * names it (Issue #506), said in an error toast
     */
    _guideGearDeleteBlocked(field, name) {
        const users = DataManager.guideGearUsers(field, name);
        if (users.length === 0) return false;
        const kind = field === 'telescope' ? 'Telescope' : 'Sensor';
        this.showToast(`${kind} "${name}" is the guide ${field === 'telescope' ? 'scope' : 'camera'} of ${users.join(', ')} and can't be deleted.`, 'error');
        return true;
    },

    /**
     * Handle save telescope
     */
    async handleSaveTelescope(modalBody) {
        let name = document.getElementById('telescope-name')?.value.trim();
        const focalLength = parseFloat(document.getElementById('telescope-focal-length')?.value);
        const aperture = parseFloat(document.getElementById('telescope-aperture')?.value);
        const multiplier = parseFloat(document.getElementById('telescope-multiplier')?.value);

        if (!name || !focalLength || !aperture || !multiplier) {
            this.showToast('Please fill in all fields', 'error');
            return;
        }

        if (focalLength <= 0 || aperture <= 0 || multiplier <= 0) {
            this.showToast('Values must be greater than zero', 'error');
            return;
        }

        // Saving under an existing name replaces that telescope, but only once
        // confirmed, and keeps its stored spelling (Issue #326)
        const existing = DataManager.existingName(DataManager.getTelescopes(), name);
        if (existing !== undefined) {
            if (!await this.confirmReplaceEquipment('telescope', existing)) return;
            name = existing;
        }
        if (await this._roleChangeBlocked('telescope', name, EquipmentForm.pickedRole('telescope'))) return;

        await DataManager.saveTelescope(name, {
            focalLength,
            aperture,
            multiplier,
            ...EquipmentForm.readTelescopeGuideGear(name)
        });

        this.showToast(`Telescope "${name}" saved successfully`, 'success');
        this.markDataChanged();

        // Clear form
        document.getElementById('telescope-name').value = '';
        document.getElementById('telescope-focal-length').value = '';
        document.getElementById('telescope-aperture').value = '';
        document.getElementById('telescope-multiplier').value = '1.0';
        EquipmentForm.fillTelescopeGuideGear({});

        // Refresh list
        this.refreshTelescopeList();
        document.dispatchEvent(new CustomEvent('telescopes-updated'));
        this._scrollModalToTop();
    },

    /**
     * Delete telescope
     */
    async deleteTelescope(name) {
        if (this._guideGearDeleteBlocked('telescope', name)) return;
        if (await ImagingLogManager.isEquipmentInUse('telescope', name)) {
            this.showToast(`Telescope "${name}" is used by one or more imaging sessions and can't be deleted.`, 'error');
            return;
        }
        if (!await this.confirm(`Delete telescope "${name}"?`)) {
            return;
        }

        await DataManager.deleteTelescope(name);
        this.showToast(`Telescope "${name}" deleted`, 'success');
        this.markDataChanged();
        this.refreshTelescopeList();

        // Dispatch event for dropdown refresh
        document.dispatchEvent(new CustomEvent('telescopes-updated'));
    },


    /**
     * Refresh sensor list in modal
     */
    refreshSensorList() {
        const listDiv = document.getElementById('sensor-list');
        if (!listDiv) return;
        const sensors = DataManager.getSensors();
        const sensorNames = Object.keys(sensors);
        // The guide camera menu lists the guide cameras (Issue #506)
        EquipmentForm.fillGuideGearMenus();
        if (sensorNames.length === 0) {
            listDiv.innerHTML = '<p class="saved-list-empty">No sensors defined yet.</p>';
            const mb = document.getElementById('modal-body');
            if (mb) mb.scrollTop = 0;
            return;
        }
        listDiv.innerHTML = sensorNames.map(name => {
            const sensor = sensors[name];
            return `
                <div class="info-card saved-item equipment-card">
                    <div class="equipment-card-info">
                        <strong class="equipment-card-name">${HtmlUtils.escapeHtml(name)}</strong>
                        <div class="saved-item-details equipment-card-details">
                            Resolution: ${sensor.resolutionX} × ${sensor.resolutionY} pixels<br>
                            Pixel Size: ${sensor.pixelSizeX} × ${sensor.pixelSizeY} µm${EquipmentForm.describeSensor(sensor).map(line => `<br>${line}`).join('')}
                        </div>
                    </div>
                    ${this._equipmentCardActions('sensor', name)}
                </div>
            `;
        }).join('');
        this._wireEquipmentCardActions(listDiv, 'sensor', name => this.editSensor(name), name => this.deleteSensor(name));
        const mb = document.getElementById('modal-body');
        if (mb) mb.scrollTop = 0;
    },

    /**
     * Handle save sensor
     */
    async handleSaveSensor(modalBody) {
        let name = document.getElementById('sensor-name')?.value.trim();
        const resolutionX = parseInt(document.getElementById('sensor-resolution-x')?.value);
        const resolutionY = parseInt(document.getElementById('sensor-resolution-y')?.value);
        const pixelSizeX = parseFloat(document.getElementById('sensor-pixel-size-x')?.value);
        const pixelSizeY = parseFloat(document.getElementById('sensor-pixel-size-y')?.value);

        if (!name || !resolutionX || !resolutionY || !pixelSizeX || !pixelSizeY) {
            this.showToast('Please fill in all fields', 'error');
            return;
        }

        if (resolutionX <= 0 || resolutionY <= 0 || pixelSizeX <= 0 || pixelSizeY <= 0) {
            this.showToast('Values must be greater than zero', 'error');
            return;
        }

        // Saving under an existing name replaces that sensor, but only once
        // confirmed, and keeps its stored spelling (Issue #326)
        const existing = DataManager.existingName(DataManager.getSensors(), name);
        if (existing !== undefined) {
            if (!await this.confirmReplaceEquipment('sensor', existing)) return;
            name = existing;
        }
        if (await this._roleChangeBlocked('sensor', name, EquipmentForm.pickedRole('sensor'))) return;

        await DataManager.saveSensor(name, {
            resolutionX,
            resolutionY,
            pixelSizeX,
            pixelSizeY,
            ...EquipmentForm.readSensorDetails()
        });

        this.showToast(`Sensor "${name}" saved successfully`, 'success');
        this.markDataChanged();

        // Clear form
        document.getElementById('sensor-name').value = '';
        document.getElementById('sensor-resolution-x').value = '';
        document.getElementById('sensor-resolution-y').value = '';
        document.getElementById('sensor-pixel-size-x').value = '';
        document.getElementById('sensor-pixel-size-y').value = '';
        EquipmentForm.fillSensorDetails({});

        // Refresh list, and the telescopes' guide scales (Issue #506)
        this.refreshSensorList();
        this.refreshTelescopeList();
        document.dispatchEvent(new CustomEvent('sensors-updated'));
        this._scrollModalToTop();
    },

    /**
     * Delete sensor
     */
    async deleteSensor(name) {
        if (this._guideGearDeleteBlocked('sensor', name)) return;
        if (await ImagingLogManager.isEquipmentInUse('sensor', name)) {
            this.showToast(`Sensor "${name}" is used by one or more imaging sessions and can't be deleted.`, 'error');
            return;
        }
        if (!await this.confirm(`Delete sensor "${name}"?`)) {
            return;
        }
        await DataManager.deleteSensor(name);
        this.showToast(`Sensor "${name}" deleted`, 'success');
        this.markDataChanged();
        this.refreshSensorList();
        // Dispatch event for dropdown refresh
        document.dispatchEvent(new CustomEvent('sensors-updated'));
    },

    // ============================================================================
    // Filter Management
    // ============================================================================


    /**
     * Refresh filter list in modal
     */
    refreshFilterList() {
        const listDiv = document.getElementById('filters-list');
        if (!listDiv) return;
        const filters = DataManager.getFilters();
        const filterNames = Object.keys(filters).sort();
        if (filterNames.length === 0) {
            listDiv.innerHTML = '<p class="saved-list-empty">No filters defined yet.</p>';
            const mb = document.getElementById('modal-body');
            if (mb) mb.scrollTop = 0;
            return;
        }
        listDiv.innerHTML = filterNames.map(name => {
            const details = EquipmentForm.describeFilter(filters[name]);
            return `
                <div class="info-card saved-item equipment-card">
                    <div class="equipment-card-info">
                        <strong class="equipment-card-name">${HtmlUtils.escapeHtml(name)}</strong>
                        ${details.length > 0 ? `<div class="saved-item-details equipment-card-details">${details.join('<br>')}</div>` : ''}
                    </div>
                    ${this._equipmentCardActions('filter', name)}
                </div>
            `;
        }).join('');
        this._wireEquipmentCardActions(listDiv, 'filter', name => this.editFilter(name), name => this.deleteFilter(name));
        const mb = document.getElementById('modal-body');
        if (mb) mb.scrollTop = 0;
    },

    /**
     * Handle save filter
     */
    async handleSaveFilter(modalBody) {
        let name = document.getElementById('filter-name')?.value.trim();

        if (!name) {
            this.showToast('Please enter a filter name', 'error');
            return;
        }

        const { details, error } = EquipmentForm.readFilterDetails();
        if (error) {
            this.showToast(error, 'error');
            return;
        }

        // Saving under an existing name replaces that filter's details, once
        // confirmed, and keeps its stored spelling (Issues #326, #504)
        const existing = DataManager.existingName(DataManager.getFilters(), name);
        if (existing !== undefined) {
            if (!await this.confirmReplaceEquipment('filter', existing)) return;
            name = existing;
        }

        await DataManager.saveFilter(name, details);
        this.showToast(`Filter "${name}" saved successfully`, 'success');
        this.markDataChanged();

        EquipmentForm.clearFilterForm();

        // Refresh list
        this.refreshFilterList();
        document.dispatchEvent(new CustomEvent('filters-updated'));
        this._scrollModalToTop();
    },

    /**
     * Delete filter
     */
    async deleteFilter(name) {
        if (await ImagingLogManager.isEquipmentInUse('filter', name)) {
            this.showToast(`Filter "${name}" is used by one or more imaging sessions and can't be deleted.`, 'error');
            return;
        }
        if (!await this.confirm(`Delete filter "${name}"?`)) {
            return;
        }

        await DataManager.deleteFilter(name);
        this.showToast(`Filter "${name}" deleted`, 'success');
        this.markDataChanged();
        this.refreshFilterList();

        // Dispatch event for dropdown refresh
        document.dispatchEvent(new CustomEvent('filters-updated'));
    },


    /**
     * Open NEW Backup modal
     */
    async openNewBackupModal() {
        this.openModal('backup-modal-template', 'Backup Database', (action, modalBody) => {
            if (action === 'save') {
                BackupManager.handleNewBackup(modalBody);
            }
        }, { label: 'Save Backup', action: 'save' });

        // Setup backup modal controls
        setTimeout(async () => {
            const selectUserDataBtn = document.getElementById('backup-select-userdata');
            const selectTargetsBtn  = document.getElementById('backup-select-targets');

            const userDataIds = [
                'backup-settings', 'backup-locations', 'backup-telescopes',
                'backup-sensors', 'backup-filters', 'backup-pinned',
                'backup-todo', 'backup-notes', 'backup-imaging', 'backup-programs'
            ];
            const targetId = 'backup-targets';

            const userDataStoreNames = {
                'backup-settings':   'settings',
                'backup-locations':  'locations',
                'backup-telescopes': 'telescopes',
                'backup-sensors':    'sensors',
                'backup-filters':    'filters',
                'backup-pinned':     'pinned-targets',
                'backup-todo':       'todo-list',
                'backup-notes':      'target-notes',
                'backup-imaging':    'projects-sessions',
                'backup-programs':   'programs'
            };

            const updateFilename = () => {
                const filenameInput = document.getElementById('backup-filename');
                if (!filenameInput) return;

                const base = BackupManagerWeb.fileNameBase();
                const dtg  = TimeUtils.nowDTG();
                const targetsChecked   = document.getElementById(targetId)?.checked;
                const checkedUserData  = userDataIds.filter(id => document.getElementById(id)?.checked);

                if (targetsChecked) {
                    filenameInput.value = `${base}-targets-${dtg}`;
                } else if (checkedUserData.length === 0) {
                    filenameInput.value = '';
                } else if (checkedUserData.length === 1) {
                    const storeName = userDataStoreNames[checkedUserData[0]];
                    filenameInput.value = `${base}-${storeName}-${dtg}`;
                } else if (checkedUserData.length === userDataIds.length) {
                    filenameInput.value = `${base}-userdata-${dtg}`;
                } else {
                    filenameInput.value = `${base}-partial-userdata-${dtg}`;
                }
            };

            if (selectUserDataBtn) {
                selectUserDataBtn.addEventListener('click', () => {
                    // Uncheck and disable targets
                    const targetCb = document.getElementById(targetId);
                    if (targetCb) { targetCb.checked = false; targetCb.disabled = true; }

                    // Check and enable all user data
                    userDataIds.forEach(id => {
                        const cb = document.getElementById(id);
                        if (cb) { cb.checked = true; cb.disabled = false; }
                    });

                    updateFilename();
                    BackupManager.updateBackupSizeEstimates();
                });
            }

            if (selectTargetsBtn) {
                selectTargetsBtn.addEventListener('click', () => {
                    // Uncheck and disable all user data
                    userDataIds.forEach(id => {
                        const cb = document.getElementById(id);
                        if (cb) { cb.checked = false; cb.disabled = true; }
                    });

                    // Check and enable targets
                    const targetCb = document.getElementById(targetId);
                    if (targetCb) { targetCb.checked = true; targetCb.disabled = false; }

                    updateFilename();
                    BackupManager.updateBackupSizeEstimates();
                });
            }

            // Default to Select User Data state on open
            const targetCbInit = document.getElementById(targetId);
            if (targetCbInit) { targetCbInit.checked = false; targetCbInit.disabled = true; }
            userDataIds.forEach(id => {
                const cb = document.getElementById(id);
                if (cb) { cb.checked = true; cb.disabled = false; }
            });

            // Get actual counts and update display
            const counts = await BackupManager.countDataStoreItems();
            BackupManager.updateBackupCounts(counts);

            // Update size estimates initially
            await BackupManager.updateBackupSizeEstimates();

            // Closed, or another dialog opened, while the counts were read (Issue #445)
            if (!document.getElementById(targetId)) return;

            // Set initial filename
            updateFilename();

            // Add change listeners to all checkboxes to update size and filename
            const checkboxes = document.querySelectorAll('#modal-body input[type="checkbox"]');
            checkboxes.forEach(cb => {
                cb.addEventListener('change', () => {
                    updateFilename();
                    BackupManager.updateBackupSizeEstimates();
                });
            });
        }, 0);
    },



    /**
     * Open NEW Restore modal (placeholder for now)
     */
    openNewRestoreModal() {
        this.openModal('restore-picker-template', 'Select Backup File', (action, modalBody) => {
            if (action === 'continue') {
                BackupManager.handleRestoreFileSelected(modalBody);
            }
        }, { label: 'Continue', action: 'continue', disabled: true });

        // Setup file picker
        setTimeout(() => {
            const browseBtn = document.getElementById('restore-browse-btn');
            const fileInput = document.getElementById('restore-file-input');
            const selectedFileDiv = document.getElementById('restore-selected-file');

            if (browseBtn && fileInput) {
                browseBtn.addEventListener('click', () => {
                    fileInput.click();
                });

                fileInput.addEventListener('change', (e) => {
                    const file = e.target.files[0];
                    if (file) {
                        selectedFileDiv.textContent = `Selected: ${file.name} (${BackupManager.formatBytes(file.size)})`;
                        selectedFileDiv.classList.add('chosen');

                        // Store file for later use
                        BackupManager.restoreFile = file;

                        const continueBtn = document.getElementById('modal-save-btn');
                        if (continueBtn) continueBtn.disabled = false;
                    }
                });
            }
        }, 0);
    }

};
