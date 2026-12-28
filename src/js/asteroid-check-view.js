/**
 * asteroid-check-view.js
 * The asteroid check (Issue #531) as the Sequence Planner's Asteroids card
 * (seqplan-asteroids-view.js) and an imaging session's dialog
 * (session-asteroids-view.js) share it: the search of each target's time,
 * the magnitude limit box, the report, whose names open the Viewfinder on
 * the asteroid, and the download of the orbits. The search is of a circle
 * over the frame's corners, so it holds at any rotation; In frame is worked
 * out from it for the camera angle, each time the report is drawn. The
 * session's check asks JPL for an old night's orbits (Issue #549; _source()).
 * Desktop only.
 *
 * Each of the two is a copy of AsteroidCheck with its own `prefix`, the
 * start of its elements' IDs (-limit, -btn, -status, -report), _request(),
 * what to check, _cameraAngle(), the frame's rotation in degrees or null when
 * it isn't known, and _angleSource, where that comes from.
 */

const AsteroidCheck = {
    // The last check: { key, equipment, location, date, targets: [{ target,
    // limit, center, found }], epochJD, epochFar, downloadedAt, newerEpoch, problem,
    // nightOrbits (JPL's for the night, Issue #549), nightProblem }
    report: null,
    // The magnitude limit typed, for every target; null for the one worked out
    typedLimit: null,
    _needsOrbits: false,    // a check found no orbits saved
    _checking: false,
    _wait: null,            // what a check waits for, when it's JPL: { text, share (0 to 1, null if unknown) }
    _outdated: false,       // what the last check was asked changed while it ran

    _element(name) {
        return document.getElementById(`${this.prefix}-${name}`);
    },

    /** Wire the limit, the button and the report */
    _wire() {
        const { MIN, MAX } = APP_CONFIG.ASTEROID_LIMIT_RANGE;
        const input = this._element('limit');
        input.min = MIN;
        input.max = MAX;
        input.value = this.typedLimit ?? '';
        input.addEventListener('change', () => {
            const typed = parseFloat(input.value);
            this.typedLimit = Number.isFinite(typed) ? Math.min(MAX, Math.max(MIN, typed)) : null;
            input.value = this.typedLimit ?? '';
            if (this.report) this.check();
        });
        this._element('btn').addEventListener('click', () => this.check());
        this._element('report').addEventListener('click', (e) => {
            const action = e.target.closest('[data-action]');
            if (action?.dataset.action === 'download-asteroids') this.download();
            const picked = [Number(action?.dataset.target), Number(action?.dataset.asteroid)];
            if (action?.dataset.action === 'show-asteroid') {
                e.preventDefault();
                this._show(...picked);
            }
            if (action?.dataset.action === 'make-current-asteroid') this._makeCurrent(...picked);
        });
        this._followDownload();
    },

    /** A download the other check started: its progress shows here too */
    async _followDownload() {
        if (!AsteroidOrbits.downloading()) return;
        try {
            await AsteroidOrbits.download(() => this._renderStatus());
            this._needsOrbits = false;
        } catch (e) {
            console.warn('AsteroidCheck: the download failed, as its own check reports:', e);
        }
        this.render();
    },

    /**
     * A telescope and sensor by name: { telescopeName, sensorName,
     * telescope, sensor }, or null when either isn't in Equipment
     */
    _equipmentNamed(telescopeName, sensorName) {
        const telescope = DataManager.getImagingTelescopes()[telescopeName];
        const sensor = DataManager.getImagingSensors()[sensorName];
        return telescope && sensor ? { telescopeName, sensorName, telescope, sensor } : null;
    },

    _equipmentText({ telescopeName, sensorName }) {
        return `${telescopeName} with ${sensorName}`;
    },

    /** What a check depends on, to tell when the last one is out of date */
    _key() {
        const request = this._request();
        return request && JSON.stringify([
            request.location, request.equipment,
            request.targets.map(t => [t.name, t.imagingStartJD, t.imagingEndJD, t.exposureTime]),
        ]);
    },

    /** Search each target's time for asteroids in the field */
    async check() {
        const request = this._request();
        if (this._checking || !request) return;
        const { equipment, location, date, targets: turns } = request;
        this._checking = true;
        this._needsOrbits = false;
        this._outdated = false;
        this.report = null;
        this.render();
        const key = this._key();
        try {
            await this._repaint();
            const loaded = await AsteroidOrbits.load();
            if (!loaded) {
                this._needsOrbits = true;
                return;
            }
            const fields = turns.map(target => this._fieldOf(target, equipment, location));
            const { orbits, table, nightOrbits, nightProblem } = await this._source(loaded, turns, fields, key);
            const targets = [];
            for (const [n, target] of turns.entries()) {
                await this._repaint();
                // What was asked may have changed meanwhile (Issue #544)
                if (key !== this._key()) {
                    this._outdated = true;
                    return;
                }
                targets.push(this._checkTarget(target, fields[n], orbits, table, location));
            }
            const report = {
                key, equipment, location, date, targets, nightOrbits, nightProblem,
                epochJD: orbits.epochJD,
                epochFar: !nightOrbits && this._epochFar(orbits.epochJD, turns[0].imagingStartJD),
                downloadedAt: orbits.downloadedAt,
                newerEpoch: nightOrbits ? null : AsteroidOrbits.newerEpoch(orbits),
                problem: null,
            };
            this.report = report;
            if (nightOrbits) return;
            AsteroidOrbits.checkForNewer(orbits).then(problem => {
                report.problem = problem;
                report.newerEpoch = AsteroidOrbits.newerEpoch(orbits);
                this.render();
            });
        } catch (e) {
            console.error('AsteroidCheck: the check failed:', e);
            UIManager.showToast(`The asteroid check failed: ${e.message ?? e}`, 'error', APP_CONFIG.TOAST_LONG_DURATION_MS);
        } finally {
            this._checking = false;
            this._wait = null;
            this.render();
        }
    },

    /**
     * The orbits a check searches: the saved ones
     * @param {Object} saved - { orbits, table }
     * @returns {Object} { orbits, table, nightOrbits, nightProblem }
     */
    async _source(saved) {
        return { ...saved, nightOrbits: false, nightProblem: null };
    },

    /**
     * What a target's check looks at
     * @param {Object} target - { name, ra, dec, imagingStartJD,
     *   imagingEndJD, exposureTime, body }: ra a moving target's track, body
     *   its catalogue record, null for a fixed one
     * @returns {Object} { ra, dec, radiusDeg, limit (magnitude) }
     */
    _fieldOf(target, { telescope, sensor }, location) {
        const { imagingStartJD: startJD, imagingEndJD: endJD } = target;
        // A planet's or minor planet's field is where it is halfway through
        const { ra, dec } = positionAt(target.ra, target.dec, (startJD + endJD) / 2);
        const limit = this.typedLimit ?? getMagnitudeLimit({
            apertureMm: telescope.aperture,
            arcsecPerPixel: FOVCalculations.plateScale(telescope, sensor),
            exposureS: target.exposureTime,
            skyMag: getDarkestSkyMag(ra, dec, startJD, endJD, location),
        }) - APP_CONFIG.ASTEROID_LIMIT_EYE_MARGIN_MAG;
        return { ra, dec, radiusDeg: FOVCalculations.getCornerRadiusDegrees(telescope, sensor), limit };
    },

    /**
     * One target's asteroids
     * @param {Object} target - as in _fieldOf
     * @param {Object} field - _fieldOf's
     * @returns {Object} { target, limit (magnitude), center (the frame's,
     *   { ra, dec }), found }
     */
    _checkTarget(target, { ra, dec, radiusDeg, limit }, orbits, table, location) {
        const { imagingStartJD: startJD, imagingEndJD: endJD } = target;
        const own = target.body && MinorPlanetOrbits.needsOrbit(target.body)
            ? MinorPlanetOrbits.designation(target.body) : null;
        const found = findAsteroidsInField(orbits, table, { ra, dec, radiusDeg }, startJD, endJD, location, limit)
            .map(asteroid => ({
                ...asteroid,
                name: orbits.name(asteroid.index),
                brieflySeenJD: orbits.brieflySeen?.[asteroid.index] ?? null,
                allTime: asteroid.fromJD === startJD && asteroid.toJD === endJD,
            }))
            // Not the minor planet being imaged
            .filter(({ name }) => own === null || MinorPlanetOrbits.asteroidNumber(name) !== own);
        return { target, limit, center: { ra, dec }, found };
    },

    /** Whether a night is too far from an epoch for good positions */
    _epochFar(epochJD, nightJD) {
        return Math.abs(nightJD - epochJD) / APP_CONFIG.DAYS_PER_MONTH > APP_CONFIG.MINOR_PLANET_EPOCH_WARN_MONTHS;
    },

    /** Let the page show where the work has got to */
    _repaint() {
        return new Promise(resolve => setTimeout(resolve, APP_CONFIG.CLOSE_PASS_YIELD_MS));
    },

    /** Download the orbits, then check if the check is still on the screen */
    async download() {
        if (AsteroidOrbits.downloading()) return;
        try {
            const done = AsteroidOrbits.download(() => this._renderStatus());
            this.render();
            await done;
            this._needsOrbits = false;
            UIManager.showToast('Asteroid orbits downloaded', 'success');
            if (this._element('report')) await this.check();
        } catch (e) {
            console.error('AsteroidCheck: the download failed:', e);
            UIManager.showToast(`The asteroid orbits couldn't be downloaded from JPL: ${e.message ?? e}`, 'error', APP_CONFIG.TOAST_LONG_DURATION_MS);
        } finally {
            this.render();
        }
    },

    /** Give the Viewfinder the telescope and sensor of the check */
    async _useEquipment() {
        const { equipment } = this.report;
        const { telescopeName, sensorName } = equipment;
        if (telescopeName !== SettingsManager.getSelectedTelescope() || sensorName !== SettingsManager.getSelectedSensor()) {
            await SettingsManager.setSelectedTelescope(telescopeName);
            await SettingsManager.setSelectedSensor(sensorName);
            UIManager.showToast(`The Viewfinder is set to ${this._equipmentText(equipment)}`, 'info');
        }
    },

    /** Open the Viewfinder on the target with the asteroid's track over it */
    async _show(targetIndex, asteroidIndex) {
        const { location, date, targets } = this.report;
        const { target, found } = targets[targetIndex];
        await this._useEquipment();
        FOVView.openOnAsteroid(DataManager.getTarget(target.name) ?? { object: target.name, ra: target.ra, dec: target.dec },
            { date, location, middleJD: (target.imagingStartJD + target.imagingEndJD) / 2, cameraAngleDeg: this._cameraAngle() ?? 0 },
            found[asteroidIndex]);
    },

    /**
     * Make the asteroid the current target, and open the Viewfinder on it
     * halfway through the target's time, to follow it through the nights
     * (Issue #532)
     */
    async _makeCurrent(targetIndex, asteroidIndex) {
        const { date, targets } = this.report;
        const { target, found } = targets[targetIndex];
        await this._useEquipment();
        FOVView.openOnPass(MinorPlanetOrbits.targetForAsteroid(found[asteroidIndex]), date,
            (target.imagingStartJD + target.imagingEndJD) / 2, this._cameraAngle() ?? 0);
    },

    /**
     * A target's asteroids as the list shows them: with how each crosses the
     * frame at the camera angle, those in it first, the brightest first
     * among them and among the rest. With no angle, brightest first
     * @returns {Object[]} { asteroid, index (in found), passage or null }
     */
    _rows({ center, found }, { equipment, location }) {
        const angle = this._cameraAngle();
        const rows = found.map((asteroid, index) => ({ asteroid, index, passage: null }));
        if (angle === null) return rows;
        const fovData = FOVCalculations.calculateFOV(equipment.telescope, equipment.sensor);
        const frameCenter = { raDeg: center.ra * 15, decDeg: center.dec };
        for (const row of rows) {
            const { elements, fromJD, toJD, allTime } = row.asteroid;
            const place = getMinorPlanetTrack(elements, location);
            const steps = Math.max(1, Math.ceil((toJD - fromJD) * 1440 / APP_CONFIG.ASTEROID_TRACK_STEP_MINUTES));
            const track = Array.from({ length: steps + 1 }, (_, n) => place(fromJD + (toJD - fromJD) * n / steps));
            row.passage = FOVCalculations.getFramePassage(frameCenter, track, angle, fovData);
            // In the circle for part of the time is in the frame for part at most
            if (row.passage.inFrame === 'all' && !allTime) row.passage.inFrame = 'part';
        }
        return rows.sort((a, b) => (a.passage.inFrame === 'none') - (b.passage.inFrame === 'none'));
    },

    /** The In frame column's text */
    _inFrameText(passage) {
        if (!passage) return '—';
        if (passage.inFrame === 'all') return 'Yes';
        if (passage.inFrame === 'part') return 'Part of the time';
        const arcmin = Math.round(passage.outsideArcmin);
        return arcmin < 1 ? 'Outside by less than 1′' : `Outside by ${arcmin}′`;
    },

    /** Which frame the In frame column is for */
    _frameText() {
        const angle = this._cameraAngle();
        return angle === null
            ? 'In frame isn\'t worked out: the session has no Rotation (°), so its frame\'s angle isn\'t known.'
            : `In frame is for the camera at ${Number(angle.toFixed(1))}°, ${this._angleSource}, centered on the target.`;
    },

    /**
     * Why an asteroid's position is doubtful, or null. Nearly every orbit has
     * the report's epoch, which has its own warning under the list. JPL
     * leaves an unnumbered asteroid's at the year it was seen when it was
     * seen too briefly for a good orbit (Issue #543); its orbit for the
     * night comes from that one, so it says when that was (Issue #549)
     */
    _doubtText({ name, elements, approximate, brieflySeenJD }, { epochFar, targets }) {
        if (brieflySeenJD && this._epochFar(brieflySeenJD, targets[0].target.imagingStartJD)) {
            return `Seen only briefly in ${jdToDate(brieflySeenJD).getUTCFullYear()}: it probably isn't here`;
        }
        if (!epochFar && this._epochFar(elements.epochJD, targets[0].target.imagingStartJD)) {
            const year = jdToDate(elements.epochJD).getUTCFullYear();
            return MinorPlanetOrbits.asteroidNumber(name) === null
                ? `Seen only briefly in ${year}: it probably isn't here`
                : `Its orbit is from ${year}: its position is approximate`;
        }
        return approximate ? 'Close to the Earth: its position is approximate' : null;
    },

    render() {
        const container = this._element('report');
        if (!container || !window.__TAURI__) return;
        const button = this._element('btn');
        button.disabled = this._checking || AsteroidOrbits.downloading() || !this._request();
        button.textContent = this._checking ? 'Checking…' : 'Check for asteroids';
        // One limit for every target of a check (Issue #544)
        this._element('limit').disabled = this._checking;
        container.innerHTML = this.report ? this._reportHtml(this.report)
            : this._needsOrbits ? this._downloadHtml()
                : this._outdated ? `<p>${this._outdatedText}</p>` : '';
        this._renderStatus();
    },

    _renderStatus() {
        const status = this._element('status');
        if (!status) return;
        const progress = this._element('progress');
        progress.hidden = !this._checking;
        if (this._checking) {
            const share = this._wait?.share ?? null;
            const bar = progress.firstElementChild;
            bar.classList.toggle('asteroid-check-bar-moving', share === null);
            bar.style.width = share === null ? '' : `${share * 100}%`;
            status.textContent = this._wait?.text ?? 'Searching the saved orbits…';
            return;
        }
        status.textContent = AsteroidOrbits.downloading()
            ? `Downloading asteroid orbits from JPL: ${AsteroidOrbits.receivedMB()} of about ${APP_CONFIG.ASTEROID_DOWNLOAD_MB} MB. You can go on working.`
            : '';
    },

    _downloadHtml() {
        if (AsteroidOrbits.downloading()) return '';
        return `
            <p>The check needs the orbits of about 700,000 asteroids, from JPL: a download of about
                ${APP_CONFIG.ASTEROID_DOWNLOAD_MB} MB that takes a few minutes. After that it works offline.</p>
            <button type="button" class="btn btn-primary" data-action="download-asteroids">Download orbits</button>`;
    },

    _reportHtml(report) {
        const escape = HtmlUtils.escapeHtml;
        const localTime = jd => TimeUtils.formatLocalTime(jdToDate(jd), report.location);
        const targets = report.targets.map((checked, targetIndex) => {
            const { target, limit, found } = checked;
            const { imagingStartJD: startJD, imagingEndJD: endJD } = target;
            const heading = `<h4 class="asteroid-check-target">${escape(target.name)}
                <span>${localTime(startJD)} – ${localTime(endJD)}, ${target.exposureTime}s subs, to magnitude ${limit.toFixed(1)}</span></h4>`;
            if (found.length === 0) return `${heading}<p>No asteroids in the field.</p>`;
            const rows = this._rows(checked, report).map(({ asteroid, index, passage }) => {
                const doubt = this._doubtText(asteroid, report);
                return `
                <tr>
                    <td><a href="#" class="block-link" data-action="show-asteroid" data-target="${targetIndex}" data-asteroid="${index}"
                        title="Show its track in the Viewfinder, over ${escape(target.name)}">${escape(asteroid.name)}</a>${doubt
        ? ` <span class="seq-plan-constraint-warning" title="${escape(doubt)}">⚠︎</span>` : ''}
                        <button type="button" class="btn btn-secondary btn-sm" data-action="make-current-asteroid" data-target="${targetIndex}" data-asteroid="${index}"
                            title="Follow it through the nights in the Viewfinder">Make current target</button></td>
                    <td>${asteroid.magnitude.toFixed(1)}</td>
                    <td>${asteroid.arcsecPerHour.toFixed(0)}″ an hour</td>
                    <td>${this._inFrameText(passage)}</td>
                    <td>${(asteroid.closestDeg * 60).toFixed(0)}′</td>
                    <td>${asteroid.allTime
        ? 'All the time' : `${localTime(asteroid.fromJD)} – ${localTime(asteroid.toJD)}`}</td>
                </tr>`;
            }).join('');
            return `${heading}
            <table class="session-table asteroid-check-table">
                <thead><tr><th>Asteroid</th><th>Magnitude</th><th>Speed</th><th>In frame</th><th>From center</th><th>In the field</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>`;
        }).join('');
        const frame = report.targets.some(({ found }) => found.length > 0) ? `<p>${escape(this._frameText())}</p>` : '';
        return frame + targets + this._orbitsHtml(report);
    },

    /** How far off the saved orbits are likely to be on a night, in words */
    _driftText(epochJD, nightJD) {
        const years = Math.abs(nightJD - epochJD) / (12 * APP_CONFIG.DAYS_PER_MONTH);
        const drift = APP_CONFIG.ASTEROID_DRIFT.reduce((best, entry) =>
            Math.abs(entry.YEARS - years) < Math.abs(best.YEARS - years) ? entry : best);
        const away = years < 1.5 ? `${Math.round(years * 12)} months` : `about ${Math.round(years)} years`;
        return `⚠ This night is ${away} from the epoch: positions are typically about ${drift.TYPICAL} off, and a few ${drift.WORST} or more.`;
    },

    /** The orbits' epoch and age, with what's wrong with them and Update */
    _orbitsHtml({ epochJD, epochFar, downloadedAt, newerEpoch, problem, nightOrbits, nightProblem, targets }) {
        if (nightOrbits) {
            return '<div class="asteroid-check-orbits"><p>The asteroids and their orbits are JPL\'s for this night.</p></div>';
        }
        const day = jd => TimeUtils.formatDisplayDate(jdToDate(jd).toISOString().slice(0, 10));
        // A moment, so the computer's own date (Issue #545); the epochs are dates in themselves
        const downloaded = TimeUtils.formatDisplayDate(TimeUtils.formatDateForInput(new Date(downloadedAt)));
        const lines = nightProblem
            ? [`⚠ JPL couldn't be asked which asteroids were there that night (${nightProblem}), so the saved orbits were searched. Check again later for a better list.`]
            : [];
        lines.push(`Orbits from JPL, epoch ${day(epochJD)}, downloaded ${downloaded}.`);
        if (epochFar) {
            lines.push(this._driftText(epochJD, targets[0].target.imagingStartJD));
        }
        if (problem) lines.push('JPL couldn\'t be asked whether newer orbits are out.');
        const update = newerEpoch && !AsteroidOrbits.downloading()
            ? `<p>Newer asteroid orbits are available (epoch ${day(newerEpoch)}).
                <button type="button" class="btn btn-secondary btn-sm" data-action="download-asteroids">Update</button></p>` : '';
        return `<div class="asteroid-check-orbits">${lines.map(line => `<p>${HtmlUtils.escapeHtml(line)}</p>`).join('')}${update}</div>`;
    },
};
