/**
 * session-asteroids-view.js
 * An imaging session's Asteroids dialog (Issue #531): the asteroids that
 * were in the field, with the session's own telescope, sensor, location and
 * sub length, between the times typed (see asteroid-check-view.js). The web
 * app shows a note. A session's choices and last check are kept until
 * another session's dialog opens.
 */

const SessionAsteroids = {
    ...AsteroidCheck,
    prefix: 'session-asteroids',
    _angleSource: 'the session\'s Rotation',
    session: null,
    _targets: [],           // the project's, to choose from: { name, ra, dec, body }
    _targetName: null,
    _night: null,           // the session's darkness: { duskJD, dawnJD }
    _times: null,           // { start, end } as HH:MM

    /**
     * Open the dialog for a session
     * @param {number} sessionId
     */
    async open(sessionId) {
        const session = await ImagingLogManager.getSession(sessionId);
        const project = await ImagingLogManager.getProject(session.projectId);
        UIManager.openModal('session-asteroids-template', `Asteroids: ${project.name}, ${TimeUtils.formatDisplayDate(session.date)}`, null);
        const desktop = Boolean(window.__TAURI__);
        this._element('desktop').hidden = !desktop;
        this._element('web').hidden = desktop;
        if (!desktop) return;

        const location = DataManager.getLocation(session.location);
        const records = project.targetDesignations.map(name => DataManager.getTarget(name)).filter(Boolean);
        // A minor planet needs its orbit to be placed (Issue #462 step 2)
        await MinorPlanetOrbits.refresh(records);
        if (!this._element('report')) return;

        if (session.id !== this.session?.id) Object.assign(this, { typedLimit: null, _targetName: null, _times: null });
        this.session = session;
        this._targets = records.flatMap(record => {
            const position = MinorPlanetOrbits.positionOf(record, location);
            return position ? [{ name: record.object, ...position, body: hasFixedPosition(record) ? null : record }] : [];
        });
        if (!this._targets.some(t => t.name === this._targetName)) this._targetName = this._targets[0]?.name ?? null;
        this._night = location ? SeqPlanCalculations.calculateSessionTiming(session.date, location) : null;
        this._times ??= this._night && this._defaultTimes(session, location);
        this._wireChoices();
        this._wire();
        this._choicesChanged();
    },

    /** Dusk, and the time the session's exposures take from it, to dawn at most */
    _defaultTimes({ numExposures, subLength }, location) {
        const { duskJD, dawnJD } = this._night;
        const takenDays = numExposures * subLength / 86400;
        const endJD = takenDays > 0 ? Math.min(duskJD + takenDays, dawnJD) : dawnJD;
        const time = jd => TimeUtils.formatLocalTime(jdToDate(jd), location);
        return { start: time(duskJD), end: time(endJD) };
    },

    _wireChoices() {
        const menu = this._element('target-menu');
        menu.replaceChildren(...this._targets.map(({ name }) => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.classList.toggle('selected', name === this._targetName);
            item.dataset.value = name;
            item.textContent = name;
            return item;
        }));
        const label = this._element('target-label');
        label.textContent = this._targetName ?? 'None';
        Dropdown.wire(this._element('target-dropdown'), {
            label,
            markSelected: true,
            onSelect: item => {
                this._targetName = item.dataset.value;
                this._choicesChanged();
            }
        });
        for (const which of ['start', 'end']) {
            const input = this._element(which);
            input.value = this._times?.[which] ?? '';
            TimeInput.attach(input);
            input.addEventListener('input', () => {
                this._times = { ...this._times, [which]: TimeInput.value(input) };
                this._choicesChanged();
            });
        }
    },

    /** A check of other choices goes */
    _choicesChanged() {
        if (this.report && this.report.key !== this._key()) this.report = null;
        this.render();
    },

    /** The times typed as { startJD, endJD }, or null when they aren't a stretch of the night */
    _stretch(location) {
        if (!this._night || !this._times?.start || !this._times.end) return null;
        // As a planned start may be before dusk, the last sub may be after dawn
        const latestJD = this._night.dawnJD + APP_CONFIG.SEQ_PLAN_MAX_EARLY_START_MINUTES / 1440;
        const [startJD, endJD] = [this._times.start, this._times.end].map(time =>
            SeqPlanCalculations.resolveCustomStartJD(time, this._night.duskJD, latestJD, location));
        return startJD !== null && endJD > startJD ? { startJD, endJD } : null;
    },

    /** What's missing for a check, in words, or null */
    _missing() {
        const { session } = this;
        const location = DataManager.getLocation(session.location);
        if (!location) return `The session's location, ${session.location}, is no longer in Locations.`;
        if (!this._equipmentNamed(session.telescope, session.sensor)) {
            return 'The check needs the session\'s telescope and sensor. Choose them in the session, from those in Equipment.';
        }
        if (!(session.subLength > 0)) return 'The check needs the session\'s sub length.';
        if (!this._targetName) return 'None of the project\'s targets has a known position.';
        if (!this._night) return 'The sun didn\'t set that night.';
        if (!this._stretch(location)) {
            const [from, to] = [this._night.duskJD, this._night.dawnJD].map(jd => TimeUtils.formatLocalTime(jdToDate(jd), location));
            return `Type when the first sub started and the last one ended, as 24-hour times. That night was dark from ${from} to ${to}.`;
        }
        return null;
    },

    /** The session's Rotation, the plate solver's angle, which the Viewfinder's is too */
    _cameraAngle() {
        return this.session.rotation ?? null;
    },

    /** The chosen target between the times; null when something is missing */
    _request() {
        const { session } = this;
        if (this._missing()) return null;
        const location = DataManager.getLocation(session.location);
        const { startJD, endJD } = this._stretch(location);
        return {
            equipment: this._equipmentNamed(session.telescope, session.sensor),
            location,
            date: session.date,
            targets: [{
                ...this._targets.find(t => t.name === this._targetName),
                imagingStartJD: startJD,
                imagingEndJD: endJD,
                exposureTime: session.subLength,
            }],
        };
    },

    /** The orbits' memory goes after each check: nothing says when a dialog closes */
    async check() {
        await AsteroidCheck.check.call(this);
        AsteroidOrbits.release();
    },

    async _show(targetIndex, asteroidIndex) {
        UIManager.closeModal();
        await AsteroidCheck._show.call(this, targetIndex, asteroidIndex);
    },

    async _makeCurrent(targetIndex, asteroidIndex) {
        UIManager.closeModal();
        await AsteroidCheck._makeCurrent.call(this, targetIndex, asteroidIndex);
    },

    render() {
        const missing = this._element('missing');
        if (missing) missing.textContent = this._missing() ?? '';
        AsteroidCheck.render.call(this);
    },
};
