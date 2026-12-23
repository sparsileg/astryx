/**
 * phd2-log-parser.js
 * Parses PHD2 guide log files into structured session data with anomaly detection.
 */

const Phd2LogParser = {

    // Anomaly thresholds, from APP_CONFIG. A getter, so APP_CONFIG is read
    // when a threshold is asked for, not when this object is built.
    get THRESHOLDS() {
        return APP_CONFIG.PHD2_GUIDE_THRESHOLDS;
    },

    // PHD2 error code descriptions.
    // Fallback only — used when a Mount row carries a nonzero error code but no
    // reason string (28 such rows in the 19-log corpus, all code 7).
    // Corrected against the log's own column-18 reason text (see ELR.p1-1).
    // Codes 1 and 5 have never been observed in the corpus; their meaning is
    // from PHD2's own list (Star::FindResult in its star.h). An unmapped code
    // falls through to "Unknown error N".
    ERROR_CODES: {
        1: 'Star saturated',
        2: 'Star lost - low SNR',
        3: 'Star lost - low mass',
        4: 'Star lost - low HFD',
        5: 'Star too near the edge',
        6: 'Star lost - mass changed',
        7: 'No star found',
    },

    // A PHD2 guide log's first line, which tells it apart from an Autorun log:
    // "PHD2 version, Log version" from the ASIAir, "PHD2 version 2.6.13, Log
    // version" from PHD2 itself (Issue #436)
    isGuideLog(text) {
        return /^\uFEFF?PHD2 version[^,\n]*, Log version /.test(text);
    },

    /**
     * Parse a PHD2 guide log text into structured data.
     * @param {string} text - Raw log file contents
     * @param {object|null} asiairParsed - Optional parsed ASIAir data for sub correlation
     * @returns {object} Parsed guide data
     */
    parse(text, asiairParsed = null) {
        const lines = text.split('\n');

        const equipment = this._extractEquipment(lines);
        const sessions = this._extractSessions(lines, equipment);
        const calibrations = this._extractCalibrations(lines); // #232

        // Flag when sessions don't share one pixel scale (e.g. a night that
        // mixes Bin1 and Bin2), since the report header shows a single
        // equipment summary that would otherwise silently misrepresent it.
        const sessionScales = sessions
            .map(s => s.equipment && s.equipment.pixelScaleArcsec)
            .filter(v => v != null);
        equipment.sessionPixelScales = [...new Set(sessionScales)];
        equipment.variesAcrossSessions = equipment.sessionPixelScales.length > 1;

        const overall = this._computeOverall(sessions, equipment);
        const anomalies = this._detectAnomalies(sessions, asiairParsed);
        const date = this._extractDate(lines);

        // #233 item 2 / design doc I13: the only mechanism that surfaces a
        // future firmware/log-format change before it silently corrupts a
        // number. A nonzero count here isn't necessarily a bug in this
        // issue — Phase 2 doesn't claim full corpus coverage yet.
        const source = {
            lineCount: lines.length,
            unmatchedLines: this._findUnmatchedLines(lines),
        };

        return { equipment, sessions, calibrations, overall, anomalies, date, source };
    },

    // -------------------------------------------------------------------------
    // Equipment extraction
    // -------------------------------------------------------------------------

    _extractEquipment(lines) {
        const eq = {
            pixelScale: null,
            pixelScaleSource: null,
            pixelSizeUm: null,
            binning: null,
            focalLength: null,
            camera: null,
            exposureMs: null,
            mount: null,
            raAlgorithm: null,
            raAggression: null,
            raMinMove: null,
            decAlgorithm: null,
            decAggression: null,
            decMinMove: null,
            searchRegionPx: null,
            starMassTolerancePct: null,
        };

        for (const line of lines) {
            if (eq.pixelScale === null) eq.pixelScale = this._positiveNumber(line, /Pixel scale = ([\d.]+)/);
            if (eq.pixelSizeUm === null) eq.pixelSizeUm = this._positiveNumber(line, /pixel size = ([\d.]+) um/);
            if (eq.binning === null) eq.binning = this._positiveNumber(line, /Binning = (\d+)/);
            if (eq.focalLength === null) eq.focalLength = this._positiveNumber(line, /Focal length = (\d+)/);
            if (eq.camera === null) {
                const m = line.match(/Camera = ([^,]+)/);
                if (m) eq.camera = m[1].trim();
            }
            if (eq.exposureMs === null) {
                const m = line.match(/^Exposure = (\d+)/);
                if (m) eq.exposureMs = parseInt(m[1]);
            }
            if (eq.mount === null) {
                const m = line.match(/^Mount = ([^,]+)/);
                if (m) eq.mount = m[1].trim();
            }
            if (eq.searchRegionPx === null) {
                const m = line.match(/Search region = (\d+)/);
                if (m) eq.searchRegionPx = parseInt(m[1]);
            }
            if (eq.starMassTolerancePct === null) {
                const m = line.match(/Star mass tolerance = ([\d.]+)%/);
                if (m) eq.starMassTolerancePct = parseFloat(m[1]);
            }
            if (eq.raAlgorithm === null) {
                // #231 item 2: was matching "RA Guide algorithm =", but the
                // actual log format is "X guide algorithm =" — always null
                // before this fix (log-format-survey.md §3.2).
                const m = line.match(/^X guide algorithm = ([^,]+)/);
                if (m) {
                    eq.raAlgorithm = m[1].trim();
                    // #246: PHD2 logs RA (Hysteresis) Aggression as a raw
                    // decimal fraction ("0.450") but Dec (Resist Switch) as
                    // an explicit percent ("55%") — ASIAir's own UI shows
                    // both as percent (confirmed by Stan), so ×100 here
                    // makes the two directly comparable.
                    const agg = line.match(/Aggression = ([\d.]+)/);
                    if (agg) eq.raAggression = parseFloat(agg[1]) * 100;
                    const minMove = line.match(/Minimum move = ([\d.]+)/);
                    if (minMove) eq.raMinMove = parseFloat(minMove[1]);
                }
            }
            if (eq.decAlgorithm === null) {
                const m = line.match(/^Y guide algorithm = ([^,]+)/);
                if (m) {
                    eq.decAlgorithm = m[1].trim();
                    // Dec's Aggression is a whole-number percent ("55%"),
                    // unlike RA's decimal fraction — same distinction
                    // _extractSessionHeader already relies on.
                    const agg = line.match(/Aggression = (\d+)%/);
                    if (agg) eq.decAggression = parseInt(agg[1]);
                    const minMove = line.match(/Minimum move = ([\d.]+)/);
                    if (minMove) eq.decMinMove = parseFloat(minMove[1]);
                }
            }
            // Stop once we have all equipment info (before first Guiding Begins)
            if (line.startsWith('Guiding Begins') && eq.pixelScale !== null) break;
        }

        // The log's own pixel scale, else worked out from the camera's pixel
        // size, binning and focal length; null with neither (Issue #441)
        if (eq.pixelScale !== null) {
            eq.pixelScaleSource = 'log';
        } else {
            eq.pixelScale = this.computedPixelScale(eq.pixelSizeUm, eq.binning, eq.focalLength);
            if (eq.pixelScale !== null) eq.pixelScaleSource = 'computed';
        }
        return eq;
    },

    // The first capture of regex in line as a number, or null when it
    // isn't there or isn't above 0: a 0 pixel scale, pixel size, binning or
    // focal length is missing, not a value (Issue #441)
    _positiveNumber(line, regex) {
        const m = line.match(regex);
        const value = m ? parseFloat(m[1]) : null;
        return value > 0 ? value : null;
    },

    /**
     * A guide camera's pixel scale ("/px) from its pixel size (µm), binning
     * and focal length (mm), as PHD2 works it out; null without all three
     * (Issue #441).
     */
    computedPixelScale(pixelSizeUm, binning, focalLengthMm) {
        if (pixelSizeUm === null || binning === null || focalLengthMm === null) return null;
        return APP_CONFIG.ARCSEC_PER_RADIAN_UM_PER_MM * pixelSizeUm * binning / focalLengthMm;
    },

    // A session's pixel scale (Issue #441): its header's own, else worked
    // out from its header's pixel size, binning and focal length, else the
    // previous session's, else the log's (another header's, e.g. the
    // calibration's). Null with none of those: the log has no scale at all,
    // and its RMS stays in guide pixels. Sets pixelScaleArcsec and
    // pixelScaleSource ('log', 'computed', 'previousSession').
    _resolveSessionScale(eq, previousScale, logEquipment) {
        if (eq.pixelScaleArcsec !== null) {
            eq.pixelScaleSource = 'log';
            return;
        }
        const computed = this.computedPixelScale(eq.pixelSizeUm, eq.binning, eq.focalLengthMm);
        if (computed !== null) {
            eq.pixelScaleArcsec = computed;
            eq.pixelScaleSource = 'computed';
        } else if (previousScale !== null) {
            eq.pixelScaleArcsec = previousScale;
            eq.pixelScaleSource = 'previousSession';
        } else {
            eq.pixelScaleArcsec = logEquipment.pixelScale;
            eq.pixelScaleSource = logEquipment.pixelScaleSource;
        }
    },

    /** True when a parsed guide log has no pixel scale, so its RMS is in guide pixels (Issue #441) */
    rmsInPixels(phd2Parsed) {
        return phd2Parsed.equipment.pixelScale === null;
    },


    // -------------------------------------------------------------------------
    // Session extraction
    // -------------------------------------------------------------------------

    // Header scan bound — PHD2's header block is ~13 lines; 30 gives headroom
    // without risking an unbounded scan (Principle 1).
    HEADER_SCAN_LIMIT: 30,

    // Bounded scan for the equipment header PHD2 writes immediately after a
    // Guiding Begins line. Stops at the first guide-data row, the CSV header,
    // or any Begins/Ends marker — never scans past the block that belongs to
    // this session. Only called for Guiding Begins, never Calibration Begins,
    // so calibration headers (46 of 557 in the corpus) never leak into a
    // session's equipment by construction.
    //
    // #231: expanded from pixel scale/binning-only to the full design doc
    // §4.2 field set, returned as three sibling objects (equipment,
    // geometry, rates) matching the GuideSession shape rather than one flat
    // object. xAngle/xRate/yAngle/yRate/parity turned out to live on the
    // same "Mount = ..." line as the mount string itself, not on a separate
    // per-calibration line as the design doc's naming might suggest —
    // confirmed against the raw 2026-05-11 log before writing these regexes.
    _extractSessionHeader(lines, startIdx) {
        const eq = {
            pixelScaleArcsec: null,
            pixelScaleSource: null,
            pixelSizeUm: null,
            binning: null,
            focalLengthMm: null,
            cameraModel: null,
            guideExposureMs: null,
            mount: null,
            searchRegionPx: null,
            starMassTolerancePct: null,
            ditherScale: null,
            ditherAxes: null,
            serverEnabled: null,
            raAlgorithm: null,
            raAggression: null,
            raHysteresis: null,
            raMinMove: null,
            decAlgorithm: null,
            decAggression: null,
            decMinMove: null,
            backlashComp: null,
            maxRaDurationMs: null,
            maxDecDurationMs: null,
        };
        const geometry = {
            decDeg: null,
            hourAngleHr: null,
            pierSide: null,
            lockPosition: null,
            starPosition: null,
            initialHfdPx: null,
            frameSize: null,
        };
        const rates = {
            xAngle: null,
            xRate: null,
            yAngle: null,
            yRate: null,
            parity: null,
        };

        const limit = Math.min(startIdx + this.HEADER_SCAN_LIMIT, lines.length);
        for (let j = startIdx; j < limit; j++) {
            const line = lines[j].trim();

            if (line.startsWith('Guiding Begins') || line.startsWith('Guiding Ends') ||
                line.startsWith('Calibration Begins') || line.startsWith('Frame,Time,mount') ||
                /^\d+,/.test(line)) {
                break;
            }

            if (eq.pixelScaleArcsec === null) eq.pixelScaleArcsec = this._positiveNumber(line, /Pixel scale = ([\d.]+)/);
            if (eq.pixelSizeUm === null) eq.pixelSizeUm = this._positiveNumber(line, /pixel size = ([\d.]+) um/);
            if (eq.binning === null) eq.binning = this._positiveNumber(line, /Binning = (\d+)/);
            if (eq.focalLengthMm === null) eq.focalLengthMm = this._positiveNumber(line, /Focal length = (\d+)/);
            if (eq.searchRegionPx === null) {
                const m = line.match(/Search region = (\d+)/);
                if (m) eq.searchRegionPx = parseInt(m[1]);
            }
            if (eq.starMassTolerancePct === null) {
                const m = line.match(/Star mass tolerance = ([\d.]+)%/);
                if (m) eq.starMassTolerancePct = parseFloat(m[1]);
            }
            if (eq.cameraModel === null) {
                const m = line.match(/^Camera = ([^,]+)/);
                if (m) eq.cameraModel = m[1].trim();
            }
            if (eq.guideExposureMs === null) {
                const m = line.match(/^Exposure = (\d+)/);
                if (m) eq.guideExposureMs = parseInt(m[1]);
            }
            if (eq.mount === null) {
                const m = line.match(/^Mount = ([^,]+)/);
                if (m) eq.mount = m[1].trim();
            }

            // --- Dither / server (Dither = ... line) ---
            if (eq.ditherAxes === null && line.startsWith('Dither = ')) {
                const m = line.match(/^Dither = ([^,]+)/);
                if (m) eq.ditherAxes = m[1].trim();
                const scaleMatch = line.match(/Dither scale = ([\d.]+)/);
                if (scaleMatch) eq.ditherScale = parseFloat(scaleMatch[1]);
                if (line.includes('Server enabled')) eq.serverEnabled = true;
                else if (line.includes('Server disabled')) eq.serverEnabled = false;
            }

            // --- Camera line also carries frame size (geometry) ---
            if (geometry.frameSize === null) {
                const m = line.match(/full size = (\d+) x (\d+)/);
                if (m) geometry.frameSize = { w: parseInt(m[1]), h: parseInt(m[2]) };
            }

            // --- Mount line also carries calibration rates + parity ---
            if (rates.xAngle === null) {
                const m = line.match(/xAngle = (-?[\d.]+)/);
                if (m) rates.xAngle = parseFloat(m[1]);
            }
            if (rates.xRate === null) {
                const m = line.match(/xRate = ([\d.]+)/);
                if (m) rates.xRate = parseFloat(m[1]);
            }
            if (rates.yAngle === null) {
                const m = line.match(/yAngle = (-?[\d.]+)/);
                if (m) rates.yAngle = parseFloat(m[1]);
            }
            if (rates.yRate === null) {
                const m = line.match(/yRate = ([\d.]+)/);
                if (m) rates.yRate = parseFloat(m[1]);
            }
            if (rates.parity === null) {
                const m = line.match(/parity = ([^,]+)/);
                if (m) rates.parity = m[1].trim();
            }

            // --- X/Y guide algorithm lines (also fixes the RA/Dec-Guide
            // naming bug from #231 item 2, at the per-session level this
            // time — the top-level _extractEquipment fix above covers the
            // whole-log summary field) ---
        if (eq.raAlgorithm === null && line.startsWith('X guide algorithm = ')) {
            const m = line.match(/^X guide algorithm = ([^,]+)/);
            if (m) eq.raAlgorithm = m[1].trim();
            const hyst = line.match(/Hysteresis = ([\d.]+)/);
            if (hyst) eq.raHysteresis = parseFloat(hyst[1]);
            // #246: ×100 — see top-level _extractEquipment comment for
            // why (raw fraction in the log, percent in ASIAir's UI).
            const agg = line.match(/Aggression = ([\d.]+)/);
            if (agg) eq.raAggression = parseFloat(agg[1]) * 100;
            const minMove = line.match(/Minimum move = ([\d.]+)/);
            if (minMove) eq.raMinMove = parseFloat(minMove[1]);
        }
        if (eq.decAlgorithm === null && line.startsWith('Y guide algorithm = ')) {
            const m = line.match(/^Y guide algorithm = ([^,]+)/);
            if (m) eq.decAlgorithm = m[1].trim();
            const minMove = line.match(/Minimum move = ([\d.]+)/);
            if (minMove) eq.decMinMove = parseFloat(minMove[1]);
            // Dec's Aggression is already a whole-number percent
            // ("55%") in the log — no conversion needed, unlike RA.
            const agg = line.match(/Aggression = (\d+)%/);
            if (agg) eq.decAggression = parseInt(agg[1]);
        }

            // --- Backlash comp ---
            if (eq.backlashComp === null && line.startsWith('Backlash comp = ')) {
                const pulseMatch = line.match(/pulse = (\d+)/);
                eq.backlashComp = {
                    enabled: !line.includes('disabled'),
                    pulseMs: pulseMatch ? parseInt(pulseMatch[1]) : null,
                };
            }

            // --- Max pulse lengths ("Calibration step = ..., Max RA
            // duration = 1800, Max DEC duration = 1800, ..."). The
            // calibration step on this line is a placeholder in ASIAir's
            // logs; the real one is in each Calibration Begins block.
            if (eq.maxRaDurationMs === null && line.startsWith('Calibration step = ')) {
                const raMax = line.match(/Max RA duration = (\d+)/);
                if (raMax) eq.maxRaDurationMs = parseInt(raMax[1]);
                const decMax = line.match(/Max DEC duration = (\d+)/);
                if (decMax) eq.maxDecDurationMs = parseInt(decMax[1]);
            }

            // --- Geometry: Dec/hour angle/pier side ---
            if (geometry.decDeg === null && line.startsWith('Dec = ')) {
                const decMatch = line.match(/^Dec = (-?[\d.]+)/);
                if (decMatch) geometry.decDeg = parseFloat(decMatch[1]);
                const haMatch = line.match(/Hour angle = (-?[\d.]+)/);
                if (haMatch) geometry.hourAngleHr = parseFloat(haMatch[1]);
                const pierMatch = line.match(/Pier side = (\w+)/);
                if (pierMatch) geometry.pierSide = pierMatch[1];
            }

            // --- Geometry: lock/star position, HFD ---
            if (geometry.lockPosition === null && line.startsWith('Lock position = ')) {
                const lockMatch = line.match(/Lock position = ([\d.]+), ([\d.]+)/);
                if (lockMatch) geometry.lockPosition = { x: parseFloat(lockMatch[1]), y: parseFloat(lockMatch[2]) };
                const starMatch = line.match(/Star position = ([\d.]+), ([\d.]+)/);
                if (starMatch) geometry.starPosition = { x: parseFloat(starMatch[1]), y: parseFloat(starMatch[2]) };
                const hfdMatch = line.match(/HFD = ([\d.]+) px/);
                if (hfdMatch) geometry.initialHfdPx = parseFloat(hfdMatch[1]);
            }
        }

        return { equipment: eq, geometry, rates };
    },

    _extractSessions(lines, logEquipment) {
        const sessions = [];
        let current = null;
        let sessionNum = 0;
        let previousScale = null;
        // Tracks the currently-open settle window, if any. Only a 'started'
        // marker opens one; the first terminator (complete or failed) closes
        // it. Repeated terminators, or a terminator with nothing open, are
        // ignored — see the corpus sequence table in ELR.p1-2.
        let openSettleWindow = null;

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();

            if (line.startsWith('Guiding Begins')) {
                const m = line.match(/Guiding Begins at (.+)/);
                if (m) {
                    if (current) {
                        current.endLine = i + 1;
                        current.incomplete = true;
                        current.incompleteReason = 'supersededByNextSession';
                        sessions.push(this._finalizeSession(current));
                    }
                    sessionNum++;
                    const header = this._extractSessionHeader(lines, i + 1);
                    this._resolveSessionScale(header.equipment, previousScale, logEquipment);
                    previousScale = header.equipment.pixelScaleArcsec;
                    current = {
                        num: sessionNum,
                        startTime: m[1].trim(),
                        startLine: i + 1,
                        endTime: null,
                        endLine: null,
                        equipment: header.equipment,
                        geometry: header.geometry,
                        rates: header.rates,
                        frames: [],
                        drops: [],
                        ditherEvents: [],
                        errorFrames: [],
                        settled: true,
                        settleWindows: [],
                        incomplete: false,
                        incompleteReason: null,
                    };
                    openSettleWindow = null;
                }
            }

            else if (line.startsWith('Guiding Ends') && current) {
                const m = line.match(/Guiding Ends at (.+)/);
                if (m) {
                    current.endTime = m[1].trim();
                    current.endLine = i + 1;
                }
                if (openSettleWindow) {
                    openSettleWindow.endedAt = i + 1;
                    openSettleWindow.outcome = 'unclosed';
                    current.settleWindows.push(openSettleWindow);
                    openSettleWindow = null;
                }
                sessions.push(this._finalizeSession(current));
                current = null;
            }

            else if (current && line.startsWith('INFO:')) {
                if (line.includes('DITHER')) {
                        // #239: was raw {line, text} only — §5's dither
                        // amplitude needs structured px values. Same shape
                        // as #237's starMass addition.
                        const ditherMatch = line.match(/INFO: DITHER by (-?[\d.]+), (-?[\d.]+), new lock pos = ([\d.]+), ([\d.]+)/);
                        current.ditherEvents.push({
                            line: i + 1,
                            text: line,
                            dxPx: ditherMatch ? parseFloat(ditherMatch[1]) : null,
                            dyPx: ditherMatch ? parseFloat(ditherMatch[2]) : null,
                            newLock: ditherMatch ? { x: parseFloat(ditherMatch[3]), y: parseFloat(ditherMatch[4]) } : null,
                        });
                    } else if (line.includes('SETTLING STATE CHANGE')) {
                    if (line.includes('Settling started')) {
                        current.settled = false;
                        openSettleWindow = { startedAt: i + 1, endedAt: null, outcome: null };
                    } else if (line.includes('Settling complete') || line.includes('Settling failed')) {
                        if (openSettleWindow) {
                            openSettleWindow.endedAt = i + 1;
                            openSettleWindow.outcome = line.includes('Settling complete') ? 'complete' : 'failed';
                            current.settleWindows.push(openSettleWindow);
                            openSettleWindow = null;
                            current.settled = true;
                        }
                        // No open window (repeated/stray terminator, e.g. failed
                        // after complete) — nothing to close, ignore per spec.
                    }
                }
            }

            else if (current) {
                const parts = line.split(',');
                if (parts.length >= 17 && /^\d+$/.test(parts[0].trim())) {
                    const rowType = parts[2].trim().replace(/^"|"$/g, '');
                    try {
                        if (rowType === 'Mount') {
                            const errorCode = parts.length > 17 && /^\d+$/.test(parts[17].trim())
                                ? parseInt(parts[17].trim()) : 0;
                            // #233: dx/dy, raGuide/decGuide, and pulse
                            // duration/direction — every column was already
                            // being read for column-count validation, just
                            // not carried into the frame object. Duration/
                            // direction are blank on any frame with zero
                            // correction that axis (e.g. "0,,0,," — no pulse
                            // sent), so both fall back to null rather than
                            // NaN/empty string.
                            const raDurationRaw = parts[9].trim();
                            const raDirectionRaw = parts[10].trim().replace(/^"|"$/g, '');
                            const decDurationRaw = parts[11].trim();
                            const decDirectionRaw = parts[12].trim().replace(/^"|"$/g, '');
                            const frame = {
                                n:        parseInt(parts[0]),
                                t:        parseFloat(parts[1]),
                                dx:       parseFloat(parts[3]),
                                dy:       parseFloat(parts[4]),
                                raRaw:    parseFloat(parts[5]),
                                decRaw:   parseFloat(parts[6]),
                                raGuide:  parseFloat(parts[7]),
                                decGuide: parseFloat(parts[8]),
                                raDurationMs:  raDurationRaw === '' ? null : parseFloat(raDurationRaw),
                                raDirection:   raDirectionRaw === '' ? null : raDirectionRaw,
                                decDurationMs: decDurationRaw === '' ? null : parseFloat(decDurationRaw),
                                decDirection:  decDirectionRaw === '' ? null : decDirectionRaw,
                                // #237: starMass was only captured on DROP
                                // rows (below) — D1's guide-star-swap check
                                // needs it on guiding (Mount) rows too, to
                                // compare each frame's mass against the
                                // session median.
                                starMass: parseFloat(parts[15]),
                                snr:      parseFloat(parts[16]),
                                error:    errorCode,
                                settled:  current.settled,
                            };
                            frame.total = Math.sqrt(frame.raRaw ** 2 + frame.decRaw ** 2);
                            current.frames.push(frame);
                            if (errorCode !== 0) {
                                current.errorFrames.push({ ...frame, line: i + 1 });
                            }
                        } else if (rowType === 'DROP') {
                            const errorCode = parts.length > 17 && /^\d+$/.test(parts[17].trim())
                                ? parseInt(parts[17].trim()) : 0;
                            const reason = parts.length > 18
                                ? parts[18].trim().replace(/^"|"$/g, '')
                                : '';
                            current.drops.push({
                                n:        parseInt(parts[0]),
                                t:        parseFloat(parts[1]),
                                starMass: parseFloat(parts[15]),
                                snr:      parseFloat(parts[16]),
                                errorCode,
                                reason,
                                line: i + 1,
                            });
                        }
                        // Any other row type in column 3 is ignored (not currently observed
                        // in the corpus; safer to skip than to misclassify).
                    } catch (e) {
                        // skip malformed lines
                    }
                }
            }
        }

        // Handle log ending without Guiding Ends
        if (current && (current.frames.length > 0 || current.drops.length > 0)) {
            current.endTime = null;
            current.endLine = lines.length;
            current.incomplete = true;
            current.incompleteReason = 'eof';
            sessions.push(this._finalizeSession(current));
        }

        return sessions;
    },

    // -------------------------------------------------------------------------
    // Calibration extraction (#232)
    // -------------------------------------------------------------------------

    // Single linear pass over the whole file, structurally independent of
    // _extractSessions above — calibration blocks always fall between a
    // Guiding session's End and the next session's Begin (confirmed against
    // the corpus), so the two passes never interact. Each calibration is
    // terminated by its own "Calibration complete, mount = ..." line, or
    // defensively closed out as 'incomplete' if a new Calibration/Guiding
    // Begins appears first, or the file ends, without one (not observed in
    // the corpus, but a truncated log shouldn't lose data or throw).
    _extractCalibrations(lines) {
        const calibrations = [];
        let current = null;

        const closeOutIncomplete = () => {
            if (!current) return;
            current.outcome = 'incomplete';
            this._computeOrthogonality(current);
            calibrations.push(current);
            current = null;
        };

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();

            if (line.startsWith('Calibration Begins')) {
                // Unclosed previous calibration — push as incomplete rather
                // than silently overwriting it.
                closeOutIncomplete();
                const m = line.match(/Calibration Begins at (.+)/);
                current = {
                    startedAt: m ? m[1].trim() : null,
                    startLine: i + 1,
                    completedAt: null, // PHD2 doesn't timestamp the completion line itself
                    endLine: null,
                    mount: null,
                    stepMs: null,
                    decDeg: null,
                    outcome: null,
                    steps: [],
                    west: { angleDeg: null, ratePxPerSec: null, parity: null },
                    north: { angleDeg: null, ratePxPerSec: null, parity: null },
                    backlashSteps: [],
                    orthogonalityErrorDeg: null,
                    starLostDuringCalibration: 0,
                };
                continue;
            }

            if (!current) continue;

            if (line.startsWith('Guiding Begins')) {
                // Calibration ended without its own terminator line — close
                // out defensively, then let _extractSessions handle this
                // line on its own separate pass.
                closeOutIncomplete();
                continue;
            }

            if (current.mount === null) {
                // Distinct format from a guiding session's Mount line (no
                // xAngle/xRate/yAngle/yRate here) — "Mount = ZWO000,
                // Calibration Step = 1800 ms, Assume orthogonal axes = no".
                const m = line.match(/^Mount = ([^,]+)/);
                if (m) current.mount = m[1].trim();
                const calStepMatch = line.match(/Calibration Step = (\d+) ms/);
                if (calStepMatch) current.stepMs = parseInt(calStepMatch[1]);
            }

            if (current.decDeg === null && line.startsWith('Dec = ')) {
                const decMatch = line.match(/^Dec = (-?[\d.]+)/);
                if (decMatch) current.decDeg = parseFloat(decMatch[1]);
            }

            const stepMatch = line.match(/^(West|East|North|South|Backlash),(\d+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)$/);
            if (stepMatch) {
                const step = {
                    direction: stepMatch[1],
                    step: parseInt(stepMatch[2]),
                    dx: parseFloat(stepMatch[3]),
                    dy: parseFloat(stepMatch[4]),
                    x: parseFloat(stepMatch[5]),
                    y: parseFloat(stepMatch[6]),
                    dist: parseFloat(stepMatch[7]),
                };
                if (step.direction === 'Backlash') {
                    current.backlashSteps.push(step);
                } else {
                    current.steps.push(step);
                }
                continue;
            }

            const westMatch = line.match(/^West calibration complete\. Angle = (-?[\d.]+) deg, Rate = ([\d.]+) px\/sec, Parity = (\S+)/);
            if (westMatch) {
                current.west = {
                    angleDeg: parseFloat(westMatch[1]),
                    ratePxPerSec: parseFloat(westMatch[2]),
                    parity: westMatch[3],
                };
                continue;
            }

            const northMatch = line.match(/^North calibration complete\. Angle = (-?[\d.]+) deg, Rate = ([\d.]+) px\/sec, Parity = (\S+)/);
            if (northMatch) {
                current.north = {
                    angleDeg: parseFloat(northMatch[1]),
                    ratePxPerSec: parseFloat(northMatch[2]),
                    parity: northMatch[3],
                };
                continue;
            }

            if (line.includes('STAR LOST during calibration')) {
                current.starLostDuringCalibration++;
                continue;
            }

            const completeMatch = line.match(/^Calibration complete, mount = ([^.]+)\./);
            if (completeMatch) {
                current.endLine = i + 1;
                current.outcome = 'complete';
                this._computeOrthogonality(current);
                calibrations.push(current);
                current = null;
                continue;
            }
        }

        // Unclosed calibration at EOF
        closeOutIncomplete();

        return calibrations;
    },

    // -------------------------------------------------------------------------
    // Unmatched-line collection (#233 item 2)
    // -------------------------------------------------------------------------

    // Every line pattern catalogued in log-format-survey.md §3 for PHD2
    // guide logs. Deliberately sourced from that survey document (design
    // principle P2 — prefer the log's self-description) rather than
    // reverse-engineered from this file's own extraction branches, since
    // the survey is the authoritative, independently-compiled catalogue.
    _KNOWN_PHD2_LINE_PATTERNS: [
        /^PHD2 version[^,]*, Log version [\d.]+\. Log enabled at /,
        /^Log closed at /,
        /^Guiding Begins at /,
        /^Guiding Ends at /,
        /^Calibration Begins at /,
        /^Calibration complete, mount = /,
        /^Equipment Profile =/,
        /^Camera = /,
        /^Exposure = /,
        /^Pixel scale = /,
        /^Search region = /,
        /^Star mass tolerance = /,
        /^Dither = /,
        /^Mount = /,
        /^X guide algorithm = /,
        /^Y guide algorithm = /,
        /^Backlash comp = /,
        /^Calibration step = /,
        /^RA Guide Speed = /,
        /^Dec = /,
        /^Lock position = /,
        /^Frame,Time,mount/,
        /^Direction,Step,dx,dy,x,y,Dist/,
        /^INFO: /,
        /^West calibration complete\. /,
        /^North calibration complete\. /,
        /^(West|East|North|South|Backlash),\d+,/,
        /^\d+,/, // Mount/DROP frame data rows
    ],

    // Single pass, independent of and read-only relative to the extraction
    // passes above — classification only, no state mutation. Blank lines
    // are structural separators, not content, and are skipped rather than
    // flagged. A nonzero result here isn't necessarily a defect in this
    // corpus's logs; it's the mechanism that will catch a *future* one.
    _findUnmatchedLines(lines) {
        const unmatched = [];
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line === '') continue;
            const matched = this._KNOWN_PHD2_LINE_PATTERNS.some(p => p.test(line));
            if (!matched) unmatched.push({ lineNo: i + 1, text: line });
        }
        return unmatched;
    },

    // |West angle − North angle| − 90°, correctly wrapped.
    // range roughly ±180°, so a raw subtraction can land near 270° when the
    // true minimal angular separation between the two axes is actually
    // near 90° (e.g. West=145.0°, North=-124.6° gives a raw diff of 269.6°,
    // not the ~90.4° the axes are actually apart) — caught during
    // validation against 2026-07-23's three calibrations, where two of
    // three came out as ~180° errors before this fix, which is physically
    // implausible for a mount that guides fine. Only computed when both
    // summaries were actually seen — East and South never get their own
    // "complete" line in the corpus (log-format-survey.md §3.6), so a
    // calibration interrupted before reaching West/North leaves this null
    // rather than computed from a partial/incorrect pair.
    _computeOrthogonality(cal) {
        if (cal.west.angleDeg !== null && cal.north.angleDeg !== null) {
            let diff = Math.abs(cal.west.angleDeg - cal.north.angleDeg) % 360;
            if (diff > 180) diff = 360 - diff;
            cal.orthogonalityErrorDeg = diff - 90;
        }
    },

    // Frames with valid, finite RA/Dec guide error values. Mount rows should
    // always satisfy this after the row-type split above; this filter is
    // retained as a defense-in-depth guard against any other malformed row
    // slipping past the column-3 check, not as the primary fix.
    _finiteFrames(frames) {
        return frames.filter(f => Number.isFinite(f.raRaw) && Number.isFinite(f.decRaw));
    },

    // Computes RMS/peak stats for one frame set at one pixel scale.
    // Returns null for an empty set rather than dividing by zero.
    _rmsStats(frames, ps) {
        if (frames.length === 0) return null;
        const raRms  = Math.sqrt(frames.reduce((sum, f) => sum + f.raRaw  ** 2, 0) / frames.length) * ps;
        const decRms = Math.sqrt(frames.reduce((sum, f) => sum + f.decRaw ** 2, 0) / frames.length) * ps;
        const totRms = Math.sqrt(frames.reduce((sum, f) => sum + f.total  ** 2, 0) / frames.length) * ps;
        const raPeak  = Math.max(...frames.map(f => Math.abs(f.raRaw)))  * ps;
        const decPeak = Math.max(...frames.map(f => Math.abs(f.decRaw))) * ps;
        return { raRms, decRms, totRms, raPeak, decPeak };
    },

    _finalizeSession(s) {
        const allFinite = this._finiteFrames(s.frames);
        const dropCount = s.drops.length;

        if (allFinite.length === 0) {
            return { ...s, stats: null, dropCount };
        }

        // A log with no pixel scale keeps its RMS in guide pixels (Issue #441)
        const ps = s.equipment.pixelScaleArcsec ?? 1;
        const settledFinite = allFinite.filter(f => f.settled);

        const settled = this._rmsStats(settledFinite, ps);
        const all = this._rmsStats(allFinite, ps);
        const avgSnr = allFinite.reduce((sum, f) => sum + f.snr, 0) / allFinite.length;

        // Unique error codes (Mount-row errors only; DROP-row errors are
        // handled separately in _detectAnomalies via s.drops)
        const errorCodes = [...new Set(s.errorFrames.map(f => f.error))];

        return {
            ...s,
            dropCount,
            stats: {
                // Settled-only — the primary, headline metric. null if every
                // frame in this session fell inside a dither-settle window.
                raRms:  settled ? settled.raRms  : null,
                decRms: settled ? settled.decRms : null,
                totRms: settled ? settled.totRms : null,
                raPeak: settled ? settled.raPeak : null,
                decPeak: settled ? settled.decPeak : null,
                // All-frames — retained as secondary figures (ELR.p1-2 Change 3).
                raRmsAll:  all.raRms,
                decRmsAll: all.decRms,
                totRmsAll: all.totRms,
                raPeakAll: all.raPeak,
                decPeakAll: all.decPeak,
                settledFrameCount: settledFinite.length,
                totalFiniteFrameCount: allFinite.length,
                avgSnr,
                errorCodes,
            },
        };
    },

    // -------------------------------------------------------------------------
    // Overall statistics
    // -------------------------------------------------------------------------

    // Converts a session's raw-pixel frames to arcseconds using one scale.
    // Used when combining frames across sessions that may have different
    // pixel scales (mixed binning nights) — conversion must happen per
    // session, before frames from different sessions are ever combined.
    _toArcsecFrames(frames, ps) {
        return frames.map(f => ({
            raArc:  f.raRaw * ps,
            decArc: f.decRaw * ps,
            totArc: f.total * ps,
            snr:    f.snr,
        }));
    },

    /**
     * The settled-RMS bands for a night (Issue #410): the reference rig's
     * fixed ones scaled to the imaging pixel scale ("/px), or to the
     * user's median settled RMS in imaging pixels once enough nights are
     * learned. Without the scale they're the fixed ones.
     * @returns {{elevated, high, critical, basis: 'fixed'|'rig'|'learned', imagingScale, nights}}
     */
    rmsBands(imagingScale = null, learnedMedianPx = null, nights = 0) {
        const T = this.THRESHOLDS;
        let factor = 1, basis = 'fixed';
        if (imagingScale) {
            if (learnedMedianPx) {
                factor = learnedMedianPx * imagingScale / APP_CONFIG.GUIDE_RMS_REFERENCE_MEDIAN;
                basis = 'learned';
            } else {
                factor = imagingScale / APP_CONFIG.GUIDE_RMS_REFERENCE_PIXEL_SCALE;
                basis = 'rig';
            }
        }
        return {
            elevated: T.RMS_ELEVATED * factor, high: T.RMS_HIGH * factor, critical: T.RMS_CRITICAL * factor,
            basis, imagingScale: imagingScale ?? null, nights: basis === 'learned' ? nights : 0,
        };
    },

    _computeOverall(sessions, equipment, bands = this.rmsBands()) {
        const fullSessions = sessions.filter(s => s.stats &&
            (!s.incomplete || s.incompleteReason === 'eof') &&
            s.frames.length >= this.THRESHOLDS.SHORT_SESSION);

        if (fullSessions.length === 0) return null;

        // Without a pixel scale the RMS is in guide pixels, and the
        // arcsecond critical band can't judge it (Issue #441)
        const inPixels = equipment.pixelScale === null;

        // Sessions whose own settled RMS already clears the critical
        // threshold (e.g. a guide-star swap) are excluded from the pooled
        // headline number — they're already called out individually in
        // Anomalies & Recommendations, and pooling them in would let one
        // catastrophic session dominate the whole night's reported quality.
        // A session with null settled RMS (no settled frames at all) can't
        // be judged critical or not, so it's included by default rather
        // than silently dropped.
        const pooledSessions = fullSessions.filter(s =>
            inPixels || s.stats.totRms === null || s.stats.totRms < bands.critical
        );
        const excludedCount = fullSessions.length - pooledSessions.length;

        const allArc = [];
        const settledArc = [];
        for (const s of pooledSessions) {
            const ps = s.equipment.pixelScaleArcsec ?? 1;
            const finite = this._finiteFrames(s.frames);
            const arc = this._toArcsecFrames(finite, ps);
            allArc.push(...arc);
            settledArc.push(...arc.filter((_, idx) => finite[idx].settled));
        }
        if (allArc.length === 0) return null;

        const rmsOf = (arr, key) => Math.sqrt(arr.reduce((sum, f) => sum + f[key] ** 2, 0) / arr.length);

        const avgSnr = allArc.reduce((sum, f) => sum + f.snr, 0) / allArc.length;
        const totalFrames = sessions.reduce((sum, s) => sum + s.frames.length, 0);
        const totalDithers = sessions.reduce((sum, s) => sum + s.ditherEvents.length, 0);

        return {
            // Settled-only — primary, headline metric. null if the whole
            // night's finite frames all fell inside settle windows.
            raRms:  settledArc.length ? rmsOf(settledArc, 'raArc')  : null,
            decRms: settledArc.length ? rmsOf(settledArc, 'decArc') : null,
            totRms: settledArc.length ? rmsOf(settledArc, 'totArc') : null,
            // All-frames — secondary (ELR.p1-2 Change 3).
            raRmsAll:  rmsOf(allArc, 'raArc'),
            decRmsAll: rmsOf(allArc, 'decArc'),
            totRmsAll: rmsOf(allArc, 'totArc'),
            avgSnr, totalFrames, totalDithers,
            sessionCount: sessions.length, fullSessionCount: fullSessions.length,
            excludedCriticalSessionCount: excludedCount,
        };
    },

    // -------------------------------------------------------------------------
    // Anomaly detection
    // -------------------------------------------------------------------------

    _detectAnomalies(sessions, asiairParsed, bands = this.rmsBands()) {
        const anomalies = [];
        const T = this.THRESHOLDS;

        // Build SNR baseline from first few full sessions for jump detection
        const snrBaseline = sessions
            .filter(s => s.stats && s.frames.length >= T.SHORT_SESSION)
            .slice(0, 5)
            .map(s => s.stats.avgSnr);
        const baselineSnr = snrBaseline.length > 0
            ? snrBaseline.reduce((a, b) => a + b, 0) / snrBaseline.length : null;

        const times = asiairParsed ? AsiairLogParser.guideTimes(sessions) : null;
        for (const s of sessions) {
            if (!s.stats) continue;
            const { raRms, decRms, totRms, raPeak, decPeak, avgSnr } = s.stats;
            const timeRange = this._sessionTimeRange(s);
            const subs = asiairParsed ? this._correlateSubsToSession(times.get(s), asiairParsed) : null;
            const subNote = subs && subs.length > 0
                ? ` — affects subs ${subs[0]}–${subs[subs.length - 1]}`
                : '';

            // Short session
            if (s.frames.length < T.SHORT_SESSION && !s.incomplete) {
                anomalies.push({
                    session: s.num,
                    severity: 'info',
                    type: 'short_session',
                    timeRange,
                    startLine: s.startLine,
                    message: `Short session (${s.frames.length} frames) — likely an autofocus interruption or guider restart`,
                });
            }

            // RMS tiers — evaluated against settled RMS (the headline metric).
            // totRms is null only when every finite frame in the session fell
            // inside a dither-settle window; skip RMS-based checks rather than
            // guess at a number that doesn't exist. A session with no pixel
            // scale has its RMS in guide pixels, which the arcsecond bands
            // and peak limit can't judge (Issue #441).
            const inPixels = s.equipment.pixelScaleArcsec === null;
            if (totRms === null) {
                anomalies.push({
                    session: s.num,
                    severity: 'info',
                    type: 'no_settled_data',
                    timeRange,
                    startLine: s.startLine,
                    message: `No settled frames — every frame in this session fell inside a dither-settle window (all-frames RMS ${this.fmtRms(s.stats.totRmsAll, inPixels)} shown for reference only)`,
                });
            } else if (!inPixels) {
                if (totRms >= bands.critical) {
                    anomalies.push({
                        session: s.num,
                        severity: 'critical',
                        type: 'critical_rms',
                        timeRange,
                        startLine: s.startLine,
                        message: `Critical RMS: ${totRms.toFixed(2)}" total (RA ${raRms.toFixed(2)}", Dec ${decRms.toFixed(2)}")${subNote} — inspect carefully`,
                    });
                } else if (totRms >= bands.high) {
                    anomalies.push({
                        session: s.num,
                        severity: 'warning',
                        type: 'high_rms',
                        timeRange,
                        startLine: s.startLine,
                        message: `High RMS: ${totRms.toFixed(2)}" total (RA ${raRms.toFixed(2)}", Dec ${decRms.toFixed(2)}")${subNote}`,
                    });
                } else if (totRms >= bands.elevated && s.frames.length >= T.SHORT_SESSION) {
                    anomalies.push({
                        session: s.num,
                        severity: 'warning',
                        type: 'elevated_rms',
                        timeRange,
                        startLine: s.startLine,
                        message: `Elevated RMS: ${totRms.toFixed(2)}" total (RA ${raRms.toFixed(2)}", Dec ${decRms.toFixed(2)}")${subNote}`,
                    });
                }

                // Peak spikes
                if (raPeak >= T.PEAK_SPIKE || decPeak >= T.PEAK_SPIKE) {
                    const axes = [];
                    if (raPeak >= T.PEAK_SPIKE) axes.push(`RA ${raPeak.toFixed(1)}"`);
                    if (decPeak >= T.PEAK_SPIKE) axes.push(`Dec ${decPeak.toFixed(1)}"`);
                    anomalies.push({
                        session: s.num,
                        severity: totRms >= bands.critical ? 'critical' : 'warning',
                        type: 'peak_spike',
                        timeRange,
                        startLine: s.startLine,
                        message: `Peak error spike: ${axes.join(', ')}${subNote}`,
                    });
                }
            }

            // Error codes — grouped from DROP-row reason strings (authoritative,
            // straight from the log) plus any Mount-row error codes, which have
            // no reason string and fall back to the corrected ERROR_CODES table.
            const errorGroups = new Map();
            for (const d of s.drops) {
                const key = d.reason ? `reason:${d.reason}` : `code:${d.errorCode}`;
                if (!errorGroups.has(key)) {
                    errorGroups.set(key, {
                        code: d.errorCode,
                        desc: d.reason || `Unknown error ${d.errorCode}`,
                        inferred: false,
                        count: 0,
                    });
                }
                errorGroups.get(key).count++;
            }
            for (const f of s.errorFrames) {
                const key = `mount:${f.error}`;
                if (!errorGroups.has(key)) {
                    errorGroups.set(key, {
                        code: f.error,
                        desc: this.ERROR_CODES[f.error] || `Unknown error ${f.error}`,
                        inferred: true,
                        count: 0,
                    });
                }
                errorGroups.get(key).count++;
            }
            for (const [, g] of errorGroups) {
                const inferredNote = g.inferred ? ' (inferred)' : '';
                anomalies.push({
                    session: s.num,
                    severity: g.count > APP_CONFIG.LOG_ANALYSIS.PHD2_ERROR_CODE_WARNING_COUNT ? 'warning' : 'info',
                    type: 'error_code',
                    code: g.code,
                    timeRange,
                    startLine: s.startLine,
                    message: `${g.desc}${inferredNote} (code ${g.code}) — ${g.count} frame${g.count > 1 ? 's' : ''}`,
                });
            }

            // SNR drop
            if (avgSnr < T.SNR_LOW && s.frames.length >= T.SHORT_SESSION) {
                anomalies.push({
                    session: s.num,
                    severity: 'warning',
                    type: 'low_snr',
                    timeRange,
                    startLine: s.startLine,
                    message: `Low guide star SNR: avg ${avgSnr.toFixed(1)} — guide star may be too faint`,
                });
            }

            // SNR jump (guide star reselected)
            if (baselineSnr && avgSnr >= baselineSnr * T.SNR_JUMP_FACTOR &&
                s.frames.length >= T.SHORT_SESSION) {
                anomalies.push({
                    session: s.num,
                    severity: 'info',
                    type: 'snr_jump',
                    timeRange,
                    startLine: s.startLine,
                    message: `Guide star SNR jumped to ${avgSnr.toFixed(1)} (baseline ~${baselineSnr.toFixed(1)}) — PHD2 likely reselected a brighter star`,
                });
            }

            // Incomplete session (log ended mid-session)
            if (s.incomplete) {
                anomalies.push({
                    session: s.num,
                    severity: 'info',
                    type: 'incomplete',
                    timeRange,
                    startLine: s.startLine,
                    message: `Session incomplete — log ended while guiding was active (likely end of night)`,
                });
            }
        }

        return anomalies;
    },

    // -------------------------------------------------------------------------
    // Sub correlation
    // -------------------------------------------------------------------------

    _correlateSubsToSession({ start: gStart, end: gEnd }, asiairParsed) {
        if (!asiairParsed || !asiairParsed.events) return [];

        if (!gStart) return [];

        const matchedSubs = [];
        for (const event of asiairParsed.events) {
            if (event.type !== 'imaging') continue;
            if (!event.start) continue;
            const eStart = event.start;
            const eEnd   = event.end;
            // Check if imaging block overlaps with this guide session
            if (gEnd) {
                if (eStart < gEnd && eEnd > gStart) {
                    for (let n = event.firstImg; n <= event.lastImg; n++) {
                        matchedSubs.push(n);
                    }
                }
            } else {
                if (eStart >= gStart) {
                    for (let n = event.firstImg; n <= event.lastImg; n++) {
                        matchedSubs.push(n);
                    }
                }
            }
        }

        return [...new Set(matchedSubs)].sort((a, b) => a - b);
    },

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    _extractDate(lines) {
        for (const line of lines) {
            const m = line.match(/(\d{4}-\d{2}-\d{2})/);
            if (m) return m[1];
        }
        return '';
    },

    _sessionTimeRange(s) {
        const start = s.startTime ? s.startTime.slice(-8) : '?';
        const end   = s.endTime   ? s.endTime.slice(-8)   : '?';
        return `${start} – ${end}`;
    },

    // A session's typical time between guide frames, in seconds: the
    // exposure plus the camera's download and processing, a fixed fraction
    // of a second that's a large share of a 1 s exposure (Issue #399)
    medianFrameIntervalS(session) {
        const intervals = session.frames.slice(1).map((frame, i) => frame.t - session.frames[i].t).filter(d => d > 0);
        if (intervals.length === 0) return null;
        const sorted = intervals.sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    },

    _parsePhd2Time(timeStr) {
        if (!timeStr) return null;
        return TimeUtils.parseWallClock(timeStr);
    },

    // -------------------------------------------------------------------------
    // Formatting helpers (used by view)
    // -------------------------------------------------------------------------

    fmtArcsec(val) {
        return val.toFixed(2) + '"';
    },

    // Guiding RMS in arcseconds, or in guide pixels for a log with no
    // pixel scale (Issue #441)
    fmtRms(val, inPixels) {
        return inPixels ? val.toFixed(2) + ' px' : this.fmtArcsec(val);
    },

    fmtSnr(val) {
        return val.toFixed(1);
    },

};

// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
