/**
 * seqplan-asteroids-view.js
 * The Sequence Planner's Asteroids card (Issue #531): the asteroids in the
 * field while each target of the plan is imaged, with the Viewfinder's
 * telescope and sensor (see asteroid-check-view.js). The web app shows a
 * note. The last check is kept until the plan or the equipment changes.
 */

const SeqPlanAsteroids = {
    ...AsteroidCheck,
    prefix: 'seq-plan-asteroids',
    _angleSource: 'as in the Viewfinder',
    _outdatedText: 'The plan changed during the check. Check again.',

    /** Wire the card; the web app gets the note in its place */
    init() {
        const desktop = Boolean(window.__TAURI__);
        this._element('desktop').hidden = !desktop;
        this._element('web').hidden = desktop;
        if (!desktop) return;
        this._wire();
        this.render();
    },

    /** The orbits' memory goes with the view; a download goes on */
    destroy() {
        AsteroidOrbits.release();
    },

    /** The plan was drawn or cleared: a check of another plan goes */
    planChanged() {
        if (this.report && this.report.key !== this._key()) this.report = null;
        this.render();
    },

    /** The Viewfinder's telescope and sensor, or null */
    _equipment() {
        return this._equipmentNamed(SettingsManager.getSelectedTelescope(), SettingsManager.getSelectedSensor());
    },

    /** The angle the Viewfinder was last turned to */
    _cameraAngle() {
        return FOVCanvas.dragBoxAngle;
    },

    /** The plan's targets that get subs; null when there's nothing to check */
    _request() {
        const equipment = this._equipment();
        const targets = SeqPlanView.calculatedResults.filter(t => t.exposureCount > 0);
        if (!equipment || targets.length === 0) return null;
        const { location, date } = SeqPlanView.currentSession;
        return { equipment, location, date, targets };
    },

    render() {
        const field = this._element('field');
        if (field) {
            const equipment = this._equipment();
            field.textContent = equipment
                ? `${this._equipmentText(equipment)}, from the Viewfinder`
                : 'choose a telescope and sensor in the Viewfinder first';
        }
        AsteroidCheck.render.call(this);
    },
};
