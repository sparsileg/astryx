/**
 * log-analysis-view.js
 * Session Log Analysis view — ASIAir Autorun + PHD2 guide log parsing and
 * the Combined Report. Extracted from utilities-view.js into its own
 * sidebar view (Issue #254).
 */

const LogAnalysisView = {
    _asiairParsed: null,
    _phd2Parsed: null,
    _learned: null,
    _learnedRows: [],
    _dropZone: null,
    _unlistenDragDrop: null,

    /**
     * Initialize the view
     */
    init() {
        this._initLogPicker();
        this.initGuideSettingInputs();
        this._initLearned();
        if (window.__TAURI__) {
            this._initTauriDragDrop();
        } else {
            this._initWebDragDrop();
        }
    },

    /**
     * One picker for both logs: a drop box and a Browse button (which opens
     * the hidden file input). Each file's first line says which log it is,
     * so they can come together or one at a time, in either order.
     */
    _initLogPicker() {
        const input = document.getElementById('log-file');
        const browse = document.getElementById('log-browse');
        this._dropZone = document.getElementById('log-drop');
        if (!input || !browse || !this._dropZone) return;
        browse.addEventListener('click', () => input.click());
        input.addEventListener('change', () => {
            this._loadFiles([...input.files]);
            // Lets the same file be chosen again
            input.value = '';
        });
    },

    async _loadFiles(files) {
        const logs = [];
        for (const file of files) {
            if (this._isLogFileName(file.name)) logs.push({ fileName: file.name, text: await file.text() });
        }
        this._loadLogs(logs);
    },

    _isLogFileName(fileName) {
        if (fileName.toLowerCase().endsWith('.txt')) return true;
        UIManager.showToast(`${fileName} isn't a log file: logs are .txt files`, 'warning');
        return false;
    },

    /**
     * Sorts each {fileName, text} into the Session Log or the PHD2 Guide
     * Log by its first line, then redraws the report once for them all. A
     * log replaces the one of its kind already loaded.
     */
    async _loadLogs(logs) {
        let loaded = false;
        for (const { fileName, text } of logs) {
            // A log the parser can't handle is named, and the other still
            // loads (Issue #408)
            let log;
            try {
                log = await LogAnalysisManager.parseLog(text);
            } catch (e) {
                console.error(`Parsing ${fileName} failed:`, e);
                UIManager.showToast(`Couldn't read ${fileName}: ${e.message ?? e}`, 'error');
                continue;
            }
            if (log?.kind === 'session') {
                this._asiairParsed = log.parsed;
                document.getElementById('session-log-name').textContent = fileName;
                // Deliberate, explicit update — parse() itself performs no
                // writes (ELR.p1-4). Opening a log via this picker is treated
                // as a deliberate refresh of planning values, not a pure read.
                this._learned = await AsiairLogParser.updateLearnedValues(log.parsed);
                if (this._learned.alreadyLearned) {
                    UIManager.showToast('This Session Log has already updated the stored sub gap and dither values, so they were not changed again', 'warning', APP_CONFIG.TOAST_LONG_DURATION_MS);
                }
            } else if (log?.kind === 'guide') {
                this._phd2Parsed = log.parsed;
                document.getElementById('phd2-log-name').textContent = fileName;
            } else {
                UIManager.showToast(`${fileName} isn't an ASIAir Autorun log or a PHD2 guide log`, 'warning');
                continue;
            }
            loaded = true;
        }
        if (!loaded) return;
        await this._tryRenderCombinedReport();
        if (!LogAnalysisManager.logsFromSameNight(this._asiairParsed, this._phd2Parsed)) {
            UIManager.showToast('The PHD2 Guide Log doesn\'t overlap the Session Log in time, so they may be from different nights', 'warning', APP_CONFIG.TOAST_LONG_DURATION_MS);
        }
    },

    _highlightDropZone(on) {
        this._dropZone?.classList.toggle('log-drop-active', on);
    },

    // Whether a window position is over the drop box
    _isOverDropZone(x, y) {
        const el = document.elementFromPoint(x, y);
        return el != null && this._dropZone != null && this._dropZone.contains(el);
    },

    /**
     * Web: the browser's own drag and drop. A drop that misses the box is
     * ignored rather than letting the browser open the file in place of
     * the app.
     */
    _initWebDragDrop() {
        const card = document.getElementById('log-analysis-card');
        if (!card) return;
        card.addEventListener('dragover', (e) => {
            e.preventDefault();
            this._highlightDropZone(this._isOverDropZone(e.clientX, e.clientY));
        });
        card.addEventListener('dragleave', (e) => {
            if (!card.contains(e.relatedTarget)) this._highlightDropZone(false);
        });
        card.addEventListener('drop', (e) => {
            e.preventDefault();
            this._highlightDropZone(false);
            if (this._isOverDropZone(e.clientX, e.clientY)) this._loadFiles([...e.dataTransfer.files]);
        });
    },

    /**
     * Desktop: Tauri takes file drops itself and never passes them to the
     * page, so listen for its drag-drop events instead. A drop gives the
     * files' paths, which Tauri then allows the fs plugin to read. Positions
     * arrive in physical pixels.
     */
    async _initTauriDragDrop() {
        this._removeTauriDragDrop();
        const toCss = (p) => ({ x: p.x / window.devicePixelRatio, y: p.y / window.devicePixelRatio });
        const unlisten = await window.__TAURI__.webview.getCurrentWebview().onDragDropEvent(async (event) => {
            const { type, position, paths } = event.payload;
            if (type === 'leave') {
                this._highlightDropZone(false);
                return;
            }
            const { x, y } = toCss(position);
            const over = this._isOverDropZone(x, y);
            if (type !== 'drop') {
                this._highlightDropZone(over);
                return;
            }
            this._highlightDropZone(false);
            if (!over || !paths) return;
            const logs = [];
            for (const path of paths) {
                const fileName = path.split(/[\\/]/).pop();
                if (!this._isLogFileName(fileName)) continue;
                try {
                    logs.push({ fileName, text: await window.__TAURI__.fs.readTextFile(path) });
                } catch (e) {
                    UIManager.showToast(`Couldn't read ${fileName}: ${e}`, 'error');
                }
            }
            this._loadLogs(logs);
        });
        // The view may have been left while the listener was being set up
        if (this._dropZone == null) {
            unlisten();
            return;
        }
        this._unlistenDragDrop = unlisten;
    },

    _removeTauriDragDrop() {
        if (this._unlistenDragDrop) {
            this._unlistenDragDrop();
            this._unlistenDragDrop = null;
        }
    },

    /**
     * Guide Stability and settle time inputs. Neither log records them;
     * the last values are remembered, and a change redraws the combined
     * report so it judges the night against the settings actually used.
     */
    initGuideSettingInputs() {
        const inputs = [
            { id: 'log-guide-stability', get: () => SettingsManager.getGuideStabilityArcsec(), set: (v) => SettingsManager.setGuideStabilityArcsec(v) },
            { id: 'log-guide-settle-time', get: () => SettingsManager.getGuideSettleTimeS(), set: (v) => SettingsManager.setGuideSettleTimeS(v) },
        ];
        for (const { id, get, set } of inputs) {
            const input = document.getElementById(id);
            if (!input) continue;
            input.value = get();
            input.addEventListener('change', async () => {
                const value = parseFloat(input.value);
                if (!Number.isFinite(value) || value <= 0) {
                    input.value = get();
                    return;
                }
                await set(value);
                this._tryRenderCombinedReport();
            });
        }
    },

    /**
     * Learned from your nights (Issue #466): a collapsed section listing
     * what Log Analysis has learned, with resets. A finding that quotes a
     * learned median links to it.
     */
    _initLearned() {
        const toggle = document.getElementById('log-learned-toggle');
        const body = document.getElementById('log-learned-body');
        if (!toggle || !body) return;
        toggle.addEventListener('click', () => this._setLearnedOpen(toggle.getAttribute('aria-expanded') !== 'true'));
        body.addEventListener('click', (e) => {
            const button = e.target.closest('[data-learned-reset]');
            if (button) this._resetLearned(button.dataset.learnedReset);
        });
        document.getElementById('session-analysis-accordions')?.addEventListener('click', (e) => {
            if (e.target.closest('.log-learned-link')) this.showLearned();
        });
    },

    _setLearnedOpen(open) {
        const toggle = document.getElementById('log-learned-toggle');
        toggle.setAttribute('aria-expanded', String(open));
        toggle.closest('.log-learned-card').classList.toggle('open', open);
        document.getElementById('log-learned-body').hidden = !open;
        if (open) this._renderLearned();
    },

    /** Opens Learned from your nights and brings it into view */
    showLearned() {
        this._setLearnedOpen(true);
        const toggle = document.getElementById('log-learned-toggle');
        toggle.scrollIntoView({ behavior: 'smooth', block: 'start' });
        toggle.focus({ preventScroll: true });
    },

    _renderLearned() {
        const body = document.getElementById('log-learned-body');
        if (!body) return;
        const summary = LogAnalysisManager.learnedSummary();
        this._learnedRows = LogAnalysisManager.learnedRows(summary);
        this._calibrationRows = LogAnalysisManager.learnedCalibrationRows(summary);
        body.innerHTML = this._learnedHtml(this._learnedRows, summary, LogAnalysisManager.learnedTimingRows(summary), this._calibrationRows);
    },

    // The section's tables: rows are LogAnalysisManager.learnedRows(), whose
    // telescope and sensor names are the user's own, then timingRows,
    // learnedTimingRows() (Issue #466), then calibrationRows,
    // learnedCalibrationRows(), whose camera names are the logs' (Issue #508)
    _learnedHtml(rows, summary, timingRows, calibrationRows) {
        const esc = HtmlUtils.escapeHtml;
        const anything = summary.guiding.nights > 0 || summary.rigs.length > 0 || timingRows.some(row => row.nights > 0) || calibrationRows.length > 0;
        const calibrationTableRows = calibrationRows.map((row, i) => `
            <tr>
                <td>${esc(row.label)}</td>
                <td>${row.nights}</td>
                <td>${esc(row.step)}</td>
                <td>${esc(row.newest)}</td>
                <td class="${row.inUse ? 'log-learned-in-use' : 'log-learned-pending'}">${esc(row.status)}</td>
                <td><button type="button" class="btn btn-secondary btn-sm" data-learned-reset="calibration-${i}">Reset</button></td>
            </tr>`).join('');
        const timingTableRows = timingRows.map(row => `
            <tr>
                <td>${esc(row.label)}</td>
                <td>${row.nights}</td>
                <td>${esc(row.value)}</td>
                <td>${esc(row.newest)}</td>
                <td class="${row.inUse ? 'log-learned-in-use' : 'log-learned-pending'}">${esc(row.status)}</td>
                <td>${row.nights > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-learned-reset="${row.timing}">Reset</button>` : ''}</td>
            </tr>`).join('');
        const tableRows = rows.map((row, i) => `
            <tr>
                <td>${esc(row.label)}</td>
                <td>${row.nights}</td>
                <td>${esc(row.af)}</td>
                <td>${esc(row.guiding)}</td>
                <td>${esc(row.newest)}</td>
                <td class="${row.inUse ? 'log-learned-in-use' : 'log-learned-pending'}">${esc(row.status)}</td>
                <td>${row.nights > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-learned-reset="${i}">Reset</button>` : ''}</td>
            </tr>`).join('');
        return `
            <p class="log-learned-note">Each Session Log you load teaches Astryx your own guiding and autofocus figures, once its night has an Imaging Log session with a telescope and sensor. Guiding is kept in imaging pixels, so one median fits every rig; autofocus is kept per telescope and sensor. ${esc(LogAnalysisManager.learnedReferenceText(summary))}</p>
            <table class="session-table log-learned-table">
                <thead><tr><th>Learned for</th><th>Nights</th><th>Median AF</th><th>Median Guiding RMS</th><th>Newest Night</th><th>Status</th><th></th></tr></thead>
                <tbody>${tableRows}</tbody>
            </table>
            <p class="log-learned-note">The Sequence Planner's timings, the average of your 20 most recent nights, used from the first:</p>
            <table class="session-table log-learned-table">
                <thead><tr><th>Learned for</th><th>Nights</th><th>Average</th><th>Newest Night</th><th>Status</th><th></th></tr></thead>
                <tbody>${timingTableRows}</tbody>
            </table>
            <p class="log-learned-note">Each guide rig's calibration, as the PHD2 log names its guide camera, focal length and binning: the step that takes about ${APP_CONFIG.GUIDE_SETTINGS_ANALYSIS.CAL_TARGET_STEPS} RA steps at Dec 0°, from the median of your ${APP_CONFIG.ASIAIR_LEARNED_WINDOW_NIGHTS} most recent nights, used once there are ${APP_CONFIG.CALIBRATION_LEARNED_MIN_NIGHTS}:</p>
            ${calibrationRows.length > 0 ? `<table class="session-table log-learned-table">
                <thead><tr><th>Learned for</th><th>Nights</th><th>Calibration Step</th><th>Newest Night</th><th>Status</th><th></th></tr></thead>
                <tbody>${calibrationTableRows}</tbody>
            </table>` : '<p class="log-learned-note">None yet: load a Session Log with its PHD2 Guide Log.</p>'}
            ${anything ? '<div class="log-learned-actions"><button type="button" class="btn btn-secondary btn-sm" data-learned-reset="all">Reset All</button></div>' : ''}`;
    },

    // which: 'all', a timing ('subGapS', 'ditherS'), 'calibration-' and a
    // row's index in _calibrationRows (Issue #508), or a row's index in _learnedRows
    async _resetLearned(which) {
        const timing = { subGapS: 'Sub Gap', ditherS: 'Dither Duration' }[which];
        const calibration = which.startsWith('calibration-') ? this._calibrationRows[Number(which.slice('calibration-'.length))] : null;
        const row = which === 'all' || timing || calibration ? null : this._learnedRows[Number(which)];
        let message;
        if (which === 'all') {
            message = 'Forget everything learned: the guiding, autofocus and calibration figures, and the Sub Gap and Dither Duration? Log Analysis goes back to the reference rig\'s figures and the Sequence Planner to its defaults until they are learned again.';
        } else if (calibration) {
            message = `Forget the learned calibrations for ${calibration.label}? Log Analysis judges each night's calibration on its own until it learns them again.`;
        } else if (timing) {
            message = `Forget the learned ${timing}? The Sequence Planner goes back to its default until it is learned again.`;
        } else {
            message = `Forget the learned ${row.rig ? `autofocus figures for ${row.label}` : 'guiding figures for all rigs'}? Log Analysis goes back to the reference rig's until it learns them again.`;
        }
        if (!await UIManager.confirm(message)) return;
        if (which === 'all') await LogAnalysisManager.forgetLearned();
        else if (timing) await LogAnalysisManager.forgetLearned({ timing: which });
        else if (calibration) await LogAnalysisManager.forgetLearned({ guideRig: calibration.guideRig });
        else if (row.rig) await LogAnalysisManager.forgetLearned({ rig: row.rig });
        else await LogAnalysisManager.forgetLearned({ guiding: true });
        this._renderLearned();
        UIManager.showToast('Learned figures forgotten; a loaded report keeps its figures until the logs are loaded again', 'success');
    },

    /**
     * Renders the Combined Report (ELR.p5-1) once the Session Log is
     * loaded, with or without the PHD2 log. PHD2 alone can't fuse
     * (fuseNight requires the ASIAir side), so a PHD2 log on its own only
     * shows a note asking for the Session Log.
     */
    async _tryRenderCombinedReport() {
        const container = document.getElementById('session-analysis-accordions');
        const waiting = document.getElementById('log-analysis-waiting');
        if (waiting) waiting.remove();
        if (!this._asiairParsed) {
            if (container && this._phd2Parsed) {
                container.insertAdjacentHTML('beforeend', '<p id="log-analysis-waiting" class="session-report-note-small">PHD2 Guide Log loaded. Load the Session Log from the same night to see the Combined Report.</p>');
            }
            return;
        }
        const { fused, context } = await LogAnalysisManager.analyze(this._asiairParsed, this._phd2Parsed, this._learned);
        // Deliberate, like updateLearnedValues (Issue #410)
        await LogAnalysisManager.learnGuideRms(fused, context);
        await LogAnalysisManager.learnAfDuration(context);
        await LogAnalysisManager.learnCalibration(context);
        SessionReportView.render(fused, context);
        if (document.getElementById('log-learned-toggle')?.getAttribute('aria-expanded') === 'true') this._renderLearned();
    },

    /**
     * Cleanup when view is destroyed
     */
    destroy() {
        // The Tauri drag-drop listener is window-wide, so it outlives the view
        // unless removed here
        this._removeTauriDragDrop();
        this._dropZone = null;
    }
};
