/**
 * asiair-log-parser.js
 * Parses ASIAir Autorun log files into structured session data.
 */

const AsiairLogParser = {

    // An Autorun log's first line, which tells it apart from a PHD2 guide log
    isAutorunLog(text) {
        return /^\uFEFF?Log enabled at \d{4}\/\d{2}\/\d{2} /.test(text);
    },

    /**
     * Parse an ASIAir Autorun log text into structured session data.
     * Performs no writes — see updateLearnedValues() for the deliberate,
     * explicitly-invoked counterpart (ELR.p1-4).
     * @param {string} text - Raw log file contents
     * @param {object} [location] - the night's location, { timezone, timeZone },
     *   when known: a clock change is then found from its zone (Issue #397)
     * @returns {object} Parsed session data
     */
    parse(text, location = null) {
        const { lines: allLines, clockChange } = this._correctClockChange(
            text.trim().split('\n').map(l => l.trim()).filter(l => l), location);
        this.clockChange = clockChange;

        // --- Legacy single-target pipeline. The Combined Report still reads
        // its summary, events and parse failures.
        const lines = this._extractLightFrameLines(allLines);
        const date = this._extractDate(allLines);
        const { events, parseFailures } = this._extractEvents(lines);
        const wallClock = this._extractWallClock(lines);
        const summary = this._computeSummary(events, wallClock.wallClockS);

        // --- Multi-run structure (#229) — additive. Correctly delimits
        // every [Autorun|Begin]->[Autorun|End] segment instead of merging
        // them into one blob, which is the multi-target/multi-run bug this
        // issue fixes.
        this._blockSeqCounter = 0;
        const runs = this._extractRunSegments(allLines)
            .map((segment, index) => this._buildAutorunRun(segment, index));

        // --- Top-level, log-wide structures (#230) — siblings of runs[],
        // not per-run: a Log disabled/enabled gap and a Plan Tonight group
        // both span the space *between* or *across* runs, not within one.
        const gaps = this._extractLogGaps(allLines);
        const plans = this._extractPlanRuns(allLines, runs);

        // updateLearnedValues applies these
        const recommendations = this._computeRecommendations(summary, this.measureSubGap(runs));

        // #233 item 2 / design doc I13: the only mechanism that surfaces a
        // future firmware/log-format change before it silently corrupts a
        // number. Uses the raw, untrimmed line split (not allLines above,
        // which already filters blanks and loses the file's real line
        // numbers) so lineNo matches what a person would see in an editor.
        const rawLines = text.split('\n');
        const source = {
            lineCount: rawLines.length,
            unmatchedLines: this._findUnmatchedLines(rawLines),
        };

        return { date, events, parseFailures, wallClock, summary, recommendations, runs, gaps, plans, source, clockChange };
    },

    // -------------------------------------------------------------------------
    // Clock changes (Issue #397)
    // -------------------------------------------------------------------------

    // The ASIAir logs local clock time, daylight saving included, and every
    // duration is a difference of two log times. Across a clock change
    // those are an hour off, so parse() puts every log time on the
    // evening's clock first: the clock in use when the log begins, an
    // hour on after a fall-back and an hour back after a spring-forward.
    // The change, if any, is kept in clockChange, which logClock() uses so
    // report times still read as the log's own.
    clockChange: null,

    _LOG_TIME: /(\d{4})([/-])(\d{2})\2(\d{2}) (\d{2}):(\d{2}):(\d{2})/g,

    /**
     * The lines with every log time on the evening's clock, and the clock
     * change found: { textAt, at, shiftS, fromZone, logStart } (textAt is
     * the first changed time as the log has it, at the same time on the
     * evening's clock), or null. With a location the change comes from its
     * zone, a repeated hour resolved by order since log times only go
     * forward. Without one only a fall-back is found, as a step back of
     * more than a minute and at most an hour (an hour less whatever ran
     * between the two lines): a step forward can't be told from a real
     * hour's pause.
     */
    _correctClockChange(lines, location) {
        const times = lines.map(line => {
            const m = line.match(/(\d{4})[/-](\d{2})[/-](\d{2}) (\d{2}):(\d{2}):(\d{2})/);
            return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
        });
        const first = times.find(t => t !== null);
        if (first === undefined) return { lines, clockChange: null };

        const shifts = location?.timeZone ? this._zoneShifts(times, location) : this._detectedShifts(times);
        const changedAt = shifts.findIndex(shift => shift !== 0);
        if (changedAt < 0) return { lines, clockChange: null };

        const shiftMs = shifts[changedAt];
        const clockChange = {
            textAt: new Date(times[changedAt]),
            at: new Date(times[changedAt] + shiftMs),
            shiftS: shiftMs / 1000,
            fromZone: !!location?.timeZone,
            logStart: new Date(first),
        };
        const corrected = lines.map((line, i) => shifts[i] === 0 ? line : line.replace(this._LOG_TIME, (...m) => {
            const time = new Date(Date.UTC(+m[1], +m[3] - 1, +m[4], +m[5], +m[6], +m[7]) + shifts[i]);
            return TimeUtils.formatWallClock(time).replaceAll('/', m[2]);
        }));
        return { lines: corrected, clockChange };
    },

    // Each line's shift onto the evening's clock, from the location's zone
    _zoneShifts(times, location) {
        const offsets = [location.timezone, location.timezone + 1];
        let previous = -Infinity;
        let eveningOffsetMs = null;
        let lastOffsetMs = null;
        return times.map(t => {
            if (t === null) return 0;
            // The instants this clock time can be; none in a skipped hour
            const instants = offsets.map(o => t - o * 3600000)
                .filter(instant => TimeUtils.locationOffsetHours(new Date(instant), location) * 3600000 === t - instant)
                .sort((a, b) => a - b);
            const instant = instants.find(i => i >= previous - APP_CONFIG.LOG_CLOCK_CHANGE_TOLERANCE_S * 1000)
                ?? instants[instants.length - 1] ?? t - (lastOffsetMs ?? location.timezone * 3600000);
            lastOffsetMs = t - instant;
            eveningOffsetMs ??= lastOffsetMs;
            previous = instant;
            return instant + eveningOffsetMs - t;
        });
    },

    // Each line's shift onto the evening's clock, from a step back of an hour
    _detectedShifts(times) {
        const toleranceMs = APP_CONFIG.LOG_CLOCK_CHANGE_TOLERANCE_S * 1000;
        let shift = 0;
        let previous = null;
        return times.map(t => {
            if (t === null) return shift;
            // Log times only go forward: a step back of up to an hour is the
            // clock going back, whatever ran between the two lines
            const step = t - previous;
            if (shift === 0 && previous !== null && step < -toleranceMs && step >= -3600000 - toleranceMs) shift = 3600000;
            previous = t + shift;
            return shift;
        });
    },

    /**
     * A parsed log time as the log's own clock shows it: the evening's
     * clock undone after a clock change (Issue #397)
     */
    logClock(date) {
        const change = this.clockChange;
        return change && date >= change.at ? new Date(date.getTime() - change.shiftS * 1000) : date;
    },

    /**
     * Another log's clock time (a PHD2 session start) on this log's
     * evening clock. In a fall-back's repeated hour a time is taken as the
     * second pass when it would otherwise come before previous, the time
     * before it in that log (Issue #397).
     */
    toEveningClock(date, previous = null) {
        const change = this.clockChange;
        if (!change || !date || date < change.textAt) return date;
        const shifted = new Date(date.getTime() + change.shiftS * 1000);
        if (change.shiftS < 0 || date >= change.at) return shifted;
        return previous && date < previous ? shifted : date;
    },

    /**
     * Each PHD2 guide session's { start, end } on this log's evening clock,
     * keyed by session; null where the log has no time. Anything comparing
     * guide times with this log's takes them from here (Issue #397).
     */
    guideTimes(sessions) {
        let previous = null;
        return new Map(sessions.map(session => {
            const start = this.toEveningClock(Phd2LogParser._parsePhd2Time(session.startTime), previous);
            const end = this.toEveningClock(Phd2LogParser._parsePhd2Time(session.endTime), start ?? previous);
            previous = end ?? start ?? previous;
            return [session, { start, end }];
        }));
    },

    /**
     * The instant of a parsed log time at the night's location. After a
     * clock change the evening's clock runs on unbroken from the log's
     * start, so the instant follows from there (Issue #397).
     */
    toInstant(date, location) {
        const change = this.clockChange;
        if (!change) return TimeUtils.wallClockToInstant(date, location);
        return new Date(TimeUtils.wallClockToInstant(change.logStart, location).getTime() + (date - change.logStart));
    },

    // -------------------------------------------------------------------------
    // Unmatched-line collection (#233 item 2)
    // -------------------------------------------------------------------------

    // Every line pattern catalogued in log-format-survey.md §2 for ASIAir
    // Autorun logs. Deliberately sourced from that survey document (design
    // principle P2 — prefer the log's self-description) rather than
    // reverse-engineered from this file's own extraction branches. Not
    // anchored to line start with `^` — lines carry a variable-width
    // leading timestamp ("2026/07/24 02:39:34 ...") that some marker lines
    // omit, matching how the rest of this file already tests lines via
    // .includes()/.match() without anchoring.
    _KNOWN_ASIAIR_LINE_PATTERNS: [
        // 2.1 Structural / lifecycle
        /Log enabled at \d/,
        /Log disabled at \d/,
        /Log closed at \d/,
        /\[Autorun\|Begin\] .+ Start/,
        /\[Autorun\|End\] Finish Autorun/,
        /\[Autorun\|End\] Pause Autorun/,
        /Stop Autorun Manually/,
        /Plan Tonight Start/,
        /Plan Tonight Finish/,
        /Pause Plan Tonight/,
        /Shutdown ASIAIR/,
        /First delay \d+s Start/,
        // 2.2 Target and framing
        /Target RA:/,
        /Mount slews to target position:/,
        /Solve succeeded:/,
        /Plate Solve/,
        /\[AutoCenter\|Begin\] Auto-Center \d+#/,
        /\[AutoCenter\|End\] The target is centered/,
        /\[AutoCenter\|End\] Too far from center/,
        /\[AutoCenter\|End\] Mount slews failed/,
        /\[AutoCenter\|End\] Plate Solve failed/,
        /Exposure \d+\.?\d*m?s$/, // plate-solve frame — no "image N#" suffix
        // 2.3 Imaging
        /Shooting \d+ light frames/,
        /Shooting \d+ flat frames/,
        /Shooting \d+ dark frames/,
        /Shooting \d+ bias frames/,
        /Exposure \d+\.?\d*m?s image \d+#/,
        /Download failed/,
        // 2.4 Autofocus
        /\[AutoFocus\|Begin\] Run AF/,
        /\[AutoFocus\|End\] Auto focus succeeded/,
        /\[AutoFocus\|End\] Auto focus failed/,
        /Auto focus succeeded, the focused position is/,
        /Auto focus failed, EAF returns to the position/,
        /Cancel AF Manually/,
        /Find Focus Star/,
        /Find Focus Star: detect and calculate star size/,
        /Find Focus Star: finding appropriate stars/,
        /Find Focus Star: not found Focus Star/,
        /Calculate V-Curve/,
        /Calculate V-Curve\s*:\s*detect and calculate star size/,
        /Calculate V-Curve\s*:\s*detect star failed/,
        /Find Focus Point/,
        /Calculate Focus Point: detect and calculate star size/,
        /Find Focus Point: Upper limit of data point/,
        // 2.5 Guiding
        /\[Guide\] Settle Done/,
        /\[Guide\] Dither Settle/,
        /\[Guide\] Dither(?! Settle)/,
        /\[Guide\] ReSelect Guide star/,
        /\[Guide\] Start Guiding/,
        /\[Guide\] Stop Guiding/,
        /\[Guide\] Guide Settle/,
        /\[Guide\] Select Guide Star failed/,
        /\[Guide\] Guide star lost/,
        /\[Guide\] Settle Timeout/,
        /\[Guide\] Settle failed/,
        /\[Guide\] Start Calibrating/,
        /\[Guide\] Calibrate Success/,
        /\[Guide\] Stop Looping and Guiding/,
        /\[Guide\] Stop Looping(?! and Guiding)/,
        /\[Guide\] Start Tracking failed/,
        // 2.6 Mount and meridian
        /Start Tracking/,
        /Stop Tracking/,
        /Wait for Mount Settle/,
        /Mount GoTo Home POS/,
        /\[Meridian Flip\|Begin\] Wait/,
        /Meridian Flip \d+# Start/,
        /\[Meridian Flip\|End\] Meridian Flip succeeded/,
        /"ZWO\d+" is Disconnected/,
    ],

    // Single pass over the raw (untrimmed) line array — classification
    // only, read-only relative to every extraction pass elsewhere in this
    // file. Blank lines are structural separators, not content, and are
    // skipped rather than flagged. A nonzero result isn't necessarily a
    // defect in this corpus's logs; per the standing delivery note, a
    // clean 0 corpus-wide isn't expected until all of Phase 2 has landed —
    // this is the mechanism that will catch a *future* firmware change,
    // not a claim that today's coverage is already complete.
    _findUnmatchedLines(lines) {
        const unmatched = [];
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line === '') continue;
            const matched = this._KNOWN_ASIAIR_LINE_PATTERNS.some(p => p.test(line));
            if (!matched) unmatched.push({ lineNo: i + 1, text: line });
        }
        return unmatched;
    },

    /**
     * Extract only lines belonging to light frame autorun sessions.
     * Skips any autorun session that shoots flat, dark, or bias frames.
     */
    _extractLightFrameLines(lines) {
        const result = [];
        let inSession = false;
        let sessionIsLight = false;
        let sessionLines = [];

        for (const line of lines) {
            if (line.includes('[Autorun|Begin]')) {
                inSession = true;
                sessionIsLight = false;
                sessionLines = [line];
                continue;
            }

            if (inSession) {
                sessionLines.push(line);

                if (line.match(/Shooting \d+ light frames/)) {
                    sessionIsLight = true;
                }

                if (line.includes('[Autorun|End]')) {
                    if (sessionIsLight) {
                        result.push(...sessionLines);
                    }
                    inSession = false;
                    sessionLines = [];
                }
            } else {
                // Lines outside any autorun session (log header etc.)
                result.push(line);
            }
        }

        // Handle unclosed session at end of file
        if (inSession && sessionIsLight) {
            result.push(...sessionLines);
        }

        return result;
    },

    // -------------------------------------------------------------------------
    // Extraction helpers
    // -------------------------------------------------------------------------

    // The night's evening date, as the Imaging Log names it, from the log's
    // first time ("Log enabled at" included): a log starting before
    // NIGHT_BOUNDARY_HOUR belongs to the night before (Issue #396)
    _extractDate(lines) {
        for (const line of lines) {
            const m = line.match(/^(?:Log enabled at )?(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):/);
            if (m) {
                const [, year, month, day, hour] = m.map(Number);
                const before = hour < APP_CONFIG.NIGHT_BOUNDARY_HOUR ? 1 : 0;
                return new Date(Date.UTC(year, month - 1, day - before)).toISOString().slice(0, 10);
            }
        }
        return '';
    },

    // Actual wall-clock span of the session — from [Autorun|Begin] to
    // [Autorun|End] (or, for a manually-stopped run, the last line in the
    // log with a parseable timestamp). Needed for Change 2's reconciliation
    // since totalTrackedS is a sum of individually-measured event
    // durations and can't be assumed to equal the real elapsed time.
    _extractWallClock(lines) {
        let start = null;
        let end = null;

        for (const line of lines) {
            if (line.includes('[Autorun|Begin]')) {
                start = this._parseTimestamp(line);
                break;
            }
        }

        for (let i = lines.length - 1; i >= 0; i--) {
            if (lines[i].includes('[Autorun|End]') || lines[i].includes('Stop Autorun Manually')) {
                end = this._parseTimestamp(lines[i]);
                break;
            }
        }
        if (!end) {
            for (let i = lines.length - 1; i >= 0; i--) {
                const t = this._parseTimestamp(lines[i]);
                if (t) { end = t; break; }
            }
        }

        return {
            start,
            end,
            wallClockS: (start && end) ? (end - start) / 1000 : null,
        };
    },

    _parseTimestamp(line) {
        return TimeUtils.parseWallClock(line);
    },

    // Single source of truth for recognizing a settle terminator line.
    // Returns 'done' | 'timeout' | 'failed', or null if the line isn't one.
    _matchSettleTerminator(line) {
        if (line.includes('[Guide] Settle Done')) return 'done';
        if (line.includes('[Guide] Settle Timeout')) return 'timeout';
        if (line.includes('[Guide] Settle failed')) return 'failed';
        return null;
    },

    // Scans forward from startIdx for the first line matchFn recognizes as a
    // terminator. Aborts as a parse failure — never absorbed silently — if a
    // stopSet line is hit first, or if elapsed time since baselineTime
    // exceeds timeLimitS. Lines that match neither are ignored as noise
    // (e.g. an unrelated mid-imaging "Guide star lost" inside a dither's own
    // settle window is common in the corpus and must not abort the scan).
    _scanForwardBounded(lines, startIdx, baselineTime, { matchFn, stopSet, timeLimitS }) {
        for (let j = startIdx; j < lines.length; j++) {
            const line = lines[j];
            const matched = matchFn(line);
            if (matched) {
                const t = this._parseTimestamp(line);
                const elapsedS = baselineTime && t ? (t - baselineTime) / 1000 : null;
                if (elapsedS !== null && elapsedS > timeLimitS) {
                    return { found: false, reason: 'timeout_exceeded', line: j, elapsedS };
                }
                return { found: true, matched, line: j, elapsedS };
            }
            if (stopSet.some(p => line.includes(p))) {
                return { found: false, reason: 'stopped', line: j };
            }
            const t = this._parseTimestamp(line);
            if (baselineTime && t && (t - baselineTime) / 1000 > timeLimitS) {
                return { found: false, reason: 'timeout_exceeded', line: j };
            }
        }
        return { found: false, reason: 'eof', line: lines.length };
    },

    // Stop set shared by all bounded settle scans — if any of these appear
    // before a terminator, the scan aborts rather than absorbing whatever
    // it happens to find later.
    SETTLE_SCAN_STOP_SET: ['Exposure', '[AutoFocus|Begin]', '[Autorun|', 'Log disabled'],

    // A flip that never logs [Meridian Flip|End] (Autorun stopped during the
    // wait, the mount lost, the log cut off) ends its scan at one of these,
    // at the first line that only comes after a flip (a sub, an autofocus,
    // guiding or a dither, which are then still read), or after
    // ASIAIR_FLIP_SCAN_TIMEOUT_S, rather than at the end of the log
    // (Issue #319). Only plate solves and slews come between a flip's
    // begin and end lines in the corpus. Returns 'stopped',
    // 'imaging_resumed', 'timeout_exceeded' or null.
    FLIP_SCAN_STOP_SET: ['[Autorun|End]', '[Autorun|Begin]', 'Stop Autorun Manually', 'Log disabled'],
    FLIP_SCAN_RESUMED_PATTERNS: [/Exposure \d+\.?\d*m?s image \d+#/, /\[AutoFocus\|Begin\]/, /\[Guide\] Start Guiding/, /\[Guide\] Dither/],

    _flipScanStop(line, pauseStart) {
        if (this.FLIP_SCAN_STOP_SET.some(p => line.includes(p))) return 'stopped';
        if (this.FLIP_SCAN_RESUMED_PATTERNS.some(p => p.test(line))) return 'imaging_resumed';
        const t = this._parseTimestamp(line);
        if (pauseStart && t && (t - pauseStart) / 1000 > APP_CONFIG.ASIAIR_FLIP_SCAN_TIMEOUT_S) return 'timeout_exceeded';
        return null;
    },

    // -------------------------------------------------------------------------
    // Event extraction
    // -------------------------------------------------------------------------

    _extractEvents(lines) {
        const events = [];
        const parseFailures = [];
        let i = 0;

        while (i < lines.length) {
            const line = lines[i];

            // --- Autofocus ---
            if (line.includes('[AutoFocus|Begin]')) {
                const afStart = this._parseTimestamp(line);
                let afEnd = null;
                let settleEnd = null;
                let settleOutcome = null;
                let calLine = -1;
                let j = i + 1;

                while (j < lines.length) {
                    if (lines[j].includes('[AutoFocus|End]')) {
                        afEnd = this._parseTimestamp(lines[j]);
                    }
                    if (lines[j].includes('[Guide] Start Calibrating')) {
                        calLine = j;
                        break;
                    }
                    if (afEnd) {
                        const terminator = this._matchSettleTerminator(lines[j]);
                        if (terminator) {
                            const t = this._parseTimestamp(lines[j]);
                            const elapsedS = t ? (t - afEnd) / 1000 : null;
                            if (elapsedS !== null && elapsedS > APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S) {
                                parseFailures.push({
                                    type: 'af_settle', reason: 'timeout_exceeded',
                                    start: afStart, startLine: i + 1, atLine: j + 1, elapsedS,
                                });
                                // Fall back to afEnd rather than absorb an inflated duration
                            } else {
                                settleEnd = t;
                                settleOutcome = terminator;
                            }
                            break;
                        }
                    }
                    if (j > i + 1 && (
                        lines[j].includes('[AutoFocus|Begin]') ||
                        lines[j].match(/Exposure \d+\.?\d*m?s image \d+#/) ||
                        lines[j].includes('[Meridian Flip|Begin]')
                    )) break;
                    j++;
                }

                const end = settleEnd || afEnd;
                if (afStart && end) {
                    events.push({
                        type: 'autofocus',
                        start: afStart,
                        end: end,
                        durationS: (end - afStart) / 1000,
                        settleOutcome: settleOutcome, // 'done' | 'timeout' | 'failed' | null (no settle attempted or unresolved)
                    });
                }
                i = calLine >= 0 ? calLine : j + 1;
                continue;
            }

            // --- Guide Calibration (after meridian flip) ---
            if (line.includes('[Guide] Start Calibrating')) {
                const calStart = this._parseTimestamp(line);
                const result = this._scanForwardBounded(lines, i + 1, calStart, {
                    matchFn: (l) => this._matchSettleTerminator(l),
                    stopSet: this.SETTLE_SCAN_STOP_SET,
                    timeLimitS: APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S,
                });

                if (result.found) {
                    const settleEnd = this._parseTimestamp(lines[result.line]);
                    if (calStart && settleEnd) {
                        events.push({
                            type: 'guide_calibration',
                            start: calStart,
                            end: settleEnd,
                            durationS: (settleEnd - calStart) / 1000,
                            outcome: result.matched,
                        });
                    }
                    i = result.line + 1;
                } else {
                    parseFailures.push({
                        type: 'guide_calibration_settle', reason: result.reason,
                        start: calStart, startLine: i + 1, atLine: result.line + 1,
                    });
                    i = result.line;
                }
                continue;
            }

            // --- Pre-flip pause ---
            if (line.includes('[Meridian Flip|Begin]')) {
                const pauseStart = this._parseTimestamp(line);
                let flipStart = null;
                let flipEnd = null;
                let stopReason = null;
                let j = i + 1;

                while (j < lines.length) {
                    // Any flip number, as the runs pipeline reads it (Issue #436)
                    if (/Meridian Flip \d+# Start/.test(lines[j])) {
                        flipStart = this._parseTimestamp(lines[j]);
                    }
                    if (lines[j].includes('[Meridian Flip|End]')) {
                        flipEnd = this._parseTimestamp(lines[j]);
                        break;
                    }
                    stopReason = this._flipScanStop(lines[j], pauseStart);
                    if (stopReason) break;
                    j++;
                }

                if (pauseStart && flipStart) {
                    events.push({
                        type: 'preflight_pause',
                        start: pauseStart,
                        end: flipStart,
                        durationS: (flipStart - pauseStart) / 1000
                    });
                }
                if (flipStart && flipEnd) {
                    events.push({
                        type: 'meridian_flip',
                        start: flipStart,
                        end: flipEnd,
                        durationS: (flipEnd - flipStart) / 1000
                    });
                }
                if (flipEnd) {
                    i = j + 1;
                } else {
                    // The stopping line is still handled (Issue #319)
                    parseFailures.push({
                        type: 'meridian_flip', reason: stopReason ?? 'eof',
                        start: pauseStart, startLine: i + 1, atLine: j + 1,
                    });
                    i = j;
                }
                continue;
            }

            // --- Dither ---
            if (line.includes('[Guide] Dither') && !line.includes('Settle')) {
                const ditherStart = this._parseTimestamp(line);
                const result = this._scanForwardBounded(lines, i + 1, ditherStart, {
                    matchFn: (l) => this._matchSettleTerminator(l),
                    stopSet: this.SETTLE_SCAN_STOP_SET,
                    timeLimitS: APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S,
                });

                if (result.found) {
                    const settleEnd = this._parseTimestamp(lines[result.line]);
                    if (ditherStart && settleEnd) {
                        events.push({
                            type: 'dither',
                            start: ditherStart,
                            end: settleEnd,
                            durationS: (settleEnd - ditherStart) / 1000,
                            outcome: result.matched,
                            affectedImg: result.matched !== 'done'
                                ? this._affectedImgAfterLine(lines, result.line)
                                : null,
                        });
                    }
                    i = result.line + 1;
                } else {
                    parseFailures.push({
                        type: 'dither_settle', reason: result.reason,
                        start: ditherStart, startLine: i + 1, atLine: result.line + 1,
                    });
                    i = result.line;
                }
                continue;
            }

            // --- Imaging blocks ---
            if (line.match(/Exposure \d+\.?\d*m?s image \d+#/)) {
                const blockStart = this._parseTimestamp(line);
                // A damaged sub line with no readable time is left out and
                // counted, rather than stopping the parse (Issue #408)
                if (!blockStart) {
                    parseFailures.push({ type: 'untimed_sub', atLine: i + 1 });
                    i++;
                    continue;
                }
                const firstImgNum = parseInt(line.match(/image (\d+)#/)[1]);
                let lastImgNum = firstImgNum;
                let blockEnd = null;
                // A block can span a plan change, so it ends with its last
                // sub's own exposure, not its first's (issue #281)
                let lastExposure = this._extractExposureFromLine(line);
                let j = i + 1;

                while (j < lines.length) {
                    const nextLine = lines[j];

                    // Dither — capture as top-level event
                    if (nextLine.includes('[Guide] Dither') && !nextLine.includes('Settle')) {
                        const ditherStart = this._parseTimestamp(nextLine);
                        const result = this._scanForwardBounded(lines, j + 1, ditherStart, {
                            matchFn: (l) => this._matchSettleTerminator(l),
                            stopSet: this.SETTLE_SCAN_STOP_SET,
                            timeLimitS: APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S,
                        });

                        if (result.found) {
                            const ditherEnd = this._parseTimestamp(lines[result.line]);
                            if (ditherStart && ditherEnd) {
                                events.push({
                                    type: 'dither',
                                    start: ditherStart,
                                    end: ditherEnd,
                                    durationS: (ditherEnd - ditherStart) / 1000,
                                    outcome: result.matched,
                                    affectedImg: result.matched !== 'done'
                                        ? this._affectedImgAfterLine(lines, result.line)
                                        : null,
                                });
                            }
                            j = result.line + 1;
                        } else {
                            parseFailures.push({
                                type: 'dither_settle', reason: result.reason,
                                start: ditherStart, startLine: j + 1, atLine: result.line + 1,
                            });
                            j = result.line;
                        }
                        continue;
                    }

                    // Another exposure in this block
                    const imgMatch = nextLine.match(/Exposure \d+\.?\d*m?s image (\d+)#/);
                    if (imgMatch) {
                        const subStart = this._parseTimestamp(nextLine);
                        if (subStart) {
                            lastImgNum = parseInt(imgMatch[1]);
                            blockEnd = subStart;
                            lastExposure = this._extractExposureFromLine(nextLine);
                        } else {
                            parseFailures.push({ type: 'untimed_sub', atLine: j + 1 });
                        }
                        j++;
                        continue;
                    }

                    // Block ends at next AF, flip pause, or end of log
                    if (nextLine.includes('[AutoFocus|Begin]') ||
                        nextLine.includes('[Meridian Flip|Begin]') ||
                        nextLine.includes('[Autorun|End]')) {
                        break;
                    }

                    j++;
                }

                // The last sub runs its full exposure unless the block was
                // cut first: it ends no later than the line that closed it,
                // or the log's last time (Issue #461)
                const exposureEnd = new Date((blockEnd ?? blockStart).getTime() + lastExposure * 1000);
                const cutAt = this._lastTimeAtOrBefore(lines, Math.min(j, lines.length - 1), i);
                const trueBlockEnd = cutAt && cutAt < exposureEnd && cutAt >= (blockEnd ?? blockStart) ? cutAt : exposureEnd;

                events.push({
                    type: 'imaging',
                    start: blockStart,
                    end: trueBlockEnd,
                    firstImg: firstImgNum,
                    lastImg: lastImgNum,
                    subCount: lastImgNum - firstImgNum + 1,
                    durationS: (trueBlockEnd - blockStart) / 1000
                });

                i = j;
                continue;
            }

            i++;
        }

        return { events, parseFailures };
    },

    // The time of the last line at or before index that has one, looking no
    // further back than floor; null when none does
    _lastTimeAtOrBefore(lines, index, floor) {
        for (let k = index; k >= floor; k--) {
            const t = this._parseTimestamp(lines[k]);
            if (t) return t;
        }
        return null;
    },

    // A sub's exposure in seconds, from "Exposure 300.0s" or, since
    // 2026-05-11, "Exposure 258.3ms" (#230 item 3, Issue #436)
    _extractExposureFromLine(line) {
        const m = line.match(/Exposure ([\d.]+)(m?s)\b/);
        if (!m) return APP_CONFIG.LOG_ANALYSIS.ASIAIR_DEFAULT_EXPOSURE_S;
        const value = parseFloat(m[1]);
        return m[2] === 'ms' ? value / 1000 : value;
    },

    // ELR.p1-3 Change 4: a settle timeout/failed dither means the next
    // exposure began before the guider actually settled. The affected image
    // number is read directly from the log line immediately after the
    // terminator — imaging blocks span multiple dithers internally (a
    // dither doesn't end the enclosing block), so there's no separate
    // 'imaging' event to correlate to; the raw line is the only place this
    // specific image number is recorded.
    _affectedImgAfterLine(lines, terminatorLineIdx) {
        const next = lines[terminatorLineIdx + 1];
        if (!next) return null;
        const m = next.match(/Exposure \d+\.?\d*m?s image (\d+)#/);
        return m ? parseInt(m[1]) : null;
    },

    // -------------------------------------------------------------------------
    // Multi-run extraction (#229)
    // -------------------------------------------------------------------------

    // Splits the full (unfiltered) line list into one segment per
    // [Autorun|Begin] -> [Autorun|End] lifecycle, regardless of frame kind.
    // Unlike _extractLightFrameLines (which discards non-light sessions and
    // concatenates the survivors into one blob), this preserves every
    // session as its own segment — the fix for the multi-target/multi-run
    // bug (9 of 25 corpus logs, worst case 2026-06-05: 8 light runs across
    // 4 targets merged into a single reported target today).
    _extractRunSegments(allLines) {
        const segments = [];
        let current = null;

        for (const line of allLines) {
            if (line.includes('[Autorun|Begin]')) {
                if (current) {
                    // Unclosed run before the next Begin — truncated
                    const lastTs = [...current.lines].reverse()
                        .map(l => this._parseTimestamp(l)).find(Boolean);
                    current.endedAt = lastTs || current.startedAt;
                    current.endReason = 'truncated';
                    segments.push(current);
                }
                // Non-greedy capture, not \S+ — #229 used \S+ here, which
                // truncates multi-word targets like "DQ Piscium" and
                // "NGC 1333" at the first space (log-format-survey.md §2.2).
                // Fixed here as part of #230 item 1, since normalization
                // downstream can't recover a name that was already cut off
                // at capture time.
                const m = line.match(/\[Autorun\|Begin\]\s+(.+?)\s+Start/);
                current = {
                    lines: [line],
                    startedAt: this._parseTimestamp(line),
                    rawTarget: m ? m[1] : 'Unknown',
                    endedAt: null,
                    endReason: null,
                };
                continue;
            }

            if (current) {
                current.lines.push(line);

                if (line.includes('[Autorun|End]')) {
                    current.endedAt = this._parseTimestamp(line);
                    current.endReason = line.includes('Pause Autorun') ? 'pause' : 'finish';
                    if (current.lines.some(l => l.includes('Stop Autorun Manually'))) {
                        current.endReason = 'manualStop';
                    }
                    segments.push(current);
                    current = null;
                }
            }
        }

        // Unclosed run at end of file
        if (current) {
            const lastTs = [...current.lines].reverse()
                .map(l => this._parseTimestamp(l)).find(Boolean);
            current.endedAt = lastTs || current.startedAt;
            current.endReason = 'truncated';
            segments.push(current);
        }

        return segments;
    },

    // rawTarget is checked first: FOV/test runs are non-science regardless
    // of what frame type they happen to shoot (2026-07-23's FOV run shoots
    // "flat frames" but is a framing run, not a calibration run) — #230
    // item 1.
    _extractRunKind(lines, rawTarget) {
        const t = (rawTarget || '').trim().toLowerCase();
        if (t === 'fov' || t === 'test') return 'framing';

        for (const line of lines) {
            if (line.match(/Shooting \d+ light frames/)) return 'light';
            if (line.match(/Shooting \d+ flat frames/)) return 'flat';
            if (line.match(/Shooting \d+ dark frames/)) return 'dark';
            if (line.match(/Shooting \d+ bias frames/)) return 'bias';
        }
        return 'unknown';
    },

    // Collapses the inconsistent-spacing catalog forms observed in the
    // corpus (M 1/M1, C 49/C49, NGC 4565/NGC4565) to a single canonical
    // form. Deliberately a whitelist of known prefixes rather than a
    // generic letter+digit rule — a generic rule would incorrectly split
    // "Sh2-101" into "Sh2 -101". Multi-word names (DQ Piscium, NGC 1333)
    // and anything else pass through unchanged beyond whitespace collapse.
    // #230 item 1.
    _normalizeTarget(rawTarget) {
        if (!rawTarget) return 'Unknown';
        const collapsed = rawTarget.replace(/\s+/g, ' ').trim();
        const m = collapsed.match(/^(M|NGC|IC|C)\s?(\d+)$/i);
        if (m) return `${m[1].toUpperCase()} ${m[2]}`;
        return collapsed;
    },

    _extractRunPlannedFrames(lines) {
        for (const line of lines) {
            const m = line.match(/Shooting (\d+) (?:light|flat|dark|bias) frames/);
            if (m) return parseInt(m[1]);
        }
        return null;
    },

    _extractBinning(lines) {
        for (const line of lines) {
            const m = line.match(/Shooting \d+ \S+ frames,.*Bin(\d+)/);
            if (m) return parseInt(m[1]);
        }
        return null;
    },

    // Run-scoped exposure value, generalized beyond #229's light-frame-only
    // version: handles flat runs (not just light), ms units, and
    // "auto-exposure" (no numeric value at all) — #230 item 3.
    _extractRunExposure(lines) {
        for (const line of lines) {
            const m = line.match(/Shooting \d+ \S+ frames, (?:exposure ([\d.]+)(m?s)|(auto-exposure))/);
            if (m) {
                if (m[3]) return { exposureS: null, exposureIsAuto: true };
                const value = parseFloat(m[1]);
                const exposureS = m[2] === 'ms' ? value / 1000 : value;
                return { exposureS, exposureIsAuto: false };
            }
        }
        return { exposureS: null, exposureIsAuto: false };
    },

    // RA/DEC capture with two sources, tried in order: the "Target RA:"
    // line (preferred — the originally commanded target), falling back to
    // "Mount slews to target position:" when no Target RA line exists in
    // this run's segment. The fallback matters in practice: on
    // multi-target Plan Tonight nights, ASIAir only logs "Target RA:" once
    // near the first slew of the night and never restates it on later
    // target switches within the same session — the only place several
    // corpus runs' coordinates appear at all is the slew line. This is
    // also where the corpus's only negative-DEC occurrences actually live
    // (2026-06-05's M12/M10 runs) — #230 item 3.
    // Times of the run's "Target RA:" lines. Logged mid-run, one marks a
    // re-target between two subs, so measureSubGap leaves that pair out
    // (issue #340)
    _extractRetargetTimes(lines) {
        return lines.filter(line => line.includes('Target RA:'))
            .map(line => this._parseTimestamp(line)).filter(Boolean);
    },

    // A Dec from its written parts. The sign is read from the text: -0°12'30"
    // has none left once "-0" is a number (Issue #521)
    _decDegrees(degrees, minutes, seconds) {
        const size = Math.abs(parseInt(degrees)) + parseInt(minutes) / 60 + parseInt(seconds) / 3600;
        return degrees.startsWith('-') ? -size : size;
    },

    _extractCoords(lines) {
        const patterns = [
            /Target RA:(\d+)h(\d+)m(\d+)s\s+DEC:([+-]?\d+)°(\d+)'(\d+)"/,
            /Mount slews to target position:\s*RA:(\d+)h(\d+)m(\d+)s\s*DEC:([+-]?\d+)°(\d+)'(\d+)"/,
        ];
        for (const line of lines) {
            for (const pattern of patterns) {
                const m = line.match(pattern);
                if (m) {
                    const raHours = parseInt(m[1]) + parseInt(m[2]) / 60 + parseInt(m[3]) / 3600;
                    return { raHours, decDeg: this._decDegrees(m[4], m[5], m[6]) };
                }
            }
        }
        return null;
    },

    // Builds ImagingBlock[] (with nested Sub[]) for a single light-kind run.
    // sequenceNo is monotonic across the whole log (this._blockSeqCounter is
    // reset once in parse(), not per run) per design doc §4.1. Sub fields
    // that depend on dither/settle events (aborted, duplicateOf,
    // settledAtStart, precedingDither) are neutral placeholders here —
    // populating them from real event data is issue 230's job.
    _extractImagingBlocks(lines) {
        const blocks = [];
        let i = 0;

        while (i < lines.length) {
            const line = lines[i];

            if (line.match(/Exposure \d+\.?\d*m?s image \d+#/)) {
                const subs = [];
                const untimedSubs = [];
                let j = i;

                while (j < lines.length) {
                    const nextLine = lines[j];

                    if (nextLine.includes('[Guide] Dither') && !nextLine.includes('Settle')) {
                        const ditherStart = this._parseTimestamp(nextLine);
                        const result = this._scanForwardBounded(lines, j + 1, ditherStart, {
                            matchFn: (l) => this._matchSettleTerminator(l),
                            stopSet: this.SETTLE_SCAN_STOP_SET,
                            timeLimitS: APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S,
                        });
                        j = result.found ? result.line + 1 : result.line;
                        continue;
                    }

                    const imgMatch = nextLine.match(/Exposure \d+\.?\d*m?s image (\d+)#/);
                    // A sub with no readable time is left out, as the events
                    // pipeline counts it (Issue #408)
                    if (imgMatch && !this._parseTimestamp(nextLine)) {
                        // Kept aside so the invariants know why it's missing,
                        // and where it fell among the timed subs (Issue #460)
                        untimedSubs.push({
                            imageNo: parseInt(imgMatch[1]),
                            exposureS: this._extractExposureFromLine(nextLine),
                            timedBefore: subs.length,
                        });
                        j++;
                        continue;
                    }
                    if (imgMatch) {
                        subs.push({
                            imageNo: parseInt(imgMatch[1]),
                            sequenceNo: this._blockSeqCounter++,
                            startedAt: this._parseTimestamp(nextLine),
                            exposureS: this._extractExposureFromLine(nextLine),
                            aborted: false,
                            duplicateOf: null,
                            settledAtStart: true,
                            precedingDither: null,
                        });
                        j++;
                        continue;
                    }

                    if (nextLine.includes('[AutoFocus|Begin]') ||
                        nextLine.includes('[Meridian Flip|Begin]') ||
                        nextLine.includes('[Autorun|End]')) {
                        break;
                    }

                    j++;
                }

                if (subs.length > 0) {
                    const lastSub = subs[subs.length - 1];
                    // A stop, flip or autofocus during the last exposure ends
                    // the block, as in the events pipeline (Issue #461)
                    const exposureEnd = new Date(lastSub.startedAt.getTime() + lastSub.exposureS * 1000);
                    const cutAt = this._lastTimeAtOrBefore(lines, Math.min(j, lines.length - 1), i);
                    const endedAt = cutAt && cutAt < exposureEnd && cutAt >= lastSub.startedAt ? cutAt : exposureEnd;
                    blocks.push({
                        firstImageNo: subs[0].imageNo,
                        lastImageNo: lastSub.imageNo,
                        startedAt: subs[0].startedAt,
                        endedAt,
                        subs,
                        untimedSubs,
                        // Between two timed subs, so inside startedAt..endedAt
                        untimedInteriorSubs: untimedSubs.filter(u => u.timedBefore > 0 && u.timedBefore < subs.length),
                    });
                }

                i = j;
                continue;
            }

            i++;
        }

        return blocks;
    },

    // D4 (design doc, corrected — #230 item 10): truncation is the primary
    // signal, not duplicate image numbering. A sub is flagged when the gap
    // to whatever comes next (the following sub, or the run's own end for
    // the last sub in the run) is measurably shorter than its configured
    // exposure — the log never states completion explicitly, only start
    // times, so truncation has to be inferred from that gap. duplicateOf
    // is corroborating evidence only, and is scoped within this run's own
    // image numbering (ASIAir restarts numbering per run, so a retry that
    // lands in a *different* AutorunRun — as happened on 2026-07-23's
    // image 43 — isn't linked here; see delivery notes).
    _flagTruncatedSubs(blocks, runEndedAt) {
        const allSubs = [];
        blocks.forEach(b => allSubs.push(...b.subs));

        for (let i = 0; i < allSubs.length; i++) {
            const sub = allSubs[i];
            const nextStart = (i + 1 < allSubs.length) ? allSubs[i + 1].startedAt : runEndedAt;
            if (!nextStart || !sub.startedAt || !sub.exposureS) continue;
            const elapsedS = (nextStart - sub.startedAt) / 1000;
            if (elapsedS < sub.exposureS * APP_CONFIG.LOG_ANALYSIS.ASIAIR_ABORTED_SUB_FRACTION) {
                sub.aborted = true;
            }
        }

        const firstTruncatedByImageNo = new Map();
        for (const sub of allSubs) {
            if (sub.aborted && !firstTruncatedByImageNo.has(sub.imageNo)) {
                firstTruncatedByImageNo.set(sub.imageNo, sub);
            } else if (firstTruncatedByImageNo.has(sub.imageNo) && sub !== firstTruncatedByImageNo.get(sub.imageNo)) {
                sub.duplicateOf = firstTruncatedByImageNo.get(sub.imageNo).sequenceNo;
            }
        }
    },

    // Assembles one AutorunRun from a raw segment.
    _buildAutorunRun(segment, index) {
        const lines = segment.lines;
        const kind = this._extractRunKind(lines, segment.rawTarget);
        const { exposureS, exposureIsAuto } = this._extractRunExposure(lines);
        const blocks = kind === 'light' ? this._extractImagingBlocks(lines) : [];
        if (kind === 'light') this._flagTruncatedSubs(blocks, segment.endedAt);

        const events = [...this._extractRunEvents(lines), ...this._extractGuideFailureEvents(lines)]
            .sort((a, b) => (a.start || a.at || a.startedAt) - (b.start || b.at || b.startedAt));

        return {
            index,
            rawTarget: segment.rawTarget,
            target: this._normalizeTarget(segment.rawTarget),
            kind,
            plannedFrames: this._extractRunPlannedFrames(lines),
            exposureS,
            exposureIsAuto,
            binning: this._extractBinning(lines),
            coords: this._extractCoords(lines),
            startedAt: segment.startedAt,
            endedAt: segment.endedAt,
            endReason: segment.endReason,
            blocks,
            events,
            retargetTimes: this._extractRetargetTimes(lines),
        };
    },

    // -------------------------------------------------------------------------
    // Per-run event extraction (#230)
    // -------------------------------------------------------------------------

    _parseAfTrigger(line) {
        if (line.includes('Run AF before Autorun start')) return 'preRun';
        if (line.includes('Run AF after Auto Meridian filpped')) return 'postFlip'; // sic — ASIAir's own typo
        if (line.includes('Run AF when temperature changed')) return 'temperature';
        if (line.includes('Run AF ') && line.includes('hours later')) return 'interval';
        return 'manual';
    },

    // Either "temperature 14.8℃" (interval/preRun/postFlip triggers) or
    // "2.4℃ changed to 14.8℃" (temperature trigger) — either way the LAST
    // °C value on the line is the temperature at trigger time, below zero
    // with either minus sign (Issue #515).
    _parseAfTemperature(line) {
        const matches = [...line.matchAll(/([-−]?[\d.]+)℃/g)];
        if (matches.length === 0) return null;
        return parseFloat(matches[matches.length - 1][1].replace('−', '-'));
    },

    // Rich per-run event extraction: autofocus (item 4), guide calibration
    // (carried through unchanged for completeness, not a named #230 item),
    // meridian flip with configuredWaitS/flipNumber (item 9), dither,
    // manual-stop/cancel-AF interventions (item 7), plate-solve/AutoCenter
    // (item 8), mount events (item 9), and guide recovery (item 6). Imaging
    // exposure lines are traversed (to still catch embedded dithers) but
    // never emit an event of their own — that data lives in blocks[]
    // instead, built separately by _extractImagingBlocks.
    _extractRunEvents(lines) {
        const events = [];
        let i = 0;

        while (i < lines.length) {
            const line = lines[i];

            // --- Autofocus ---
            if (line.includes('[AutoFocus|Begin]')) {
                const afStart = this._parseTimestamp(line);
                const trigger = this._parseAfTrigger(line);
                const temperatureC = this._parseAfTemperature(line);
                let afEnd = null;
                let settleEnd = null;
                let settleOutcome = null;
                let calLine = -1;
                let outcome = null;
                let focuserPosition = null;
                let achievedStarSize = null;
                const vCurve = [];
                const fineSweep = [];
                let j = i + 1;

                while (j < lines.length) {
                    const vMatch = lines[j].match(/Calculate V-Curve\s*:?\s*detect and calculate star size ([\d.]+)\s*,\s*EAF position (\d+)/);
                    if (vMatch) {
                        vCurve.push({ position: parseInt(vMatch[2]), starSize: parseFloat(vMatch[1]) });
                    }
                    const fMatch = lines[j].match(/Calculate Focus Point: detect and calculate star size ([\d.]+)\s*,\s*EAF position (\d+)/);
                    if (fMatch) {
                        fineSweep.push({ position: parseInt(fMatch[2]), starSize: parseFloat(fMatch[1]) });
                    }
                    const succeededMatch = lines[j].match(/Auto focus succeeded, the focused position is (\d+)/);
                    if (succeededMatch) {
                        focuserPosition = parseInt(succeededMatch[1]);
                        achievedStarSize = fineSweep.length > 0 ? fineSweep[fineSweep.length - 1].starSize : null;
                    }
                    if (lines[j].includes('Auto focus failed')) {
                        outcome = 'failed';
                        const fallbackMatch = lines[j].match(/returns to the position (\d+)/);
                        if (fallbackMatch) focuserPosition = parseInt(fallbackMatch[1]);
                    }
                    if (lines[j].includes('Cancel AF Manually')) {
                        outcome = 'cancelled';
                        events.push({ type: 'intervention', at: this._parseTimestamp(lines[j]), kind: 'cancelAf' });
                    }
                    if (lines[j].includes('[AutoFocus|End]')) {
                        afEnd = this._parseTimestamp(lines[j]);
                        if (!outcome) outcome = lines[j].includes('succeeded') ? 'success' : 'failed';
                    }
                    if (lines[j].includes('[Guide] Start Calibrating')) {
                        calLine = j;
                        break;
                    }
                    if (afEnd) {
                        const terminator = this._matchSettleTerminator(lines[j]);
                        if (terminator) {
                            const t = this._parseTimestamp(lines[j]);
                            const elapsedS = t ? (t - afEnd) / 1000 : null;
                            if (elapsedS === null || elapsedS <= APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S) {
                                settleEnd = t;
                                settleOutcome = terminator;
                            }
                            break;
                        }
                    }
                    if (j > i + 1 && (
                        lines[j].includes('[AutoFocus|Begin]') ||
                        lines[j].match(/Exposure \d+\.?\d*m?s image \d+#/) ||
                        lines[j].includes('[Meridian Flip|Begin]')
                    )) break;
                    j++;
                }

                const end = settleEnd || afEnd;
                if (afStart && end) {
                    events.push({
                        type: 'autofocus',
                        start: afStart,
                        end,
                        durationS: (end - afStart) / 1000,
                        trigger,
                        temperatureC,
                        outcome: outcome || 'success',
                        focuserPosition,
                        achievedStarSize,
                        settleOutcome,
                        vCurve,
                        fineSweep,
                    });
                }
                i = calLine >= 0 ? calLine : j + 1;
                continue;
            }

            // --- Guide Calibration (unchanged shape — not a named #230
            // item, carried through so events[] is complete) ---
            if (line.includes('[Guide] Start Calibrating')) {
                const calStart = this._parseTimestamp(line);
                const result = this._scanForwardBounded(lines, i + 1, calStart, {
                    matchFn: (l) => this._matchSettleTerminator(l),
                    stopSet: this.SETTLE_SCAN_STOP_SET,
                    timeLimitS: APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S,
                });
                if (result.found) {
                    const settleEnd = this._parseTimestamp(lines[result.line]);
                    if (calStart && settleEnd) {
                        events.push({
                            type: 'guide_calibration',
                            start: calStart,
                            end: settleEnd,
                            durationS: (settleEnd - calStart) / 1000,
                            outcome: result.matched,
                        });
                    }
                    i = result.line + 1;
                } else {
                    i = result.line;
                }
                continue;
            }

            // --- Meridian flip (merged pause+flip, configuredWaitS/flipNumber — item 9) ---
            if (line.includes('[Meridian Flip|Begin]')) {
                const pauseStart = this._parseTimestamp(line);
                // The seconds are left off when they're zero ("Wait 8min to Meridian Flip")
                const waitMatch = line.match(/Wait (\d+)min(?:(\d+)s)? to Meridian Flip/);
                const configuredWaitS = waitMatch ? parseInt(waitMatch[1]) * 60 + parseInt(waitMatch[2] ?? '0') : null;
                let flipStart = null;
                let flipEnd = null;
                let flipNumber = null;
                let j = i + 1;

                // The post-flip AutoCenter/plate-solve sequence consistently
                // falls *between* "Meridian Flip N# Start" and
                // "[Meridian Flip|End]" in the corpus (all 4 validation
                // logs) — without this check it was being silently
                // swallowed by this loop's own j++ fallthrough, the same
                // class of bug the guide-recovery fix addressed.
                while (j < lines.length) {
                    const flipMatch = lines[j].match(/Meridian Flip (\d+)# Start/);
                    if (flipMatch) {
                        flipStart = this._parseTimestamp(lines[j]);
                        flipNumber = parseInt(flipMatch[1]);
                    }
                    if (lines[j].includes('[Meridian Flip|End]')) {
                        flipEnd = this._parseTimestamp(lines[j]);
                        break;
                    }
                    if (lines[j].match(/\[AutoCenter\|Begin\] Auto-Center \d+#/)) {
                        const { event, nextIndex } = this._scanPlateSolve(lines, j);
                        if (event) events.push(event);
                        j = nextIndex;
                        continue;
                    }
                    if (this._flipScanStop(lines[j], pauseStart)) break;
                    j++;
                }

                events.push({
                    type: 'meridian_flip',
                    pauseStartedAt: pauseStart,
                    configuredWaitS,
                    flipStartedAt: flipStart,
                    flipEndedAt: flipEnd,
                    flipNumber,
                    // No failure string observed in the corpus (log-format-survey
                    // §2.6): a flip without its end line is 'interrupted' (Issue #319)
                    outcome: flipEnd ? 'succeeded' : 'interrupted',
                });
                i = flipEnd ? j + 1 : j;
                continue;
            }

            // --- Standalone dither ---
            if (line.includes('[Guide] Dither') && !line.includes('Settle')) {
                const ditherStart = this._parseTimestamp(line);
                const result = this._scanForwardBounded(lines, i + 1, ditherStart, {
                    matchFn: (l) => this._matchSettleTerminator(l),
                    stopSet: this.SETTLE_SCAN_STOP_SET,
                    timeLimitS: APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S,
                });
                if (result.found) {
                    const settleEnd = this._parseTimestamp(lines[result.line]);
                    if (ditherStart && settleEnd) {
                        events.push({
                            type: 'dither',
                            start: ditherStart,
                            end: settleEnd,
                            durationS: (settleEnd - ditherStart) / 1000,
                            outcome: result.matched,
                            affectedImg: result.matched !== 'done'
                                ? this._affectedImgAfterLine(lines, result.line)
                                : null,
                        });
                    }
                    i = result.line + 1;
                } else {
                    i = result.line;
                }
                continue;
            }

            // --- Intervention: manual stop (item 7) ---
            if (line.includes('Stop Autorun Manually')) {
                events.push({ type: 'intervention', at: this._parseTimestamp(line), kind: 'manualStop' });
                i++;
                continue;
            }
            if (line.includes('Cancel AF Manually')) {
                // Normally consumed inside the AF loop above; only reached
                // here if it appears outside any AF block.
                events.push({ type: 'intervention', at: this._parseTimestamp(line), kind: 'cancelAf' });
                i++;
                continue;
            }

            // --- Plate-solve / AutoCenter (item 8, top-level occurrence) —
            // see _scanPlateSolve below; also invoked from inside the
            // meridian-flip and imaging-block traversals, since that's
            // where almost every occurrence in the corpus actually lives. ---
            if (line.match(/\[AutoCenter\|Begin\] Auto-Center \d+#/)) {
                const { event, nextIndex } = this._scanPlateSolve(lines, i);
                if (event) events.push(event);
                i = nextIndex;
                continue;
            }

            // --- Mount events (item 9) ---
            if (line.match(/"ZWO\d+" is Disconnected/)) {
                events.push({ type: 'mount', at: this._parseTimestamp(line), kind: 'disconnected' });
                i++;
                continue;
            }
            if (line.includes('Mount GoTo Home POS')) {
                events.push({ type: 'mount', at: this._parseTimestamp(line), kind: 'gotoHome' });
                i++;
                continue;
            }
            if (line.includes('Start Tracking')) {
                events.push({ type: 'mount', at: this._parseTimestamp(line), kind: 'startTracking' });
                i++;
                continue;
            }
            if (line.includes('Stop Tracking')) {
                events.push({ type: 'mount', at: this._parseTimestamp(line), kind: 'stopTracking' });
                i++;
                continue;
            }

            // --- Guide recovery (item 6, top-level occurrence) — see
            // _scanGuideRecovery below; this same scan is also invoked from
            // inside the imaging-block traversal, since that's actually
            // where almost every occurrence in the corpus lives. ---
            if (line.includes('[Guide] Guide star lost')) {
                const { event, nextIndex } = this._scanGuideRecovery(lines, i);
                if (event) events.push(event);
                i = nextIndex;
                continue;
            }

            // --- Imaging block — skip; blocks[] already captures this via
            // _extractImagingBlocks, but embedded dithers AND guide-recovery
            // cycles must still be captured as events here (same
            // traversal as legacy _extractEvents uses internally). This
            // matters: in the M64 2026-05-11 log almost every "Guide star
            // lost" occurs *between* two exposure lines within a block, not
            // at the top level — an earlier version of this scan only
            // checked for it outside imaging blocks and silently swallowed
            // all of them via this branch's own j++ fallthrough. ---
            if (line.match(/Exposure \d+\.?\d*m?s image \d+#/)) {
                let j = i + 1;
                while (j < lines.length) {
                    const nextLine = lines[j];

                    if (nextLine.includes('[Guide] Dither') && !nextLine.includes('Settle')) {
                        const ditherStart = this._parseTimestamp(nextLine);
                        const result = this._scanForwardBounded(lines, j + 1, ditherStart, {
                            matchFn: (l) => this._matchSettleTerminator(l),
                            stopSet: this.SETTLE_SCAN_STOP_SET,
                            timeLimitS: APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S,
                        });
                        if (result.found) {
                            const ditherEnd = this._parseTimestamp(lines[result.line]);
                            if (ditherStart && ditherEnd) {
                                events.push({
                                    type: 'dither',
                                    start: ditherStart,
                                    end: ditherEnd,
                                    durationS: (ditherEnd - ditherStart) / 1000,
                                    outcome: result.matched,
                                    affectedImg: result.matched !== 'done'
                                        ? this._affectedImgAfterLine(lines, result.line)
                                        : null,
                                });
                            }
                            j = result.line + 1;
                        } else {
                            j = result.line;
                        }
                        continue;
                    }

                    if (nextLine.includes('[Guide] Guide star lost')) {
                        const { event, nextIndex } = this._scanGuideRecovery(lines, j);
                        if (event) events.push(event);
                        j = nextIndex;
                        continue;
                    }

                    if (nextLine.match(/\[AutoCenter\|Begin\] Auto-Center \d+#/)) {
                        const { event, nextIndex } = this._scanPlateSolve(lines, j);
                        if (event) events.push(event);
                        j = nextIndex;
                        continue;
                    }

                    if (nextLine.includes('Stop Autorun Manually')) {
                        events.push({ type: 'intervention', at: this._parseTimestamp(nextLine), kind: 'manualStop' });
                        j++;
                        continue;
                    }
                    if (nextLine.includes('Cancel AF Manually')) {
                        events.push({ type: 'intervention', at: this._parseTimestamp(nextLine), kind: 'cancelAf' });
                        j++;
                        continue;
                    }

                    // #236: same "swallowed event" bug class as the
                    // guide-recovery/plate-solve fixes above — mount
                    // events occurring mid-imaging (disconnects included)
                    // were falling through this loop's own j++ fallthrough
                    // and never reaching the top-level mount-event checks.
                    // Discovered via D6 finding zero disconnects on
                    // 2026-07-23 despite two real ones in the raw log,
                    // both sitting between two Exposure lines.
                    if (nextLine.match(/"ZWO\d+" is Disconnected/)) {
                        events.push({ type: 'mount', at: this._parseTimestamp(nextLine), kind: 'disconnected' });
                        j++;
                        continue;
                    }
                    if (nextLine.includes('Mount GoTo Home POS')) {
                        events.push({ type: 'mount', at: this._parseTimestamp(nextLine), kind: 'gotoHome' });
                        j++;
                        continue;
                    }
                    if (nextLine.includes('Start Tracking')) {
                        events.push({ type: 'mount', at: this._parseTimestamp(nextLine), kind: 'startTracking' });
                        j++;
                        continue;
                    }
                    if (nextLine.includes('Stop Tracking')) {
                        events.push({ type: 'mount', at: this._parseTimestamp(nextLine), kind: 'stopTracking' });
                        j++;
                        continue;
                    }

                    if (nextLine.match(/Exposure \d+\.?\d*m?s image \d+#/)) {
                        j++;
                        continue;
                    }

                    if (nextLine.includes('[AutoFocus|Begin]') ||
                        nextLine.includes('[Meridian Flip|Begin]') ||
                        nextLine.includes('[Autorun|End]')) {
                        break;
                    }

                    j++;
                }
                i = j;
                continue;
            }

            i++;
        }

        return events;
    },

    // Shared by both the top-level scan and the imaging-block traversal
    // above — item 6, the M64 2026-05-11 pattern from the p1-3 handoff.
    // Reuses the same bounded-scan/terminator helpers as dither. A "Guide
    // Settle" line partway through is recorded as settleStartedAt when
    // present, but isn't required — ASIAir doesn't always log one before
    // silently resuming via ReSelect/Start Guiding.
    _scanGuideRecovery(lines, i) {
        const line = lines[i];
        const recoveryStart = this._parseTimestamp(line);
        const result = this._scanForwardBounded(lines, i + 1, recoveryStart, {
            matchFn: (l) => this._matchSettleTerminator(l),
            stopSet: this.SETTLE_SCAN_STOP_SET,
            timeLimitS: APP_CONFIG.ASIAIR_SETTLE_SCAN_TIMEOUT_S,
        });

        const scanEnd = Math.min(result.line, lines.length);
        let settleStartedAt = null;
        for (let k = i + 1; k < scanEnd; k++) {
            if (lines[k].includes('[Guide] Guide Settle')) {
                settleStartedAt = this._parseTimestamp(lines[k]);
                break;
            }
        }

        if (result.found) {
            const endedAt = this._parseTimestamp(lines[result.line]);
            return {
                event: {
                    type: 'guide_recovery',
                    startedAt: recoveryStart,
                    settleStartedAt,
                    endedAt,
                    outcome: result.matched,
                    durationS: (endedAt - recoveryStart) / 1000,
                    affectedImg: result.matched !== 'done'
                        ? this._affectedImgAfterLine(lines, result.line)
                        : null,
                },
                nextIndex: result.line + 1,
            };
        }

        // No settle terminator followed — fall back to the ReSelect/Start
        // Guiding point, since ASIAir doesn't always log an explicit settle
        // before resuming.
        let resumedAt = null;
        let k = i + 1;
        while (k < Math.min(i + 10, lines.length)) {
            if (lines[k].includes('[Guide] Start Guiding')) {
                resumedAt = this._parseTimestamp(lines[k]);
                k++;
                break;
            }
            if (lines[k].includes('[Guide] Guide star lost') ||
                lines[k].match(/Exposure \d+\.?\d*m?s image \d+#/)) break;
            k++;
        }

        if (resumedAt) {
            return {
                event: {
                    type: 'guide_recovery',
                    startedAt: recoveryStart,
                    settleStartedAt: null,
                    endedAt: resumedAt,
                    outcome: 'done',
                    durationS: (resumedAt - recoveryStart) / 1000,
                    affectedImg: null,
                },
                nextIndex: k,
            };
        }

        return { event: null, nextIndex: i + 1 };
    },

    // Shared by the top-level scan, the meridian-flip traversal, and the
    // imaging-block traversal — item 8. AutoCenter consistently occurs
    // right after "Meridian Flip N# Start" in this corpus (post-flip
    // recenter), so the meridian-flip and imaging-block call sites matter
    // as much as the top-level one.
    _scanPlateSolve(lines, i) {
        const line = lines[i];
        const attemptMatch = line.match(/Auto-Center (\d+)#/);
        const attemptNo = attemptMatch ? parseInt(attemptMatch[1]) : null;
        const at = this._parseTimestamp(line);
        let solved = null;
        let outcome = null;
        let offCentrePct = null;
        let offCentreDeg = null;
        let j = i + 1;

        while (j < lines.length) {
            const solveMatch = lines[j].match(/Solve succeeded: RA:(\d+)h(\d+)m(\d+)s\s*DEC:([+-]?\d+)°(\d+)'(\d+)"\s*Angle = ([\d.]+), Star number = (\d+)/);
            if (solveMatch) {
                solved = {
                    solvedRa: parseInt(solveMatch[1]) + parseInt(solveMatch[2]) / 60 + parseInt(solveMatch[3]) / 3600,
                    solvedDec: this._decDegrees(solveMatch[4], solveMatch[5], solveMatch[6]),
                    angleDeg: parseFloat(solveMatch[7]),
                    starNumber: parseInt(solveMatch[8]),
                };
            }
            if (lines[j].includes('[AutoCenter|End] The target is centered')) {
                outcome = 'centered';
                break;
            }
            const tooFar = lines[j].match(/\[AutoCenter\|End\] Too far from center, distance = (\d+)%\(([\d.]+)°\)/);
            if (tooFar) {
                outcome = 'tooFar';
                offCentrePct = parseInt(tooFar[1]);
                offCentreDeg = parseFloat(tooFar[2]);
                break;
            }
            if (lines[j].includes('[AutoCenter|End] Mount slews failed')) {
                outcome = 'mountSlewFailed';
                break;
            }
            const solveFailed = lines[j].match(/\[AutoCenter\|End\] Plate Solve failed, Star number = (\d+)/);
            if (solveFailed) {
                outcome = 'solveFailed';
                solved = solved || {};
                solved.starNumber = parseInt(solveFailed[1]);
                break;
            }
            if (lines[j].includes('[AutoCenter|Begin]') ||
                lines[j].match(/Exposure \d+\.?\d*m?s image \d+#/) ||
                lines[j].includes('[Autorun|End]')) break;
            j++;
        }

        return {
            event: {
                type: 'plate_solve',
                at,
                attemptNo,
                outcome,
                offCentrePct,
                offCentreDeg,
                solvedRa: solved ? solved.solvedRa : null,
                solvedDec: solved ? solved.solvedDec : null,
                angleDeg: solved ? solved.angleDeg : null,
                starNumber: solved ? solved.starNumber : null,
            },
            nextIndex: j + 1,
        };
    },

    // Simple, complete pass — every occurrence counts (design's P4:
    // complete evidence, not a sample), regardless of whether it also got
    // absorbed as noise inside a dither/AF/calibration/guide-recovery scan
    // above. #230 item 5.
    _extractGuideFailureEvents(lines) {
        const events = [];
        for (const line of lines) {
            if (line.includes('[Guide] Guide star lost')) {
                events.push({ type: 'guide_failure', at: this._parseTimestamp(line), kind: 'starLost' });
            } else if (line.includes('[Guide] Select Guide Star failed, no star found')) {
                events.push({ type: 'guide_failure', at: this._parseTimestamp(line), kind: 'selectFailed' });
            } else if (line.includes('[Guide] Start Tracking failed')) {
                events.push({ type: 'guide_failure', at: this._parseTimestamp(line), kind: 'trackingFailed' });
            }
        }
        return events;
    },

    // Top-level (not per-run): a Log disabled -> Log enabled gap normally
    // falls between two runs, not within one — #230 item 7.
    _extractLogGaps(allLines) {
        const gaps = [];
        let disabledAt = null;
        for (const line of allLines) {
            const disabledMatch = line.match(/^Log disabled at (\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2})/);
            if (disabledMatch) {
                disabledAt = TimeUtils.parseWallClock(disabledMatch[1]);
                continue;
            }
            const enabledMatch = line.match(/^Log enabled at (\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2})/);
            if (enabledMatch && disabledAt) {
                const enabledAt = TimeUtils.parseWallClock(enabledMatch[1]);
                gaps.push({ startedAt: disabledAt, endedAt: enabledAt, durationS: (enabledAt - disabledAt) / 1000 });
                disabledAt = null;
            }
        }
        return gaps;
    },

    // Top-level (not per-run): groups runs by the Plan Tonight window their
    // startedAt falls within, if any — #230 item 2. "Pause Plan Tonight"
    // isn't also emitted as a per-run InterventionEvent since it occurs
    // between runs, not within one; its outcome is captured here instead.
    _extractPlanRuns(allLines, runs) {
        const plans = [];
        let current = null;

        for (const line of allLines) {
            if (line.includes('Plan Tonight Start')) {
                current = { startedAt: this._parseTimestamp(line), endedAt: null, outcome: null, runIndexes: [] };
                continue;
            }
            if (current && (line.includes('Plan Tonight Finish') || line.includes('Pause Plan Tonight'))) {
                current.endedAt = this._parseTimestamp(line);
                current.outcome = line.includes('Pause Plan Tonight') ? 'paused' : 'finished';
                plans.push(current);
                current = null;
            }
        }
        if (current) plans.push(current);

        plans.forEach(plan => {
            plan.runIndexes = runs
                .filter(r => r.startedAt && plan.startedAt && r.startedAt >= plan.startedAt &&
                             (!plan.endedAt || r.startedAt <= plan.endedAt))
                .map(r => r.index);
        });

        return plans;
    },

    // -------------------------------------------------------------------------
    // Summary computation
    // -------------------------------------------------------------------------

    _computeSummary(events, wallClockS) {
        const imaging = events.filter(e => e.type === 'imaging');
        const afs = events.filter(e => e.type === 'autofocus');
        const cals = events.filter(e => e.type === 'guide_calibration');
        const flips = events.filter(e => e.type === 'meridian_flip');
        const pauses = events.filter(e => e.type === 'preflight_pause');

        const allDithers = events.filter(e => e.type === 'dither');

        const imagingTotalS = imaging.reduce((s, e) => s + e.durationS, 0);
        const afTotalS = afs.reduce((s, e) => s + e.durationS, 0);
        const calTotalS = cals.reduce((s, e) => s + e.durationS, 0);
        const flipTotalS = flips.reduce((s, e) => s + e.durationS, 0);
        const pauseTotalS = pauses.reduce((s, e) => s + e.durationS, 0);
        const ditherTotalS = allDithers.reduce((s, d) => s + d.durationS, 0);

        const meridianTotalS = pauseTotalS + flipTotalS;

        // Dither is embedded within imaging blocks — an imaging block's
        // start/end already spans any dithers inside it (see the imaging
        // block extraction) — not a sibling category. Including ditherTotalS
        // here double-counted the same seconds twice and inflated the
        // denominator for every percentage below (ELR.p1-3 Change 2).
        const totalTrackedS = imagingTotalS + afTotalS + calTotalS + meridianTotalS;

        const totalSubs = imaging.reduce((s, e) => s + e.subCount, 0);

        // Clean dithers only — this feeds the learned value that propagates
        // into the sequence planner, so a timeout/failed dither (which
        // doesn't represent a normal settle) must not pull the average off
        // (ELR.p1-3 Change 3). ditherTotalS/ditherAmortizedS above stay
        // all-outcomes since they describe what actually happened tonight,
        // not what should be learned from it.
        const cleanDithers = allDithers.filter(d => d.outcome === 'done');
        const ditherCleanCount = cleanDithers.length;
        const afAvgS = afs.length > 0 ? afTotalS / afs.length : 0;
        const calAvgS = cals.length > 0 ? calTotalS / cals.length : 0;
        const ditherAvgS = cleanDithers.length > 0
            ? cleanDithers.reduce((s, d) => s + d.durationS, 0) / cleanDithers.length
            : 0;
        const ditherAmortizedS = totalSubs > 0 ? ditherTotalS / totalSubs : 0;

        const unaccountedS = wallClockS != null ? Math.max(0, wallClockS - totalTrackedS) : null;
        // Tracked over the wall clock is time counted twice (Issue #461)
        const overcountS = wallClockS != null ? Math.max(0, totalTrackedS - wallClockS) : null;

        return {
            imagingTotalS,
            afTotalS,
            afAvgS,
            afCount: afs.length,
            calTotalS,
            calAvgS,
            calCount: cals.length,
            flipTotalS,
            pauseTotalS,
            meridianTotalS,
            ditherTotalS,
            ditherAvgS,
            ditherCount: allDithers.length,
            ditherCleanCount,
            ditherAmortizedS,
            // Dither's share of imaging time (nested within it), replacing
            // the old ditherPct which treated dither as a sibling category
            // of totalTrackedS — that framing no longer applies now that
            // dither isn't part of totalTrackedS at all.
            ditherShareOfImagingPct: imagingTotalS > 0 ? (ditherTotalS / imagingTotalS) * 100 : 0,
            totalTrackedS,
            totalSubs,
            wallClockS,
            unaccountedS,
            overcountS,
            imagingPct: totalTrackedS > 0 ? (imagingTotalS / totalTrackedS) * 100 : 0,
            afPct: totalTrackedS > 0 ? (afTotalS / totalTrackedS) * 100 : 0,
            calPct: totalTrackedS > 0 ? (calTotalS / totalTrackedS) * 100 : 0,
        };
    },

    // -------------------------------------------------------------------------
    // Recommendations
    // -------------------------------------------------------------------------

    /**
     * The one sub gap measurement (issue #281), shared by the learned value
     * (parse) and the report's Sub Gap row (SessionRecommendations
     * ._subGapRec, which keeps only clean-tier subs through includeSub).
     * Pairs of consecutive light subs in the same block, each gap measured
     * from the end of the first sub's own exposure. Pairs with different
     * exposures (a plan change), pairs with any other event between their
     * starts (guide star lost, recovery, plate solve, mount), pairs with a
     * "Target RA" line up to the second sub's start (a re-target, logged in
     * the same second as that sub; issue #340), and gaps of
     * ASIAIR_SUB_GAP_MAX_S or more are left out. A gap with a cleanly settled dither counts only when no gap
     * is dither-free (a rig that dithers every sub), less its dither's
     * duration. A gap with an unsettled dither never counts. Of what's left,
     * gaps more than ASIAIR_SUB_GAP_OUTLIER_S above the night's median are
     * unlogged pauses and are dropped before the mean (issue #340).
     * @param {Array} runs - parse() runs
     * @param {Function} includeSub - (sub) => whether the sub may be used
     * @returns {{meanS: number, n: number, ditherEverySub: boolean}|null} null with no samples
     */
    measureSubGap(runs, includeSub = () => true) {
        const cleanGaps = [];
        // A dithered gap less its dither's duration
        const ditheredOverheads = [];
        // Each run's event times sorted once, and found by binary search, so a
        // night of thousands of short subs isn't subs × events (issue #409).
        // An unreadable time never matched a gap, so it's left out
        const byTime = (x, y) => x - y;
        // First index whose time is at or after t (after t when strict)
        const firstFrom = (times, t, strict = false) => {
            let lo = 0, hi = times.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (strict ? times[mid] <= t : times[mid] < t) lo = mid + 1; else hi = mid;
            }
            return lo;
        };
        for (const run of runs.filter(r => r.kind === 'light')) {
            // Dithers keep their place in the run's events, so a gap's dithers sum in the same order
            const dithers = run.events.filter(e => e.type === 'dither' && e.start && e.end)
                .map((d, order) => ({ d, order, time: d.start.getTime() }))
                .filter(x => !Number.isNaN(x.time))
                .sort((x, y) => x.time - y.time || x.order - y.order);
            const ditherTimes = dithers.map(x => x.time);
            const otherEventTimes = run.events.filter(e => e.type !== 'dither')
                .map(e => e.start ?? e.at ?? e.startedAt).filter(Boolean)
                .map(t => t.getTime()).filter(t => !Number.isNaN(t)).sort(byTime);
            const retargetTimes = run.retargetTimes.map(t => t.getTime()).filter(t => !Number.isNaN(t)).sort(byTime);
            for (const block of run.blocks) {
                for (let i = 0; i < block.subs.length - 1; i++) {
                    const a = block.subs[i], b = block.subs[i + 1];
                    if (!a.startedAt || !a.exposureS || !b.startedAt) continue;
                    if (a.exposureS !== b.exposureS) continue;
                    if (!includeSub(a) || !includeSub(b)) continue;
                    const aStart = a.startedAt.getTime(), bStart = b.startedAt.getTime();
                    const other = firstFrom(otherEventTimes, aStart);
                    if (other < otherEventTimes.length && otherEventTimes[other] < bStart) continue;
                    const retarget = firstFrom(retargetTimes, aStart, true);
                    if (retarget < retargetTimes.length && retargetTimes[retarget] <= bStart) continue;

                    const windowStart = new Date(a.startedAt.getTime() + a.exposureS * 1000);
                    const windowEnd = b.startedAt;
                    const gapS = (windowEnd.getTime() - windowStart.getTime()) / 1000;
                    if (gapS < 0 || gapS >= APP_CONFIG.ASIAIR_SUB_GAP_MAX_S) continue;

                    const dithersHere = [];
                    for (let k = firstFrom(ditherTimes, windowStart.getTime()); k < dithers.length && ditherTimes[k] < windowEnd.getTime(); k++) {
                        dithersHere.push(dithers[k]);
                    }
                    dithersHere.sort((x, y) => x.order - y.order);
                    if (dithersHere.length === 0) {
                        cleanGaps.push(gapS);
                    } else if (dithersHere.every(({ d }) => d.outcome === 'done')) {
                        ditheredOverheads.push(gapS - dithersHere.reduce((sum, { d }) => sum + d.durationS, 0));
                    }
                }
            }
        }

        const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
        const median = (values) => {
            const sorted = [...values].sort((x, y) => x - y);
            const mid = Math.floor(sorted.length / 2);
            return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        };
        const withoutPauses = (values) => {
            const limit = median(values) + APP_CONFIG.ASIAIR_SUB_GAP_OUTLIER_S;
            return values.filter(v => v <= limit);
        };
        if (cleanGaps.length > 0) {
            const kept = withoutPauses(cleanGaps);
            return { meanS: mean(kept), n: kept.length, ditherEverySub: false };
        }
        if (ditheredOverheads.length > 0) {
            const kept = withoutPauses(ditheredOverheads);
            return { meanS: Math.max(0, mean(kept)), n: kept.length, ditherEverySub: true };
        }
        return null;
    },

    _computeRecommendations(summary, subGap) {
        const observedSubGapS = subGap ? subGap.meanS : SettingsManager.getLearnedSubGapS();

        const observedDitherDurationS = summary.ditherAvgS > 0
            ? summary.ditherAvgS
            : SettingsManager.getLearnedDitherDurationS();

        const subGapSampleCount = subGap ? subGap.n : 0;
        const minSamples = APP_CONFIG.ASIAIR_MIN_CLEAN_SAMPLES;
        const derivationDate = new Date().toISOString().slice(0, 10);

        return {
            observedSubGapS: this.roundLearned(observedSubGapS),
            observedDitherDurationS: this.roundLearned(observedDitherDurationS),

            // Sample counts + derivation date travel with the learned
            // values so updateLearnedValues() and SettingsManager can
            // record provenance and gate on a minimum sample count instead
            // of updating from too little/noisy data.
            ditherSampleCount: summary.ditherCleanCount,
            subGapSampleCount,
            derivationDate,
            ditherMeetsMinSamples: summary.ditherCleanCount >= minSamples,
            subGapMeetsMinSamples: subGapSampleCount >= minSamples,
        };
    },

    /**
     * Update the learned sub gap and dither duration (issue #145).
     * Public and explicit (ELR.p1-4) — parse() no longer calls this itself;
     * callers must invoke it deliberately after a parse succeeds and await
     * it, so viewing a log is a pure read unless the caller specifically
     * asks to also refresh planning values. See
     * LogAnalysisView._loadLogs for the existing call site.
     *
     * Each learned value is the average of the most recent nights by date
     * (ASIAIR_LEARNED_WINDOW_NIGHTS, issue #295), so the order logs are
     * analyzed in doesn't matter. A figure from a night with too few clean
     * samples (ELR.p1-3 Change 3) isn't stored. A log that has already been
     * learned from (recognized by its start time) is skipped.
     *
     * @param {object} parsed - Full result from parse()
     * @returns {Promise<object>} what changed, for the report's text
     *   (issue #294): { alreadyLearned: true } when this log had already
     *   been learned from, otherwise { alreadyLearned: false, subGap,
     *   dither }, each null when this log has no figure for it, or
     *   { from, to, inWindow, nights }: the value before and after in
     *   seconds, whether this night is among the most recent, and how many
     *   nights the average holds
     */
    async updateLearnedValues(parsed) {
        const r = parsed.recommendations;
        // The log's own clock text, the same on every computer (Issue #303)
        const start = parsed.wallClock.start ? TimeUtils.formatWallClock(parsed.wallClock.start) : null;

        if (start && SettingsManager.hasLearnedFromLog(start)) return { alreadyLearned: true };

        const night = {
            start,
            subGapS: r.subGapMeetsMinSamples ? r.observedSubGapS : null,
            ditherS: r.ditherMeetsMinSamples ? r.observedDitherDurationS : null,
        };
        if (!start || (night.subGapS == null && night.ditherS == null)) {
            return { alreadyLearned: false, subGap: null, dither: null };
        }

        const nights = [...SettingsManager.getLearnedNights(), night];
        const subGap = this._learnedChange(nights, night, 'subGapS', SettingsManager.getLearnedSubGapS());
        const dither = this._learnedChange(nights, night, 'ditherS', SettingsManager.getLearnedDitherDurationS());
        await SettingsManager.addLearnedNight(night, { subGapS: subGap?.to, ditherS: dither?.to });
        return { alreadyLearned: false, subGap, dither };
    },

    // The average of the most recent nights by date with a figure for key,
    // once night is added (issue #295); null when night has no figure. A
    // night older than those leaves the stored value as it is.
    _learnedChange(nights, night, key, stored) {
        if (night[key] == null) return null;
        const recent = nights.filter(n => n[key] != null)
            .sort((a, b) => b.start.localeCompare(a.start))
            .slice(0, APP_CONFIG.ASIAIR_LEARNED_WINDOW_NIGHTS);
        if (!recent.includes(night)) return { from: stored, to: stored, inWindow: false, nights: recent.length };
        const mean = recent.reduce((sum, n) => sum + n[key], 0) / recent.length;
        return { from: stored, to: this.roundLearned(mean), inWindow: true, nights: recent.length };
    },

    // Learned figures are kept to ASIAIR_LEARNED_DECIMALS (issue #295)
    roundLearned(seconds) {
        const scale = 10 ** APP_CONFIG.ASIAIR_LEARNED_DECIMALS;
        return Math.round(seconds * scale) / scale;
    },


    // -------------------------------------------------------------------------
    // Formatting helpers (used by view)
    // -------------------------------------------------------------------------

    fmtTime(date) {
        if (!date) return '';
        return TimeUtils.formatWallClock(this.logClock(date)).slice(11, 16);
    },

    fmtMinutes(seconds) {
        return (seconds / 60).toFixed(1) + 'm';
    },

    fmtPct(pct) {
        return pct.toFixed(1) + '%';
    },

    // A night's runs are numbered from 1 for readers; run.index counts from 0 (Issue #459)
    runNumber(run) {
        return run.index + 1;
    },

    fmtRun(run) {
        return `run ${this.runNumber(run)} (${run.target})`;
    }

};

// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
