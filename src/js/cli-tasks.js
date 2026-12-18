/**
 * cli-tasks.js
 * Desktop command-line subcommands (issue #292). Rust parses the command
 * line (src-tauri/src/cli.rs) and keeps the window hidden; App hands the
 * subcommand here instead of starting the app. Each task calls code the app
 * already uses and returns an exit code. Messages for the person go to
 * stderr, so stdout carries only a task's output.
 */

const CliTasks = {
    // The same for every subcommand, and listed in `astryx --help`
    EXIT: { OK: 0, FAILED: 1, USAGE: 2 },

    // Subcommand name, as in cli.rs → async (command) => exit code
    tasks: {
        'reset-learned': async () => {
            await SettingsManager.resetLearnedValues();
            await CliTasks.stderr('Learned Sub Gap and Dither Duration reset to their defaults; learned guiding, autofocus and calibration figures forgotten');
            return CliTasks.EXIT.OK;
        },

        // Log Analysis' Learned from your nights, as text on stdout (Issue #466)
        learned: async () => {
            await CliTasks.stdout(new TextEncoder().encode(CliTasks._learnedText(LogAnalysisManager.learnedSummary())));
            return CliTasks.EXIT.OK;
        },

        // The Log Analysis view's steps for a night's logs, with the
        // Download PDF Report button's PDF written to stdout (issue #293).
        // The guide log is optional, as in the view (issue #441).
        // cli.rs has already refused a stdout that isn't redirected.
        'analyze-logs': async ({ log1, log2 }) => {
            const logs = {};
            for (const path of [log1, log2].filter(p => p != null)) {
                const text = await CliTasks.readFile(path);
                let log;
                try {
                    log = await LogAnalysisManager.parseLog(text);
                } catch (error) {
                    throw new Error(`couldn't read ${path}: ${error.message ?? error}`);    // Issue #408
                }
                if (!log) throw new Error(`${path} isn't an ASIAir Autorun log or a PHD2 guide log`);
                if (logs[log.kind]) {
                    throw new Error(`${logs[log.kind].path} and ${path} are both ${CliTasks.LOG_NAMES[log.kind]}s; give one of each`);
                }
                logs[log.kind] = { path, parsed: log.parsed };
            }
            const { session, guide } = logs;
            if (!session) throw new Error(`${guide.path} is a PHD2 Guide Log; give the night's Session Log too`);

            // Refused before learning, so the wrong night's Session Log
            // isn't averaged in
            if (guide && !LogAnalysisManager.logsFromSameNight(session.parsed, guide.parsed)) {
                const ranges = LogAnalysisManager.logTimeRanges(session.parsed, guide.parsed);
                const range = ({ start, end }) => `${CliTasks._dateTime(start)} to ${CliTasks._dateTime(end)}`;
                throw new Error('the logs don\'t overlap in time, so they\'re from different nights:\n'
                    + `  ${session.path}: ${range(ranges.session)}\n`
                    + `  ${guide.path}: ${range(ranges.guide)}`);
            }

            const learned = await AsiairLogParser.updateLearnedValues(session.parsed);
            for (const [name, which] of [['Sub Gap', 'subGap'], ['Dither Duration', 'dither']]) {
                await CliTasks.stderr(`Learned ${name}: ${SessionRecommendations._learnedValueText(session.parsed, which, learned)}`);
            }

            const { fused, context } = await LogAnalysisManager.analyze(session.parsed, guide?.parsed ?? null, learned);
            await LogAnalysisManager.learnGuideRms(fused, context);
            await LogAnalysisManager.learnAfDuration(context);
            await LogAnalysisManager.learnCalibration(context);
            const pdf = await SessionReportPdf.bytes(fused, context);
            if (!pdf) throw new Error(`${session.path} has no light subs, so there's no report`);
            await CliTasks.stdout(pdf);
            return CliTasks.EXIT.OK;
        },
    },

    // LogAnalysisManager.parseLog kinds, as the Log Analysis view names them
    LOG_NAMES: { session: 'Session Log', guide: 'PHD2 Guide Log' },

    // LogAnalysisManager.learnedRows() as a table with padded columns,
    // then the reference figures, then the timings' table (Issue #466),
    // then the guide rigs' calibrations (Issue #508)
    _learnedText(summary) {
        const table = (header, rows) => {
            const widths = header.map((h, i) => Math.max(h.length, ...rows.map(r => r[i].length)));
            const line = cells => cells.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd();
            return [line(header), ...rows.map(line)];
        };
        const learned = table(['Learned for', 'Nights', 'Median AF', 'Median Guiding RMS', 'Newest Night', 'Status'],
            LogAnalysisManager.learnedRows(summary).map(r => [r.label, String(r.nights), r.af, r.guiding, r.newest, r.status]));
        const timings = table(['Sequence Planner', 'Nights', 'Average', 'Newest Night', 'Status'],
            LogAnalysisManager.learnedTimingRows(summary).map(r => [r.label, String(r.nights), r.value, r.newest, r.status]));
        const calibrations = table(['Calibration', 'Nights', 'Step', 'Newest Night', 'Status'],
            LogAnalysisManager.learnedCalibrationRows(summary).map(r => [r.label, String(r.nights), r.step, r.newest, r.status]));
        return [...learned, '', LogAnalysisManager.learnedReferenceText(summary), '', ...timings, '', ...calibrations, ''].join('\n');
    },

    // A log time in the chosen Date Format, e.g. 2026-10-12 21:04
    _dateTime(date) {
        const day = TimeUtils.formatWallClock(AsiairLogParser.logClock(date)).slice(0, 10).replace(/\//g, '-');
        return `${TimeUtils.formatDisplayDate(day)} ${AsiairLogParser.fmtTime(date)}`;
    },

    /**
     * The subcommand Astryx was started with, e.g. { command: 'reset-learned' },
     * or null for a normal start (always null on the web)
     */
    async getCommand() {
        if (!window.__TAURI__) return null;
        return window.__TAURI__.core.invoke('get_cli_command');
    },

    /** Run the subcommand's task, then end the process with its exit code */
    async run(command) {
        let code = this.EXIT.FAILED;
        try {
            const task = this.tasks[command.command];
            if (task) code = await task(command);
            else await this.stderr(`Astryx has no task for "${command.command}"`);
        } catch (error) {
            await this.stderr(`${command.command} failed: ${error.message ?? error}`);
        } finally {
            await this.exit(code);
        }
    },

    /** End a command-line run whose startup failed */
    async fail(error) {
        try {
            await this.stderr(`Astryx couldn't start: ${error.message ?? error}`);
        } finally {
            await this.exit(this.EXIT.FAILED);
        }
    },

    stderr(text) {
        return window.__TAURI__.core.invoke('cli_write_stderr', { text });
    },

    /** bytes: a Uint8Array, sent as a plain array (see cli_write_stdout) */
    stdout(bytes) {
        return window.__TAURI__.core.invoke('cli_write_stdout', { bytes: Array.from(bytes) });
    },

    readFile(path) {
        return window.__TAURI__.core.invoke('cli_read_file', { path });
    },

    exit(code) {
        return window.__TAURI__.core.invoke('cli_exit', { code });
    },
};
