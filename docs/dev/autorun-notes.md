# Autorun notes (started 2026-11-27)

Branch `autorun` off main. One local commit per issue (or tight group). Nothing pushed, no version bumps,
no issues closed, board untouched. Stan tests each commit in the app, then version bump + push + close.

## Rules for the run
- Per issue: `gh issue view N` (read-only), read the current code, implement, add tests, Guide/tutorial updates
  where they fit, `just test-js` + `just check`, commit locally, then log here: what changed, decisions, what to test.
- Commit message: one long descriptive line with the issue number, no bump, ending
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Coding rules from CLAUDE.md (`??` not `||`, no inline styles, no dead code, APP_CONFIG for numbers, comments cite issues).
- Never: push, gh writes (issue/project edits), deletes outside scratchpad, installs, settings changes, force/rewrite git ops.
  If an issue would need one, skip it and log why.
- Judgement calls: take the conservative option, log it under the issue as **Decision**, keep it in its own commit.
- If a test can't be made to pass, `git stash`/revert that issue's changes (never commit a red suite), log it, move on.

## Queue (least app-testing first)
To Do:
1. #396 #398 #399 #400 (Log Analysis)
2. #385 #388 #389 (Sequence Planner timing)
3. #369 (CSV sexagesimal)
4. #397 (Log Analysis DST)
5. #367 (tonight)
6. #370 #371 #372 (Best Months)
7. #378 #379 (Yearly Observability)
8. #375 #377 (To-Do rise/set, Daily Visibility Blocked)
9. #380 (Optimizer split window)
10. #401 (Combined Report)
11. #393 #391 #392 #390 (Viewfinder)
12. #382 #376 (Optimizer refresh, Daily Visibility light nights)
13. #386 #387 (Sequence Planner drawing, sliders)
14. #373 (Clear All Targets → Reload Target Database)
15. #374 (minor planets)
16. #366 #368 (time zone offset, DST Mode)
17. #381 #383 #384 (needs-decision)
18. #365 (Settings redesign)
Skip: #357, #360.
Then Holding, smallest/most testable first.
Holding order chosen: #414 #417 #403 #409 #402 #413 #408 #427 #452 #443 #407 ... (docs/pure-logic first)

## Done

### #394 #395 (batch A), imaging programs
Committed. See the conversation summary; test: prefix dropdown (Sh 2-), Sharpless program, manual list
M 42/NGC 1976 + Program Progress, import of M 31 + NGC 224, Create Imaging Program from a filter.
Caveats: old "SH" programs need editing to "Sh 2-"; existing saved duplicates aren't merged.
Commit 86a5995.

### #396 Log Analysis night date — da97a5b
- `AsiairLogParser._extractDate` reads all lines (incl. "Log enabled at"), first time; before 12:00 → day before.
  New `APP_CONFIG.NIGHT_BOUNDARY_HOUR: 12` (#367 may reuse it).
- Guide: Log Analysis + Troubleshooting say "session dated the night's evening".
- Note: the regression corpus (regression-tests/TestLogs) isn't on this machine, so no corpus re-run.
- **Test:** load a log whose Autorun starts after midnight with an Imaging Log session on the evening date → report
  shows that session's telescope/sensor/location, meridian-flip check, darkness note.

### #398 D3 per-dither rate — 82d93c9
- Fusion adds `metrics.ditherCount` / `ditherFailures` (light runs' dither events, outcome ≠ done); D3 rate = failures ÷ dithers.
- Title "2 of 19 dithers (10.5%) didn't settle before the next sub"; detail drops the hardcoded "corpus baseline: 1.5%".
- Guide (Combined Report appendix) table row updated.
- No corpus re-run possible (corpus not on this machine); the dither-every-sub test confirms 8.3% unchanged.
- **Test:** a log that dithers every few subs with a couple of timeouts → D3 warning with the new title.

### #399 I6/D7 against the median frame interval — f431a12
- New `Phd2LogParser.medianFrameIntervalS(session)`; I6 expected = frames × median interval; D7 irregular = interval > 1.5 × median.
- **Corpus caveat:** at 2 s the median interval is ~2.1–2.2 s, so D7's cut moves from 3.0 s to ~3.2 s and I6's expected
  grows ~5–10%. Should be the same results, but needs a corpus re-run (`regression-tests/doit.sh`) to confirm.
- **Test:** a night guided at 1 s → no "(frame/duration mismatch — see §9)" and no I6 in Data Quality.

### #400 Per-Sub CSV — (see git log)
- New `SessionReportView._perSubCsvRows(fs)`; columns Target, Image #, Sequence # (1-based night order), Date, Start
  (HH:MM:SS), Exposure (s), RMS RA/Dec/Total/Peak (arcsec, 2 dp), Temp (°C), Dropped frames, Unsettled start (yes/no), Tier.
- Download via `BackupManagerWeb.downloadBlob`. Guide Saving the Report describes the columns.
- **Test:** Download Per-Sub CSV in the browser AND the desktop app; open in a spreadsheet; two-target night has Target.

### #385 Custom start on clock-change nights — 487d940
- `resolveCustomStartJD` tries HH:MM on dusk's local date −1/0/+1 with the standard and daylight offsets, keeps only
  candidates whose instant really has that offset (`locationOffsetHours`), takes the earliest from 60 min before dusk.
- **Decision:** a time the clocks skip (spring forward, e.g. 02:30) is refused (null → toast, starts at dusk), not shifted.
  A time in the repeated fall-back hour is its first reading. Toast reworded: "Start time X isn't on the clock between
  60 min before dusk and dawn; …" (both Sequence Planner and Optimizer).
- Tests in dst-nights.test.js (home, London, Cerro Tololo; both directions). Guide: both chapters.
- **Test:** Sky Meadows, 31 Oct 2026, Custom 03:00 → plan starts at 03:00 on the Timeline; 7 Mar 2026 Custom 02:30 → toast.

### #388 Session start counts the horizon profile — b30812a
- `calculateSessionWindow` uses `isVisibleAt(..., location.horizon)` for the start; the never-rises message is `Log.debug`.
- Blocked-horizon snapshot didn't move. New test with the issue's 40° tree line (az 45–135), M 31 + M 33, 19 Aug 2026.
- **Test:** the issue's setup → session starts when M 31 clears the trees, no "Horizon constraint" from dusk.

### #389 Session Detail matches the plan — 04a89cb
- New `SeqPlanCalculations.targetEvents(results, session, id)` filters the night's events; the modal (and its PDF) use it.
- **Test:** Sky Meadows 15 Oct 2026, NGC 7000 + M 31 + M 45: each target's Session Detail ends at its Imaging Plan End.

### #369 CSV import rejects sexagesimal — (see git log)
- `parseTargetCSV` uses `Number()` for RA/Dec ("must be decimal hours/degrees"); `parseCSVLine` keeps `""` inside quotes
  as `"`; dead empty-file branch and no-op replace removed.
- Bundled database parse compared as JSON before/after: identical (14,027 targets, 0 errors).
- **Test:** Admin Tools → Import Targets with a row RA `05:35:17` → error "Line N: Invalid RA value"; normal DB import unchanged.

### #367 One "tonight" for every view — fd55f56, 9a01d9a, f762d4a (three commits, one per view group)
- `TimeUtils.getTonightStringAt(location)` now falls back to the computer's clock (same noon cutoff) with no location;
  new `TimeUtils.getTonightString()` = tonight at the selected location. To Do, Daily Visibility, object-detail chart
  (fd55f56); Optimizer, Sequence Planner (9a01d9a); new Imaging Log session (f762d4a) all use it. Copied cutoff code deleted.
- **Decision:** the issue's recommendation — the noon cutoff everywhere, planners included (at 01:00 they open on the
  night in progress). The Imaging Log uses the *selected* location (the session's own location isn't chosen yet then).
- **Left as is:** the cloud-forecast window (`fetchCloudData`) still uses the computer's clock, which the issue calls
  defensible (it's about which forecast days exist). `NIGHT_BOUNDARY_HOUR` (#396, log dating) is a separate 12 from
  `DV_LOOKBACK_CUTOFF_HOUR`; could be merged later if you want one constant.
- Tests: tests/tonight.test.js (passes in all four zones). Guide: Daily Visibility, Sequence Planner, Target Optimizer,
  First Night, Imaging Log; Optimizer tutorial "defaults to tonight".
- **Test:** before noon, open each view → all show yesterday's date; after noon → today. Add Session before noon → yesterday.

### #371 Best Months runs serialized — (see git log)
- `BestMonths._serialize` queues runs (promise chain); `calculateBestMonths` / `...ForAllLocations` go through it, the
  All Locations loop calls the inner `_calculateLocation` directly. `isCalculating` is now a getter (run in progress or
  queued); tests/ui/checks.mjs still reads it.
- Cancel: runs are numbered; `cancelCalculation()` cancels every run requested so far (running + queued), not later ones.
- Sidebar auto-calc: "Best Months for X cancelled" (warning) instead of success when cancelled.
- Object Detail: `bestMonth === undefined` → "Best Months not calculated for this location"; stored null → "Not observable…".
- Skipped the optional "re-read targets at write time" (serialization already prevents the overwrite).
- **Test:** pick a location with no Best Months, then quickly another → both get results; Calculate All + Cancel.

### #372 Location edits redo Best Months — (see git log)
- `BestMonths.siteChanged(before, after)` (lat/lon/timeZone). In `saveLocationFromForm`, after saving an edit that changes
  them for a location with Best Months recorded: `SettingsManager.markBestMonthsStale(name)` (drops its version, so
  start-up redoes it if interrupted) then `autoCalculateBestMonths(name)` — no confirm prompt.
- **Decision:** recalculate right away rather than the issue's "derived check" (storing lat/lon/zone with each run): that
  needs a new settings field (backup/restore, both platforms); the immediate recalc + cleared version covers the edit path.
  A restore/import with different coordinates isn't covered.
- Lat/Lon read with `Number()` (empty → NaN); messages now "must be decimal degrees between …".
- Guide: Getting Started (Changing a location), Best Months appendix.
- **Test:** edit a calculated location's latitude → progress toast and new Best Months; edit only Bortle → nothing;
  type 38:59:28 → error toast.

### #379 Yearly cache cleared on leaving — (see git log)
- `YearlyObservabilityView.destroy()` sets `lastGraphData = null` (as Daily Visibility does). `refreshTargetDataView` →
  `route` → `loadView` calls destroy first, so a targets-updated / best-months-updated refresh recalculates too.
  The sidebar's `createYearlyObservabilityChart` still pre-caches right before navigating (no blink).
- New UI check (issue 379) in tests/ui/checks.mjs — **not run**: Playwright isn't installed here (`just ui-checks 379`).
- **Test:** Yearly for M 31 → Target Selection, pick M 42 → browser Back → Yearly shows M 42.

### #378 Yearly vs Best Months — two commits
- **423a296 (items 2, 3):** new `BestMonths.nightScore(transitHour, darkHours, maxDarkHours, typeConfig)`; Best Months and
  Yearly both call it (snapshots unchanged → extraction exact). Yearly `maxAltitude` is null when no night has one
  (was −999); `maxAltitudeDate` (unused) removed. Header: "Never meets criteria" when peak < the view's Min Altitude.
  **Decision:** Min Altitude, not 0°, for the wording cut-off (the issue left it to you).
- **Next commit (item 1), separate so you can drop it:** the issue's recommended option — every night scores 0 when
  the target never has dark hours above its type's altitude all year (`maxDarkHours === 0`), matching Best Months'
  "no Best Month". The line and Min Alt white-out unchanged. Guide appendix-yearly says so.
- Item 4 (clock vs solar midnight) is #370's change; now only `nightScore`'s callers pass transitHour, so it lands once.
- **Test:** SMC from Sky Meadows → "Never meets criteria", all white. A galaxy around Dec −25° (e.g. NGC 4594 is −11.6,
  try NGC 5128 at −43 or a −25 galaxy) → no Best Month, no gray nights. M 31 unchanged.

### #377 Daily Visibility Blocked — (see git log)
- New `getBlockedMinutes(duskJD, dawnJD, ra, dec, lat, lon, minAlt, horizon)` in astro-target.js (1-min step, dusk→dawn,
  alt ≥ Min Alt and below the profile). `calculateSingleDay` uses it when Horizon is ticked; the debug logging went.
- Test in consistency.test.js: the issue's 25° trees (az 45–135), M 42 26 Nov 2026 → 57 min (±2); Polaris → 0.
- Guide table row: "minutes of astronomical darkness…; a dash means none, or Horizon unticked".
- **Test:** issue's profile at Sky Meadows, M 42 on 26 Nov → Blocked ≈ 57 min; untick Horizon → dash.

### #375 To-Do rise/set, circumpolar, short nights — two commits
- **956163b (items 2, 3):** new `getLowestAltitude(dec, lat)` = |lat+dec| − 90 in astro-target.js (invariant test vs
  1-min scan, all sites); To-Do's 30-min `getAltitude` sampling deleted. Circumpolar targets now need the 2 dark hours
  too (test: Helsinki 20 Apr 2026, Polaris → Not Observable; 20 Nov → Observable). Guide To-Do updated.
- **Next commit (item 1, Option A — the issue's recommendation; drop it if you prefer B):** To-Do passes
  `location.horizon` to `findNightVisibility` and to `getHoursAboveAltitude`, which gets an optional horizon (per-sample
  azimuth from the cached LST; floor = max(Min Alt, profile)). No horizon → the old code path (Best Months untouched).
  With a horizon the dark hours are good to the 10-min sample step at each edge of a feature (test: ±20 min vs a
  1-min isVisibleAt scan). Test: To-Do rise/set == Daily Visibility's with the trees, M 42 26 Nov, Min Alt 15.
- **Left:** "Circumpolar" stays the altitude fact (never below Min Alt); a circumpolar target that dips behind trees still
  shows "Circumpolar" for Rise/Set though its dark hours count the dip.
- **Test:** location with a tree-line profile → To-Do Rise of an eastern target = Daily Visibility's (Horizon ticked);
  midsummer at a high-latitude location → nothing Observable.

### #380 Optimizer split windows — (see git log)
- `scanVisibility` now returns `[{startJD, endJD}]`, every visible stretch (its riseJD/setJD/dip/visible fields had no
  other caller, so they went). `scoreCandidates` uses the longest as the window (hours, peak, Moon; elimination
  "Window too short" only if the longest < 1 h); others in `otherStretches`, shown as "Also up 03:51–05:59" (replaces
  "Dips below min altitude"). Combinations use the window as before.
- The #315 equivalence test (performance.test.js) restated against stretches; still checks rise/set/dip agreement.
- Snapshots: only the field rename (dip: null → also: []); no snapshot target splits, so no score/combination moved.
- Tests: NGC 7023 London 20 Dec (window from dusk, >8 h, one other stretch); NGC 7261 Helsinki kept; M 41 at home behind a
  45° tree due south (hidden time > 1.5 h excluded).
- **Not done (your call, per the issue):** the card's Daily Visibility button still opens DV, which shows the stretch
  under way at dusk; for a target whose longest part is later, DV's rise/set differ from the card's Window.
- **Test:** London, 20 Dec, Min Alt 30, M/NGC targets incl. NGC 7023 → card Window 17:56–02:13, "Also up 03:51–05:59".

### #401 Combined Report wording — (see git log)
- Items 1–5 done; **item 6 (rig named in Stated Limits) not done**: the issue says it follows the 12a decision.
- 1: "see §9"/"see §Data Quality" → "see Data Quality".
- 2: `_calibrationNotes` — West change ≥15%: explained only if |actual/(cos dec2/cos dec1) − 1| < 15%, wording
  "explained by the move from Dec 55° to Dec 70°, for which cos(dec) predicts 40%" or "more than …; possible backlash";
  declinations unknown → says so. North change ≥15%: own note, never explained. `CAL_DEC_EXPLAINS_DEG` removed from config.
- 3: no pixel scale → "Dither amplitude: mean 2.00px, max 3.00px, n=2 — guide camera pixels" (no ", no imaging-sensor px).
- 4: new `SessionReportView._timeAccountingRows` used by screen and PDF (PDF now shows Meridian Flip — Waiting / Meridian
  Flip; parser's `meridianPct` had no other reader, removed). PDF failed invariants now "Warning — I5: …".
- 5: new `_unmatchedLines` (shared): "e.g. Session Log line 12, 40; PHD2 Guide Log line 9"; count in `UNMATCHED_SAMPLE_COUNT`.
- **Test:** open a night with a meridian flip, Download PDF Report: Summary rows match the screen; Data Quality lines.

### #393 Viewfinder equipment edits — (see git log)
- `loadSavedSelections` → `syncSelections` (async): clears a saved selection whose equipment no longer exists
  (setSelectedX(null)), sets both labels (placeholder when null), always calls calculate(). Run on view open and from the
  telescopes-updated / sensors-updated handlers (handlers return its promise).
- `calculate()` now reads SettingsManager selections (same source as the snapshot caption), not the label text.
- Also covers a deletion made while the Viewfinder was closed (cleared on next open).
- **Test:** Viewfinder → Manage Telescopes → set the selected scope's multiplier 0.8 → save: frame/results change at once;
  delete it: label "Select telescope...", results card placeholder, caption has no telescope.

### #391 Viewfinder stale sky image — (see git log)
- `init()` increments `dssRenderGeneration` instead of resetting it to 0; `destroy()` increments it too.
- Target size / Full moon / Crosshair checkboxes in Actual mode call `drawActual(lastFOVData)` instead of `calculate()`
  (Wider mode already redrew). showTarget only affects drawActual, so nothing else depends on it.
- Tests with a stubbed slow FOVHips.buildImage; both verified failing on the old code. No Guide change.
- **Test:** Viewfinder on an uncached target (IC 1805); while it loads, tick Crosshair (progress keeps going, not back
  to 0); then switch to Tonight and back with M 31 chosen: IC 1805's sky never appears under M 31.

### #392 Viewfinder Wider without DSS — (see git log) — **DECISION: took Option A (recommended)**
- New `FOVView.setMode(larger)` (moved from the toggle's click handler, unchanged logic) and `updateWiderAvailability()`
  (Wider button `disabled` = !showDSS; run in init and on the DSS checkbox). Unticking DSS in Wider → setMode(false)
  (removeDragListeners clears largeImage/dragBox, as before when leaving Wider).
- CSS `.mode-toggle-option:disabled` (opacity 0.5, not-allowed) in base.css; fov_mode tooltip adds "Wider needs DSS image
  ticked"; tutorial step + Guide updated. If you prefer Option B, drop this commit.
- **Test:** untick DSS image → Wider greyed, unclickable; tick it, Wider, then untick → back to Actual, no wider sky
  returns on rotate/drag; Crosshair/rotation never give a black canvas.

### #390 Viewfinder Wider→Actual frame offset — (see git log)
- `dragBoxCenter` now `FOVHips.tanToSky` about `_widerCenter` (pixel offsets are the image's tangent-plane coords).
  New `FOVHips.skyToTan` (forward gnomonic, null ≥90° away); `FOVCalculations.getTargetFrameOffset` uses it
  (far side → Infinity offsets, so isInFrame false).
- Tests: IC 1805→IC 1848 within 0.1′; NE/corner/W steps at Dec 0…±85 within 0.1′; target offset checks. Both fail on old code.
  (Test context gets the real FOVHips from a separate loadApp, since the #391 tests stub FOVHips.) No Guide change.
- **Test:** IC 1805 at 400 mm/APS-C, Wider, drag the frame onto the Soul, Actual → centered on IC 1848; Center during
  drag = Center in Actual. Try a target near Dec 80 (e.g. NGC 6543 region): target ellipse/“out of frame” state sensible.

### #382 Optimizer stale results — (see git log)
- OptimizerView.attachDocumentListeners (init) / destroy: selected-location-changed, min-altitude-changed,
  locations-updated, targets-updated → execute(); todo-list-updated → execute() only when Source is To Do List.
- resultsInputs gains locationKey (JSON of the location record) and poolKey (JSON of assembleCandidatePool);
  resultsCurrent compares them too. session gains locationName; viewDailyVisibility uses currentSession's
  date/location/Min Altitude.
- Tests in view-state.test.js (horizon edit, To Do change, db coord change, listeners, card night). Guide: target-optimizer.md.
- **Test:** Optimizer open → change sidebar location / Min Altitude → re-ranks at once; edit the horizon in Manage
  Locations, come back → re-ranked (✕'d cards return); remove a To Do target → gone on return.

### #387 Sequence Planner sliders — (see git log)
- handleSliderChange: clamp to [0, 100 − before]; lowering gives evenly to the targets after; raising takes free time
  first, then evenly from the targets after (smallest first, none below 0). `_lastTargetMaxPercent` removed.
- input listener without the mousedown/touchstart guard (keyboard works). calculateExposureCounts clamps each target's
  minutes to what's left before sessionEndJD. Snapshots unchanged.
- Note: the last target can now go above its built share once earlier targets give time back (the old cap prevented
  only that one path; dragging an earlier target down already allowed it). Past its set time the usual low-altitude
  warning applies — check you're happy with that.
- Tests: view-state (issue cases 1–2, free time, run-out; keyboard), planners (120% clamp). Guide: sequence-planner.md.
- **Test:** M 31 + M 45 at Sky Meadows 15 Oct: M 31→51, M 45 can't exceed 49; 3 targets 20/40/40 middle→90 gives
  20/80/0; Tab to a slider + arrow keys update the label/timeline.

### #373 (part) Desktop target version "null" — (see git log)
- Only the "either way" item: `_settingsHandler.put` stores `String(value ?? '')`; get already treats '' as none.
  Test in stored-data.test.js (fails on old code).
- **Option A chosen (2026-12-02):** Clear All Targets is now Admin Tools → Reload Target Database, both platforms.
  `reloadTargetDatabase()` confirms, then reuses `installTargetUpdate` with the newest source (bundled, or
  astryx.tools if newer): replaceTargets, restart. Best Months settings are kept, so the startup
  `calculateMissingBestMonths` recalculates every location calculated before. Removed the clear-only helpers
  (clearBestMonthsAltitudes, clearAvailableOptions, VisibilityTargets.clearFields). Admin Tools tutorial step and
  Guide section rewritten; Backup & Restore tutorial drops its clear step and restores over the current targets.
- **Test:** desktop and web: Admin Tools → Reload Target Database → confirm; app restarts, Best Months recalculate
  for each location that had them, Target Search works throughout. The "null" fix is covered by the unit test only.

### #414 build-release doc — 42881e2
- Identity table (tools.astryx.astryx, permanent), version in Cargo.toml + config.js (all bump steps edit both),
  MSRV 1.89, beforeDevCommand, explicit bundle.targets, data locations (db under Astryx/Astryx-dev, webview under id),
  MSI section + Photyx asides removed; justfile guide comment fixed.
- **Decision:** the issue says land after 15d (#446's version check); that check doesn't exist yet, so the doc doesn't
  point to it. Add a line when #446 lands. Windows/macOS db paths come from dirs_next::data_dir() docs, not a run.
- **Test:** read-through only.

### #417 Target Database appendix — d2c2ee1
- `guide/target-stats.py` (+ `just guide-stats`): prints all appendix figures; run on the July CSV from git it
  reproduces every old figure exactly, so the method matches. Appendix now t1795404695 / 14,027.
- Chapters say "over 14,000" (admin-tools, backup-restore, target-selection).
- **Not done:** adding "run just guide-stats" to astryx-data's deploy.sh (other repo). `just guide` couldn't run:
  pandoc isn't installed here (no installs) — rebuild the PDF and glance at the tables.
- **Test:** `just guide-stats`; PDF tables.

### #403 RA/Dec 60.0 seconds — 3caf3be
- `TimeUtils.formatRAHMS` / `formatDecDMS(deg, minus='−')` round to tenths first; ui-manager `_raToHMS`/`_decToDMS`
  removed, `FOVView.formatCenterCoords` uses them (keeps its ASCII '-').
- Checked on all 14,027 targets: 0 differences except the 263 that showed 60.0 (87 RA + 176 Dec, as the issue said).
- New tests/coordinates.test.js + a viewfinder test (fails on old code).
- **Test:** Object Detail for B 5 / IC 209 (RA), B 8 / Abell 262 (Dec); Viewfinder Center box for one of them.

### #409 measureSubGap speed — 743ebb4
- Sorted times + binary search per run; invalid times dropped (they never matched before); dithers keep original
  order for the sum, so results are bit-identical. Verified on 300 random nights in scratch + 40 seeds × 2 filters in
  performance.test.js against a copy of the old method. 6,000 × 2 s: measureSubGap 1,925 ms → 4 ms, parse 87 ms.
- No regression-corpus run (corpus not on this machine).
- **Test:** load any Autorun log in Log Analysis; Sub Gap row unchanged.

### #402 held date step overshoot — e13da58
- `held` set when a repeat actually steps (not when the hold delay ends, so a release between delay and first repeat
  still gets its one click step); reset on mousedown; keyboard clicks (detail 0) always step.
- New tests/date-input.test.js with hand-run timers (fails on old code).
- **Test:** hold ▶ in Daily Visibility, To Do List date (and Imaging Log if it has one — callers are DV + To Do only):
  release, date stays; single click = 1 day; Tab to button + Enter = 1 day.

### #413 toast stack — fc5ab11
- #toast-stack (fixed, top/right 1.25rem, flex column, gap 0.5rem, right-aligned, pointer-events none); toasts prepended.
  _addToast/_removeToast shared by showToast and the progress toast. role alert for errors, status otherwise.
  TOAST_SHOW_DELAY_MS / TOAST_FADE_MS in config. Classes unchanged so tests/ui/checks.mjs selectors still match
  (couldn't run them: Playwright not installed here).
- **Test:** start a Best Months recalculation, then save Settings — both toasts visible; every theme incl. Night/Matrix;
  two quick errors stack; desktop with backup folder missing shows both startup toasts.

### #408 damaged log — d3385d7
- _extractEvents: untimed first sub of a block skipped, untimed later subs don't move blockEnd; both push
  parseFailures {type:'untimed_sub'}. _extractImagingBlocks skips untimed subs. _settleScanFailureText no longer
  counts them as settle scans and adds "N sub line(s) had no readable time in the log and were left out."
- _loadLogs try/catch per file → error toast "Couldn't read <file>: …"; cli-tasks analyze-logs wraps parseLog, names path.
- Tests: fuzz (cut/delete/strip time/garble/CRLF/BOM/empty) over flipNight + twoRuns through parse + fuseNight; both fail on old code.
- **Test:** drop a Session Log with one sub line's timestamp deleted → report loads with the note; a non-parsable case → toast.

### #427 Optimizer summary counts — 7340e75
- scoreCandidates → {scored, eliminationCounts, totalEvaluated}; view fields scoredCount / eliminationCounts;
  renderResults(results) has no second parameter; "; N removed" added. Snapshot values and shape unchanged (key kept).
- Test in view-state.test.js (fails on old code). Guide target-optimizer.md: a sentence after the reasons table.
- **Test:** run Optimizer, ✕ two cards → "top 37 of N; 2 removed" + reasons; Best Combinations and back; leave and return.

### #452 dead code — 8bd0f26 (partial)
- 10 methods + MAX_SEARCH_RESULTS + 4 LOG_ANALYSIS values removed; grep of src/tests/regression-tests/docs/guide found
  no other use, no dynamic access. The 4 values are already in threshold-calibration.md §11 table (nothing to move);
  config's LOG_ANALYSIS header notes they're left out.
- `marked.min.js` and its index.html script tag removed later at Stan's go-ahead (2026-12-02; left over from markdown reports, now PDF). `just ui-test` / `ui-tutorials` not run (no Playwright).
- **Test:** app starts; To Do List add/remove; Target Selection filters; Imaging Programs progress.

### #443 appearance-changed — 01f8677
- SettingsManager.applyTheme adds a once 'load' listener (only when href actually changes) → dispatch
  'appearance-changed'; applyFontSize dispatches directly. update* apply before save.
- Listeners: Yearly (render/destroy, redraws lastGraphData), SeqPlan (_redrawTimeline also on the event, removed in
  destroy), ToDo (new renderCurrentSort(), split out of renderToDoList, so no calculateNight; only if
  #todo-rise-chart present), Viewfinder (refit()). Daily Visibility not hooked (06e/09f not done yet).
- New tests/appearance.test.js (fails on old code).
- **Test:** each of Yearly / SeqPlan with a plan / To Do chart / Viewfinder: switch every theme and font size from the
  sidebar, chart updates with no resize; leave the view and switch again — no console errors.

### #407 Viewfinder overlays follow theme — bd5ef00
- 11 `--fov-*` vars (background, frame, marker, marker-blend, outline-shadow, target-fill/outline, moon-fill/ring/dash,
  wider-shade) in each theme's second :root block; non-Night = old literals. FOVCanvas.readColors() in clear() (both
  Actual and Wider draws start with clear()).
- **Decision:** Night markers use `source-over` instead of `difference` (difference with red turns white stars cyan).
  Night shade is rgba(10,0,0,0.6). Night values are my picks — Stan to judge brightness.
- Test in viewfinder.test.js (fails on old code). Guide: viewfinder.md overlays table + paragraph.
- **Test:** Viewfinder Actual + Wider, Target size/Full moon/Crosshair on, in all five themes; Night all red; switch
  theme with the view open (redraws via #443).

### #416 tutorial text — b9cb150
- Admin Tools complete → "Next comes Backup & Restore…". GS open-system-equipment → "Open the system menu (≡) in the
  top right." TS close-details → "Click Close. …" (Esc no longer mentioned). Settings complete lists what it covers;
  new `backup-folder` step (target #backup-folder-row, hidden on web → centered callout, text covers both).
- data-security: first paragraph covers both versions; browser paragraph prefixed "On the web version".
  **Decision:** kept the Safari/Vivaldi wording (issue says naming a browser is your call).
- Numbers from APP_CONFIG: FONT_SIZE_*, FILTER_MIN_SIZE_RANGE / FILTER_MAX_MAG_RANGE, SEQ_PLAN_MAX_REORDER_TARGETS
  ("With up to N targets … with more"), BACKUP_RESTORE_AGE_WARNING_DAYS[0].
- Not run: TutorialEngine.validate / just ui-tutorials (no Playwright). Settings has one more step, so someone
  mid-Settings tutorial resumes one step early (#447).
- **Test:** run Settings tutorial on web (Backup Folder step centered) and desktop (points at row); Getting Started
  data-security + system-menu step; Admin Tools last step; Target Search close step.

### #415 tutorial resumes at Restore Complete after reload — 1e216bc
- TutorialEngine.start(id, { atSavedStep }) — uses the saved step if _stepReady, else _resumePlan. Used only by
  app.js's after-reload resume. New TutorialEngine.saveForReload() (saves _currentStepIndex + sets
  RESUME_AFTER_RELOAD_KEY), called by handleRestoreExecute instead of setting localStorage itself.
- Issue premise outdated: reload is now immediate (not 1500 ms), so the 600 ms delayed save could be missed —
  saveForReload covers that.
- restore-targets text: "Astryx reloads and the tutorial carries on." Test in tutorial-resume.test.js (fails on old).
- Not run: just ui-tutorials backup-restore (no Playwright).
- **Test:** Backup & Restore tutorial through the restore, web and desktop: after reload shows "Restore Complete".
  Exit mid-tutorial elsewhere, Resume from menu → still starts at the ≡ way-in step.

### #420 time utility tests — 0866042
- Already covered before this: getTonightStringAt cutoff + computer zone (tonight.test.js, #367), parseTargetCSV
  accept/reject (csv-import.test.js, #369), precession θ Persei (reference-cases.js).
- Added to time-zones.test.js: wallClockToInstant over 6 change nights (home ×2, Cerro Tololo ×2, Auckland ×2),
  expected instants from Intl; Auckland/Chatham standard offset, isDSTOnDate change nights, formatLocalTime.
  Kept the sites local (not in sites.js) since no other test needs them.
- New tests/input-parsing.test.js: DateInput.parse in mdy/dmy/ymd (accept + refuse incl. 02/30, leap day),
  TimeInput.parse (accept + refuse incl. 2400).
- No app code changed; nothing for you to test in the app.

### #423 backup/restore tests — 2256d55
- tests/fixtures/backup/web-userdata.json: one web backup with today's shapes plus the older ones from item 5.
- backup.rs: a_web_backup_restores_on_desktop_with_every_value restores it through sql::restore_stores (as
  BackupManagerTauri sends it) and checks every store's records field by field (blank ↔ null, 4 ↔ 4.0).
  Proved it fails if insert_session drops rotation.
- tests/backup.test.js: items 1–4 (generateBackupData, compare identical/newer/older incl. desktop-shaped data,
  storeInBackup, restoredSettingsData, web restoreStores writes, handleRestoreExecute's warning + error path).
  Proved the identical test fails if canonicalJson stops dropping blanks.
- **Finding (not fixed, your call):** an older backup that still holds Best Months (bestMonth/peakAltitude in
  targetDatabase, from before they were stripped) never compares identical on Target Database, since the current
  side is stripped and the backup side isn't. Fix would be canonicalStore stripping the same 4 fields (+ the old
  bestMonthCalculated) from targets on both sides. The test compares a backup as written today.
- No app code changed; nothing to test in the app.

### #426 Daily Visibility + Moon dial tests — 8e7cab7 (partial)
- Item 1 (rise/set/neverRises vs altitude scan incl. #279 morning rise; Blocked via assembleSkyglowData with
  Use Horizon on/off) → consistency.test.js. **Decision:** there rather than planners.test.js, since consistency
  already loads Daily and holds the #377 Blocked test.
- Item 3 → new tests/moon-dial.test.js (Guide table, half-Moon example, monotonic in brightness, Moon down/new).
- Item 4 was already covered by #378's tests in planners.test.js (no shading without Best Month; shared nightScore).
- **Left open:** item 2 (night without darkness) waits on your #384 decision; item 5 (DV vs Imaging Log separation)
  waits on 06f item 3. Issue stays open for those.
- No app code changed; nothing to test in the app.

### #431 Sequence Planner tests — a8fe24e (partial)
- Item 1: Custom start on change nights was already tested (#385, dst-nights). Added the timeline axis's hour
  labels on US and Chilean change nights (each label = Intl time at its x, whole hours, repeat count).
- Items 4/5/6 already tested by #387, #388, #389 (view-state / planners). Reset & Optimize / reorder cap not added:
  the cap is computed from the current results each move, nothing separate to test without the DOM.
- **Left open:** items 2/3 (events inside their turn, no overlaps, count vs timeline, the listed plans and the
  handover sweep) are 08b = #386, deferred for your decision; strengthening checkPlanRules now would fail on
  that bug. Issue stays open for them.
- No app code changed; nothing to test in the app.

### #434 Viewfinder tests — efdddda (partial)
- Items 1/2/3/5 already tested by the fixes' own tests (#390 dragged center + target offset, #391 stale downloads +
  one build per overlay tick, #392 Wider without the image, #393 equipment edits/deletes).
- Item 6: #403's test had the minute and 24 h carries; added the hour and degree carries.
- **Left open:** item 4 (slow tiles) waits on #432 (open, not on this branch).
- No app code changed.

### #435 Imaging Log tests — 2d30d0b
- New tests/imaging-log-totals.test.js (6 tests, in-memory DBManager stub): items 3, 4 and 5's Project Status.
  Proven to fail if deleteProject stops deleting sessions.
- Already covered: items 1/2 by #394/#395 (imaging-program-designations), item 5 Catalog Coverage and item 6's
  blank parsing by #355 (imaging-log-cleanup), the Rust blank round-trip by imaging_sessions.rs
  `blank_numbers_and_times_come_back_null`.
- No app code changed. Issue can close.

### #437 Log parser tests — 61ae248 (partial)
- Item 1: tests/fixtures/phd2/guide-log.txt (made up, 302 lines, survey §3 format: calibration, a Bin1 session,
  a Bin2 session with no Guiding Ends) + tests/phd2-parser.test.js (7 tests). Proven to fail if a settle
  terminator stops clearing `settled`. Every fixture line matches _KNOWN_PHD2_LINE_PATTERNS.
- Item 2: PHD2 fuzz (empty, cut at every line and mid-line, deleted line, time removed, digits garbled, commas
  doubled), CRLF identical, BOM. Autorun: #408 had deleted/untimed/garbled lines; added a cut at every
  character, an empty and BOM-only log, and CRLF/BOM giving the identical parse.
- Item 4 (night date): already tested (session-analysis "a log is dated by its night's evening").
- Item 5: performance.test.js parses and fuses 6,000 subs (~0.6 s, limit 3 s).
- **Left open:** item 3 (clock-change nights) waits on #397 (deferred, needs your decision); item 6 (ms subs,
  "Meridian Flip 2#", versioned PHD2 first line, fixture lines vs _KNOWN_ASIAIR_LINE_PATTERNS) waits on #436.
- No app code changed.

### #440 Session analysis tests — 88ec576 (partial)
- Item 5: tests/log-thresholds.test.js checks every LOG_ANALYSIS / PHD2_GUIDE_THRESHOLDS value against its
  threshold-calibration.md line, or lists it as not from the document; the key lists must match exactly, so a new
  value has to be placed. Proven to fail when a value changes.
- Item 6: tier bands at 1.2x / 2x (equal is not over), Unknown with no guide frames and kept out of the median,
  cut short Reject, unsettled / guide failure Marginal. Proven to fail with >= or no-guide subs in the median.
- Items 2, 3 already tested (#398 D3 per dither, #399 short guide exposures / I6 / D7).
- **Left open:** item 1 (clock-change fusion) waits on #397; item 4 (binned D15) waits on #438; item 6's
  "uniformly bad night" waits on the 12a decision (#410).
- **For you:** AF_DURATION_OUTLIER_FACTOR 1.5 x 109 s = 163 s, but the calibration doc's "Slow AF" flag is > 150s.
  Not changed; listed as not taken from the document.
- No app code changed.

### #442 Log Analysis tests — 9198562 (the issue can close)
- New tests/log-analysis.test.js (11 tests). Items 1-4: LogAnalysisManager + CliTasks 'analyze-logs' with
  window.__TAURI__.core.invoke stubbed and pdfMake.createPdf stubbed (pdfmake.min.js doesn't load under Node;
  the real _docDefinition still runs). Item 6: screen vs PDF finding counts, Data Quality invariant labels,
  unmatched / no-guide lines, no §.
- Items 5 (CSV) and 7 (calibration note) and item 6's Summary rows were already tested (#400, #401 tests).
- Proven to fail when the PDF's severity label changes and when learning moves before the same-night refusal.
- Note: a flats-only night learns before it's refused for having no light subs. The Guide's "nothing learned"
  covers only the earlier refusals, so this matches it; the test records it.
- No app code changed.

### #445 App shell tests — aa6ebae (partial)
- New tests/app-shell.test.js (5 tests), items 1-4, no DOM: theme variables (incl. the FOV canvas's
  `--fov-${name}` reads and runtime setProperty --sidebar-width), theme parity, IDs (page, each template,
  template vs page, any two templates — none shared today), all 80 js/ scripts loading in order with a
  permissive browser stub (include/ libraries left out), tooltip keys both ways (107 texts).
- Proven to fail: --fov-frame removed from night.css; config.js moved last; a template ID added to the page;
  a TOOLTIPS key renamed.
- **Left open:** items 5-10 are checks.mjs (Playwright) cases; the issue says to install Playwright first, which
  the autorun rules forbid. Item 5's `#todo?q=50%` and the startup-step case are already in startup.test.js (#356).
- No app code changed.

### #446 Desktop shell and release tests — 11386f2
- New tests/desktop-shell.test.js (4 tests): CSP covers every URL under APIS (any depth) + TARGET_REMOTE_DATA_URL;
  ipc:/base-uri/form-action/_headers (#358 test moved from viewfinder-hips with the mirror test); versions
  (config vs Cargo.toml vs Cargo.lock, line match); capabilities (each fs fn called, direct or destructured,
  has fs:allow-*; dialog/opener granted; only scope is fs:scope-appdata-recursive).
- Rust: lib.rs test that DATA_FOLDER is Astryx-dev under cargo test. 15c's write/zip/cli checks already had tests
  (backup.rs file_tests, cli.rs tests). read_zip_backup's check is `app.fs_scope().is_allowed` and needs an
  AppHandle — not unit-testable without a mock app; left.
- Proven to fail: Open-Meteo host changed; APP_VERSION bumped alone; fs:allow-read-dir removed; a Downloads scope added.
- **For Stan:** `fs:allow-write-text-file` is granted but nothing calls writeTextFile — likely removable (left,
  needs a desktop test). Item 5 (release workflow) needs a tag push: not done.
- No app code changed.

### #450 Tutorial and Guide tests — 202081f (partial)
- New tests/tutorial-definitions.test.js (4 tests): step fields/type/waitFor/unique ids/click targets; chain
  visits all 17 once, ends at log-analysis; selectors (#id quoted in source, or a numbered ID whose prefix is
  built with `${`, e.g. optimizer-card-${index}; .class; [attr="v"]) found in index.html or js (not tutorials/);
  Guide appendix "t<version>, generated on <date>, which holds <count> targets" + every "over N,000" in the Guide.
- The menu is built from the registry (ui-manager.js), so it covers the chain by construction.
- Proven to fail: #sidebar-to-do-list renamed; todo's nextTutorial skipping ahead; a bad waitFor; appendix count changed.
- **Left open:** item 2's 16b cases (moved/gone stepId, index past end) wait on #447 — today a saved index past
  the end throws in _stepReady(undefined). 16a's after-reload resume is already tested (#415). Item 3 is Playwright.

### #454 Convention and escaping checks — debc20a (partial)
- New tests/html-escaping.test.js (3 tests), item 2: canary `<b class="canary">"'&` in every string of a project
  + session (renderProjectCard), Catalog Coverage, populateRestoreFileInfo (3 verdicts), showNewerBackupModal.
  escapeHtml is already DOM-free (17a landed). Stub document keeps innerHTML per id.
- Proven to fail: escape removed from project name, session location, catalog, restore file name, backup version.
- **Left open:** item 1 (conventions ratchet) has a "For Stan to decide" (all six patterns or only styles and
  colours) — not started. Item 3 is Playwright.
- No app code changed.

### #419 Settings and config cleanups — f49f53f
- Deleted SettingsManager.reload and the unused optimizer candidate count (getter/setter, Settings populate/save).
  ?? for getSetting and every settings default. New APP_CONFIG: DEFAULT_MIN_ALTITUDE_DEG, DEFAULT_BACKUP_DELAY_MINUTES,
  DEFAULT_BORTLE, DATE_POPUP_GAP_PX. Default/empty horizon from NOTIONAL_HORIZON. SEQ_PLAN_MAX_EARLY_START_MINUTES
  comment moved back. Two misindented methods fixed; separators removed from settings-manager.js and utils-html.js
  (14 other js files still end with them — not in the issue, left).
- Item 6: precessFromJ2000/currentEpoch moved from TimeUtils to astro-core.js (globals); ui-manager and
  reference-cases updated; CLAUDE.md and astro-core header say only Object Detail's JNow display is precessed.
- Items 4 (Manage Locations styles, #350) and 7 (escaping row) were already done.
- **Stan to check:** Object Detail's JNow RA/Dec; a location saved with an empty horizon box; Settings opens/saves.

### #422 Astronomy and Best Months cleanup — a81785d, 713f4fb, 3051741 (partial)
- Step 1-2 (a81785d): radiansToHours gone; ² and ° restored; SIDEREAL_DAY_RATIO and OBLIQUITY_J2000_DEG once in
  astro-core.js; ASTRONOMICAL_TWILIGHT_DEG and the coarse/refine search steps once at the top of astro-sun.js (the
  sun's and moon's obliquity formulas left as published, per the issue). All Locations cancelled partway counts only
  finished locations (new test, proven to fail on the old code).
- Step 3 (713f4fb): day count from the year (buildTwilightCache stops at next 1 Jan; loops use twilightCache.size) —
  2026 unchanged, no snapshot moved; a leap-year test proven to fail on old code. BEST_MONTHS_DAY_SAMPLING_STEP,
  BEST_MONTHS_TYPE_SCORING, BEST_MONTHS_DEFAULT_SCORING in APP_CONFIG. Event: BestMonths.onLocationCalculated, set in
  App.init to dispatch 'best-months-updated' — the app.js listener and tests/ui/checks.mjs listener still get it.
- Step 4 (3051741): results panel + summary inline styles → misc.css; CLAUDE.md toast row has 'info'.
- **Left open:** per-location "Calculated" date in Object Detail (a stored-settings shape change — wants Stan's
  OK on migrating lastBestMonthsCalculated); sky-brightness constants in calculateSkyLight/solarBrightnessUltraSmooth
  (not in the issue's approach steps).
- **Stan to check:** Best Months modal (single and All Locations, and cancelled) in all five themes; a location
  edit still refreshes the target list when Best Months finish.

### #424 Targets, search and To-Do cleanup — 8352497 (partial)
- Item 2: To Do scope = DataManager.searchTargets(query) filtered to the To Do ids. Item 3: TargetFilter.pinnedDesignator
  / toDoDesignator (any designator), used by the badges and Object Detail's buttons; Unpin/Remove act on the name
  the entry was made under. Item 4: header; _resolveSaved fallback removed. Item 5: CATALOG_PREFERENCE comment.
- New tests/target-aliases.test.js (2 tests), both proven to fail on the old code.
- Item 1 (2026-12-02, Stan said delete): Import Target Database removed — menu item, template, UIManager.openImportTargetsModal/
  importTargets, DataManager.importTargets, tutorial step, Guide row, unused .menu-item-disabled. CSVUtils.parseTargetCSV kept
  (loads the bundled CSV). User-entered targets, when wanted, get their own store (so a reload/update doesn't wipe them).
- **Stan to check:** with To Do ticked, "m31" finds M 31; C 9 pinned as Sh 2-155 shows Unpin in Object Detail.

### #425 Daily Visibility and Yearly cleanup — d6a01c3, dab89f8, 9eba204, 79d4348, ecdbc60, 0f6399a, 29efcae
- Item 1 (d6a01c3): calculateImagingScore deleted; each night carries moonIllum from getNightMoonPhase;
  YEARLY_FULL_MOON_ILLUMINATION. Full-Moon circle nights identical at home/Cerro Tololo/Helsinki before and after.
  **Snapshot re-recorded:** `yearly`'s 4th column was imagingScore.score, now moonIllum; first three columns and
  maxAltitude checked identical by script.
- Item 2 (dab89f8): calculateTwilightTimes returns only JDs; undefined locationName, unused dateStr, duskPct/dawnPct,
  stale comments, calculateYearly's argument, six dead CSS rules removed.
- Item 3 (9eba204): buildHorizonLineSamples → astro-target.js getHorizonLineSamples (output proven identical on a
  7-point horizon); Target-Moon Separation = getMinMoonSeparation over rise/dusk→set/dawn (whole night if the
  stretch is outside the night). Guide text updated. New test in consistency.test.js (Pleiades, 23 Feb 2026, Moon
  closest mid-stretch), proven to fail on the old code.
- Items 4-5 (79d4348): timeline noon window via getNoonToNoonWindow; default target via setCurrentTarget.
- Item 6 styles + item 8 (ecdbc60): inline styles → CSS (#timeline-gradient, .time-marker, .timeline-overlay,
  .cloud-band-wind(-svg), .yo-graph-svg), --dv-timeline-height / --dv-cloud-strip-height; 3 more dead rules
  (.timeline-container/.timeline-gradient/.timeline-labels matched IDs only); `target.common ?? ''`.
  The `offsetWidth || 800` / `clientWidth || 1100` keep `||` on purpose (0 = hidden).
- Item 6 numbers (0f6399a): DV_TIMELINE_HEIGHT_PX, DV_DARK_SKY_BRIGHTNESS, DV_GRADIENT_STOPS,
  DV_ALTITUDE_CURVE_SAMPLES, DV_FORECAST_DAYS_AHEAD, DV_FORECAST_CACHE_MS, DV_WIND_FALLBACK_WIDTH_PX,
  RESIZE_REDRAW_DELAY_MS, YEARLY_GRAPH_*, YEARLY_MOON_SEPARATION_SCALE_DEG, YEARLY_SCORE_CONTRAST; Yearly's 32px
  padding now read from the container's style.
- Item 7 (29efcae): Yearly year = 1st of month → day before a year later (365/366); grid from data dates
  (YearlyObservabilityView.monthStarts); every /365 → /dayCount. Guide updated. New planners test, proven to fail.
- **Not done:** the "Blocked loop" (points to 06b, a separate issue); the remaining drawing literals (font-size
  formulas, label offsets, wind chart 45/3, colour math) — not listed in the issue; left as is.
- **Stan to check:** Daily Visibility timeline looks unchanged (markers, curve, min-alt/horizon line, cloud strip
  incl. wind band and "unavailable" state, with Cloud Cover on); separation number; Yearly graph unchanged in
  width/height, month lines, full-Moon circles; resize redraw both views.

### #428 Optimizer cleanup — 149f837, 4ec06f6, 2084c57
- Items 1-2 (149f837): peak = getPeakAltitude over the window; card Moon = getMinMoonSeparation over the window
  (minAltitude -90: the target is above Min Altitude throughout its window anyway); Moon score samples from new
  astro-moon.js getMoonSamples (moon up by calculateHorizonDepression, as isMoonUpDuring). Guide: dropped "every
  10 minutes", noted the Moon horizon and what the card's Moon figure is.
  **Snapshot re-recorded:** only peak (up to +0.12°) and moonSeparation (up to −2.1°) moved; no score moved.
- Items 3-5, 7 (4ec06f6): OPTIMIZER_WEIGHTS, OPTIMIZER_MIN_WINDOW_HOURS, OPTIMIZER_FULL_WINDOW_HOURS,
  OPTIMIZER_MOON_FULL_SEPARATION_DEG, OPTIMIZER_MOON_STEP_MINUTES, OPTIMIZER_COMBINATIONS_PER_SIZE in APP_CONFIG.
  The altitude score's 90 is the zenith (geometry), left. STUB comment, JSDoc fixed, `??` defaults, pinnedCount.
  `target.type || 'Unknown'` kept inside the `??` on purpose: '' type means unknown.
  **Bug found and fixed:** generateCombinations([]) returned [] (✕ every card, then Best Combinations → TypeError
  on combos.singles); now always returns the three groups. Test added, proven to fail.
- Already done by earlier issues: getOptimizerCandidateCount / #optimizer-candidate-count, _totalEvaluated,
  elimination `?? 0`, the riseJD/setJD ternaries, the stale comments and orphaned JSDoc.
- Item 6 (2084c57): every static inline style → optimizer.css classes; custom time `.concealed`, Filter Targets
  `.disabled` (menu tests the class).
- **Stan to check:** Optimizer cards and combination cards look unchanged (rank + ✕ column, buttons right-aligned,
  elimination line); Custom start shows/hides the time box; Filter Targets greyed and unclickable until a pool is
  loaded, then clickable; ✕ all cards then Best Combinations shows empty sections; Optimizer tutorial runs.

### #430 Sequence Planner cleanup — 55e16bf, 819260f, f5c8507, 6c32340, a13ec5a
- Item 1 (55e16bf): Guide says an exposure starts at the last length typed for that target, else 300, and a new plan keeps those.
- Items 2-3 (819260f): overhead defaults in APP_CONFIG (SEQ_PLAN_DEFAULT_*), one table read by loadSettings/saveSettings/buildSessionConfig; settings saved in one write (SettingsManager.saveSettingValues); setFramesPerDither deleted. Test in view-state.test.js.
- Items 4-5 (f5c8507): userOrder/suggestedOrder/orderOverridden and markerCount deleted; imaging events carry ra/dec and the timeline curve uses them instead of DataManager.getTarget. No snapshot moved.
- Items 6, 8-10 (6c32340): window resize listener removed; one debounced _redrawTimeline used by the ResizeObserver and appearance-changed (delay now RESIZE_REDRAW_DELAY_MS); ?? defaults; slider min/max read as Number (always set in markup); COLORS used by the blocks, eventMarker deleted; stale banner/JSDoc fixed; render's currentSession guard dropped.
- Item 7 (a13ec5a): inline styles to seq-plan.css; custom time uses .concealed; footer's contradictory inline display removed (it was always flex, so no visible change intended).
- Judgement: canvas CSS height dropped because init sets CANVAS_HEIGHT (210) inline anyway.
- Stan should check: overhead settings persist across reload; timeline altitude curves; Move up/down buttons; resizing the window and changing theme/font size redraws the timeline once; Custom start shows/hides the time field; Imaging Plan card, target rows, total images footer, and the target detail modal (Duration right-aligned) look unchanged.

### #433 Viewfinder cleanup — 9e40400, 96b362a (items 1-3, 6-10; 4 and 5 left)
- Items 1, 6, 9, 10 (9e40400): Guide's Wider paragraph now says the card/Target size/target rows go when the target's center leaves the frame (and come back over it); fetch guards use `== null` so RA 0h / Dec 0° fetch (test, proven failing on old code); results grid, Moon note (.active), Center box (.active) to fov.css; "×" in Target Size; one drawCrosshair(cx, cy, angle) with FOV_CROSSHAIR_* and FOV_NORTH_MARKER_INSET_PX in APP_CONFIG; DSSCache forwarders and largeMode deleted (test now stubs DSSCache on the context); header comment fixed.
- Items 2, 3, 7, 8 (96b362a): FOVCalculations.normalizeRotation → (−180, 180] for typing (field rewritten on change), ↺/↻ and the caption; ↺/↻ on pointer events + click with detail 0 for Enter/Space; hold delays FOV_ROTATE_HOLD_DELAY_MS/FOV_ROTATE_REPEAT_MS; Wider drag on pointer events with setPointerCapture, `touch-action: none` only while draggable (class fov-canvas-draggable, removed when the canvas is cloned back to Actual); Snapshot disabled (in markup and by calculate) until telescope+camera; snapshot closes on Escape and in destroy(). Tests for rotation/keyboard and Escape/destroy, both proven failing on old code. Guide updated (range, keyboard, touch, Snapshot disabled, Escape).
- Judgement: the caption's rotation now uses the same (−180, 180] range (was 0-359), per "one range whatever sets it". Kept the input's min/max of ±180, so its native spinner arrows still stop at ±180 rather than wrapping (wrapping them needs rewriting the field mid-input).
- Left for Stan: item 4 (device pixels vs full-size snapshot: needs his choice). Item 5 (tan scale for wide lenses): changes how the sky image, the canvas scale and every overlay line up (target ellipse, Moon, drag box, target offset), so it needs checking by eye in the app; not done unattended.
- Stan should check: Guide Wider paragraph; ↺/↻ with mouse, holding, and Tab+Enter/Space; typing 400 then Tab shows 40; caption rotation e.g. −90° instead of 270°; dragging the Wider frame (mouse; touch if a touch screen is to hand), and that the page still scrolls by touch in Actual; Snapshot disabled with no camera; Escape closes the snapshot; Moon note and Center box still show; results card layout.

### #436 Log parsers cleanup — 1e4f04c
- All six items done. Tests: ms subs give imagingTotalS 3.5 (0 before), flip 2# gives pause and flip time with no parse failure, a versioned PHD2 header is recognised with no unmatched line, the test nights have no unmatched lines. The first three fail on the old code.
- Judgement calls: I renamed the ms-aware extractor to `_extractExposureFromLine` and deleted the s-only one, so both pipelines share one. The ERROR_CODES comment now reads "all code 7", taking the comment's own correction. There's no ASIAir fixture file, so item 6 tests the inline test nights (flipNight, gapNight).
- **Stan must run `regression-tests/doit.sh`.** There's no .venv or TestLogs here. Only nights with ms light subs or flips past 1 should change.
- The Guide didn't need a change.

### #439 Session analysis cleanup — 63804fc (items 1-3, 7)
- Item 1: fixed the fusion and detector headers. The ELR.p* tags elsewhere are left as they are; the issue doesn't say what should replace them. I deleted FusedSession.recommendations, which was never filled or read; the harness builds its recs separately.
- Item 2: D8 now reads RMS_ELEVATED and RMS_HIGH from PHD2_GUIDE_THRESHOLDS. The values are the same, so nothing changes.
- Item 3: D10 uses SessionFusion._median. **This changes the info finding's spread %** on nights with an even number of calibrations. The test fails on the old code.
- Item 7: done. The regression harness stubs SettingsManager and loads SessionInvariants before fuseNight is called, so it still works.
- **Waiting for Stan:**
  - item 4 (which info findings to keep: the issue says to agree it first);
  - item 5 (D11 minimum count: it changes a warning users see);
  - item 6 (measureSubGap reuse: a performance refactor I can't check against the corpus).
- **Stan must run `regression-tests/doit.sh`.** Only D10 spread text should change.

### #441 Log Analysis view, report and CLI cleanup — 7c441bf (items 1-4, 5 second half, 6-8)
- Item 1: fixed the stale headers and comments in session-report-view/pdf. The parser `runs` comment was already fixed in #436. I removed the ELR.p5-2/p5-3 tags in these two files.
- Item 2: added `.session-report .session-report-muted` and `.session-report-subsection` to reports.css. The class is scoped under `.session-report` so it beats `.session-table td`. The verbose rows are hidden by `.session-report-timeline:not(.session-report-show-verbose)`, and the checkbox toggles the class on `#combined-timeline-table`. `_applyVerboseVisibility` is deleted. The waiting note in log-analysis-view.js already had no inline style.
- Item 3: guards deleted. session-analysis.test.js had no DataManager, which the guard had hidden; it now has a stub with no rigs.
- Item 4: the dusk/dawn calls are gone, along with the date parse, DST and noon they needed.
- Item 5, second half: Focus (screen and PDF) reads D13_* and D11_STAR_SIZE_TREND from fs.findings, through `_focusFindings`.
- Item 6: changed to `??`. Two judgement calls:
  - The AF trigger keeps a `?? '?'`/`?? '—'` fallback, because the legacy autofocus events have no trigger.
  - Star Lost now shows the count, so 0 instead of "—". This is visible; the Guide sentence is updated.
- Item 7: `_imagingEquipment` is shared. The PDF still leaves out the multi-rig note, as before.
- Item 8: re-indented; the trailing rules are deleted in all three files.
- Snapshot check (scratchpad report-snap.js, two-target night): the HTML diff is only the style→class swaps, the timeline table's id/class, and Star Lost 0. The PDF diff is only Star Lost "0". The Focus section is unchanged.
- **Left for Stan:**
  - Item 5, first half: the Summary's waiting/flip split is still summed in the view. The parser summary's pauseTotalS/flipTotalS come from the legacy events. They may not equal the run-event split the comment says the timeline matches, and I can't check that against the corpus.
  - `pixelScale || 1` (13b item 3): left alone. A parsed 0 pixel scale would zero every RMS under `??`, so `||` looks deliberate there.
  - Item 9 needs agreement.
- Test: Focus reads the findings, and Star Lost shows 0. It fails on the old code.
- Stan to check in the app: the Show all events toggle, and the muted text and h5 spacing in every theme.

### #444 App shell cleanup — 850539b, 7e3b176, 53afb30, 142d734 (items 1-7)
- 850539b item 1: openModal(templateId, title, onAction, headerButton) — callers pass { label, action, disabled }; no template IDs left in openModal. Save Location now reaches saveLocationFromForm through the Manage Locations onAction ('save'); Import Targets' hand-added button folded in. ImagingLogView.openModal passes headerButton through. #modal-save-btn id kept (tutorials + ui checks target it).
- 7e3b176 items 3-7 (JS): route default 'target-select'; updateSidebarActiveState, typeof TUTORIAL_REGISTRY / VisibilityTargets guards, clearAllTargets' try around clearFields deleted; parseQueryString, redrawCanvasCharts and the 'initialize ' space were already gone. New APP_CONFIG TOOLTIP_DELAY_MS, SYSTEM_MENU_OFFSET_PX, TUTORIAL_RESUME_DELAY_MS (all 500/5/500, unchanged). Bundled-target reload now TARGET_UPDATE_RELOAD_DELAY_MS — **behaviour change: 500 ms → 1500 ms**, as the issue asked. Toast 10/300 ms were already in APP_CONFIG. console.log → Log.debug in App.init. Tooltip mouseout ignores relatedTarget inside the host. initSidebarToggle localStorage in try. openUserGuide `!window.__TAURI__`. About icon ℹ️ (U+2139 U+FE0F). Left the other `typeof window.__TAURI__` uses in ui-manager (only openUserGuide was named). target-filter.js's typeof ToDoView guards not listed in the issue, left.
- 53afb30 item 2: Backup Folder buttons via hidden; #sidebar-current-target .has-target class for cursor; #modal-header-buttons and the Settings template's 8 inline styles → base.css classes (.settings-inline-row etc., input widths under .form-group for specificity). #modal-subtitle was never shown by anything → element, CSS and closeModal code deleted. Opacity on Restore/Continue already gone. Init-error template already clean. **Best Months template's inline styles left** (its JS toggles style.display; component 17 sweep).
- 142d734 item 3 CSS: every listed selector re-grepped (index.html, src/js, tutorials, guide/chapters, tests, plus runtime-built prefixes) — none referenced. .timeline-marker*, .marker-icon/-time, .altitude-override-indicator, .cloud-band-desc were already gone. Mixed selector list at base.css altitude-override-active kept its live selectors. A few stray triple blank lines collapsed.
- Item 8 (keyboard access) **for Stan to decide** — not done.
- Tests: just test-js 0, just check 0 after each commit. **just ui-checks / ui-tutorials not run** (no Playwright) — Stan please run, markup changed (Settings rows, modal header, About icon).
- Stan to check in app: each modal's header button (Settings, Locations, Backup, Restore picker → Continue enables on file pick, Restore confirm, Project, Session, Program, Import Targets); tooltip on theme trigger label→arrow; current target pointer; Settings layout; web hides Browse/Clear.

### #448 Tutorial engine and menu cleanup — 98fd510 (items 1, 3, 4, 6, 7)
- Item 1: TutorialManager.tutorialsInOrder() follows nextTutorial from 'getting-started', then appends anything off the chain; setupSystemMenu uses it. Test in tutorial-definitions.
- Item 3: `_stepTimer` holds advance(true)'s 600 ms timer and the scrollTo 400 ms settle; _teardown clears it. Test with fake timers in tutorial-resume (fails on old code).
- Item 4: reposition on document scroll (capture) + window resize while a callout with a target shows; persistent highlight via new _placeHighlight. Flash highlight not moved (it animates out).
- Item 6: validate() drops 'event' (definitions test too), uses _findTarget.
- Item 7: APP_CONFIG TUTORIAL_ADVANCE_DELAY_MS 600, TUTORIAL_SCROLL_SETTLE_MS 400, TUTORIAL_PANEL_MARGIN_PX 16, TUTORIAL_CALLOUT_GAP_PX 12, TUTORIAL_HIGHLIGHT_PADDING_PX 4 (values unchanged); .tutorial-modal-next class.
- Guide Introduction: the menu is in the order they're meant to be taken.
- **Not done:** item 2 (Admin Tools way-in clicks) — issue says land it with or after 16b so saved progress doesn't shift; left for Stan. Item 5 for Stan to decide. Item 8 optional, not done.
- just test-js 0, just check 0. **ui-tutorials / ui-checks not run** (no Playwright).
- **Test in app:** Tutorials submenu order (Getting Started first … Log Analysis last); during a scrollTo/click step scroll a modal body / resize window — highlight and callout follow; click ≡ during a click step then pick another tutorial within ~0.6 s — only one panel.

### #453 Conventions cleanup — 3d0b261 (#444/#453 item 5), b5e1b4f (items 3, 4, 6), 78f9a00 (item 2)
- **Decision (3d0b261):** #453 item 5 says App.init()'s console.log follows config.js's #177 policy (start-up milestones stay on console.*), contradicting #444 item 5. Restored console.log (undoes that part of 7e3b176). Whether CLAUDE.md takes #177's rule or milestones move behind a logger: **Stan's choice**. CLAUDE.md not edited (its toast row already lists 'info').
- Item 3: CSP comment now says the meta tag is the CSP for both platforms (tauri csp null).
- Item 4: lib.rs `.run(...).unwrap_or_else(|e| cannot_start(..., command_line))`. cargo fmt + clippy + Rust tests pass (just check). **Test:** desktop app still starts and quits normally.
- Item 6: #new-session-acquisition + Imaging Projects tutorial selector. **ui-tutorials not run**; definitions test (selectors exist in source) passes.
- Item 2: _scrollModalToTop + MODAL_SCROLL_TOP_DELAY_MS 150; PROGRAMS_TAB_SWITCH_DELAY_MS 100; SEQ_PLAN_COLLAPSE_DELAY_MS 10. Named only — didn't swap the waits for rAF/view-loaded (conservative). Resize/Viewfinder/highlight/restore delays were already constants.
- **Not done:** item 1 (118 inline styles across templates) — large markup sweep across every view that needs the app/ui-tutorials to check layout; left for a session with Stan. target-filter's typeof ImagingLogView guard left (not listed).

### #406 Sequence Planner timeline ignores Night — 2f21588
- 12 --seqplan-* variables (block odd/even, autofocus, transit, altitude line/outline, altitude/horizon violation fill/line, label band, label) in all five themes; non-Night themes carry the old literals exactly. Read once per render() into SeqPlanTimeline.colors. No colour literals left in seqplan-timeline.js.
- **Night palette is my choice, Stan should check it in the app:** blocks #441111/#661a1a, autofocus #dd6644 (Night's warning colour), transit #ff6666, altitude line #cc5555, violations dim reds told apart by hatching.
- Guide sequence-planner.md: one sentence that Night draws them in reds. "two shades of blue" kept (default theme).

### #418 Night: To Do chart, status badges, age warnings — af7da5c
- New vars in all five themes: --todo-bar (var(--primary-color) outside Night), --todo-bar-pinned, --todo-chart-text, --todo-chart-label-band, --on-error-color, --status-planning/-acquiring/-acquisition-complete/-processing/-completed, --age-notice/-warning/-critical. Non-Night values = old literals; tints via color-mix (same as rgba alpha).
- **Night palette my choice, check in the app:** bars #661a1a (darker than primary, so the #cc5555 text on them reads), pinned #883322, badges/ages dim reds.
- **Not done / judgement:** kept the 📌 emoji on the chart (it stays colourful in Night) — a drawn pin would break tests/ui/checks.mjs's #325 check, which I can't run (no Playwright). Light's rise/set times left as they were (not checked in a browser). 04d's reminder already uses --warning-color, so --age-* not shared with it. --on-error-color added here; #411 can reuse it for .btn-danger/toasts.
- ui-checks not run.

### #411 Night lets white through (items 2-4) — 7b3280f
- Tooltip: style in base.css #global-tooltip with --tooltip-bg/-text/-border (non-Night = old #1a1a1a/#fff/#444); visibility via `hidden` instead of style.display; only left/top inline.
- Toast base `color: white` removed; success/error toasts and .btn-danger use --on-success-color/--on-error-color (white; Night black). Night --on-primary-color #ffffff → #000000.
- .btn-sm.btn-danger → var(--error-color)/var(--error-hover), as the issue says. **Visible change outside Night:** Dark's small Delete buttons go from #dc3545 to Dark's #ef5350 (Light unchanged, its error colour is #dc3545); Matrix/Flat take theirs.
- Heatmap --activity-* moved from base.css into all five themes (others identical); Night ramp #3a1408→#cc4a1e, ring #994444. **Check in the app.**
- .location-btn.delete and the init-error Clear Data button no longer exist.
- **Not done: item 1** (theme/font applied before first paint via a head script + localStorage copy). Touches start-up on both platforms and can only be checked in the app — left for a session with Stan.

### #404 Daily Visibility + Yearly ignore Night — ab0ab5a (Yearly), 7aa8aaf (Daily)
- New `ColorUtils` (src/js/utils-color.js, loaded after utils-html.js): themeColor(name), parse(hex/rgb/rgba), mix(a, b, t) with rounded channels. Tests: tests/theme-colors.test.js (parse, black→white mix == old grey formula for 101 scores, and **every theme file defines the same variables** — a guard for the CLAUDE.md rule).
- Yearly: --yo-night-best/-worst (below-minimum nights = worst), --yo-full-moon, --yo-today, plus shared --dv-altitude-line, --dv-line-outline, --dv-min-alt-line; legend CSS too. Legend observability box now 2 stops (old #000/#888/#fff, mid now #808080) and legend min-alt dash uses the line's 0.5 alpha (was 0.8): tiny visible change.
- Daily: --dv-sky-dark/-bright (Dim = APP_CONFIG.DV_SKY_DIM_FRACTION 0.4 = old #666, CSS uses color-mix 40%), timeline border, marker, marker icon text, label band, strip bg/gap/label/muted, cloud max, dew max, wind/-line/-text, moon dial dark/lit (the "moon keeps its own colors" comment changed: Night dims it). Legend SVG lines in index.html now classes (dv-legend-outline/-altitude/-min-alt). Two black rgba backings left in daily-visibility.css (::after 0.9, cloud-unavailable 0.6) — neutral shadows, no light.
- Daily Visibility now listens for appearance-changed (redraws generateGradientTimeline from currentData; removed in destroy). Test in appearance.test.js fails on old code.
- **Night palette my choice — check both views in all five themes**, including the weather strips and moon dial; the Guide's daily-visibility-overview shot unaffected (default theme).
- Guide: a sentence each in daily-visibility.md and yearly-observability.md.

### #447 Tutorial progress by step id — 868a30a
- TutorialManager.saveProgress adds `stepId` (looked up in TUTORIAL_REGISTRY; JSON blob, no schema change). New `TutorialManager.savedStepIndex(tutorial, progress)`: by stepId (gone → 0); old records without stepId keep currentStep if an integer within steps, else 0; completed/none → 0. Used by TutorialEngine.start and findInProgressTutorial (a stale past-end record is no longer offered for Resume).
- Removed `version` from all 17 tutorials, validate's required fields and tutorial-definitions.test.js; **also removed the unused `TUTORIAL_REGISTRY.version: '1.0'`** (no reader; same rule).
- Tests in tutorial-resume.test.js (now loads tutorial-manager.js): moved step, removed step, completed/null, old record in range, old record past end → start() shows step 0 with no throw, not offered for Resume.
- Guide introduction.md: one sentence (a removed step restarts the tutorial).
- Not run: Playwright #327 checks (they save via _saveProgress(id, index) → still valid).
- To test in the app: leave a tutorial midway, Resume still works; old saved progress (pre-update) still resumes.
- Unblocks the #450-era note about 16b cases (moved/gone stepId, index past end).

### #421 Moon series missing terms — 20cf333
- astro-moon.js: +0.214 sin 2M', -0.114 sin 2F; latitude 0.033 sin(M1+2D+F) → sin(2D+F). Measured: max 0.341° → 0.060°, mean 0.183° → 0.024° (matches the issue).
- usno-moon.test.js tolerance 0.5° → 0.1°. Header now "15 longitude + 8 latitude, ~0.1° worst".
- Snapshots reviewed: reference-cases moon RA 11.26716 → 11.26830 h (0.017°), Dec 3.1520 → 3.0994 (0.053°), illumination 40.458 → 40.489%; planners.json: 10 moonSeparation (max 0.19°), weekly values (max 0.0028). No moon rise/set case moved beyond its tolerance. No non-numeric change.
- **Judgement call:** I didn't check moonrise/set against an external source (no web fetch for that), so rise/set reference cases stay snapshot-only. The header and reference-cases now both say the 2-5 min residual predates #421 and hasn't been re-checked (they used to disagree). Guide appendix-accuracy: 0.3° → 0.1°; its "within a minute or two" rise/set claim is unchanged.
- No stored values to recalculate (Best Months don't use the Moon; Imaging Log moon data keeps its stored values).

### #410 item 1 Combined Report wording — dfb6e7f
- Wording only (the issue's "mechanical, do first"): every user-facing "Corpus baseline/median/distribution/range/reference", "unusual for this rig", "Rare in this corpus (… 2026-05-11)", "above the corpus baseline", D15 note's "corpus's typical range" → "Reference …" / "the reference rig" / "the reference logs"; dates dropped (D10 2026-05-11, D13 2026-07-23, invariant impact "2026-06-05 class").
- Stated Limits (view + PDF): "calibrated against one reference rig (AM5 / AT115EDT / ASI120MM Mini) over its logs … Figures a finding calls \"reference\" come from it." Guide appendix-combined-report.md: one sentence, so the acceptance's "unless the Guide explains it" holds.
- D7 text "59/33 on known-bad sessions" became "33-59 on known-bad ones" — **my reading of 59/33 as two sessions' counts; check**.
- session-recommendations' "for this rig" left: it means the user's rig.
- **Left open (needs your decision):** item 2 (Option A scale vs B label) and the slow-AF threshold (1.5 × 109 = 163.5 s vs the calibration doc's 150 s; changing it alters regression findings, which I can't run here: no mini-racer venv).
- Regression runner compares no detail text, so its results are unaffected (not run).

### #412 items 1 + 3 Dropdowns close together; sidebar placeholder — 0b9f0c8
- DropdownPosition.init's capture listener now calls closeOpenMenus(e.target) (closes every .astryx-dropdown.open not containing the click), plus a keydown Escape closer. App.js's bubble-phase closer removed (the capture one covers it; in-menu clicks were already stopPropagation'd, so in-dropdown behaviour is unchanged). Pair closers removed: ui-manager font→theme, fov-controller ×2, optimizer-view ×2, target-filter ×3.
- Behaviour change to check: a click on any control that stops propagation (e.g. a button) now also closes an open dropdown, which it didn't before.
- Sidebar location menu: placeholder item removed; the menu handler always sets the location. Label still "Select a location..." when nothing is saved.
- Test: tests/dropdown-close.test.js (4 tests; all fail on the old code).
- **Left open:** item 2 (a Dropdown.wire helper, moved one view per step for you to check), so "No view toggles open by hand" isn't met yet.
- Not run: just ui-checks / ui-tutorials (no Playwright). **To test:** Settings DST Mode then Minimum Altitude, Escape, Target Filter's three, Viewfinder, Optimizer, the tutorials that click dropdowns (Getting Started's location step).

### #451 step 1 Your First Night, warmer voice (trial) — b979c74
- Only first-night.md, as the issue's Order says. "At a glance" note box replaced by the issue's own sample scene; one framing sentence at the top of each of the 7 sections (none inside numbered steps), e.g. "It's better to find out now that the galaxy sits in a corner of the frame than at midnight", "The next morning, with coffee, learn from the night". No headings, links, shots or facts changed; no puns or exclamation marks.
- **Not built:** pandoc isn't installed, so I couldn't read the PDF as the issue asks. Read it in the built PDF and say whether the voice is right; easy to revert (one file, one commit).
- No tutorial welcome step repeats the old opening.
- Steps 2+ (Introduction, Recipes, chapter openings) wait on your verdict.

### #451 step 2 Guide warmer voice — dd02fb1 (Introduction), b2b6a5a (13 view chapter openings), 531e3ab (Recipes)
- Stan approved the voice after step 1. Openings and framing only; numbered procedures plain (Stan's choice). Troubleshooting, restore/data-loss sections, appendices, tables untouched.
- Not done: Tip/Why boxes left as they are; tutorials' welcome steps not reworded to match. PDF not built (no pandoc here).
- Found: Stated Limits sentence (#410) ends with a user-visible "(Issue #410)" in session-report-view.js:1447 and session-report-pdf.js:573 — awaiting go-ahead to remove.

## Skipped / blocked
- #397 (Log Analysis DST): issue says "Discuss with Stan" (Option A location-based vs B detect in log; touches #303).
  Deferred to the end of the queue; will only attempt if everything else is done, and then as Option B-free A only if clear.
- #370 (Best Month vs solar midnight): issue says it needs your confirmation of intent, and it moves 33–62% of Best
  Months. Deferred to the end with #397.
- #376 (Daily Visibility nights without darkness): "Needs Stan's decision"; the recommended Option A is large (new
  astro-sun window, cards, dial, Seq Planner/To-Do agreement) and app-test heavy. Deferred to the end with #397/#370.
- #386 (Sequence Planner overheads outside the turn): issue says discuss with Stan before changing what #305 settled
  (rule 2), and rule 5 reworks counting; M-size, snapshot-moving. Deferred to the end with #397/#370/#376.
- #374 (minor planets at 0h/0°): needs your decision, and the recommended Option A is in astryx-data (no hand-editing
  the database here). Not started.
- #368 (DST Mode) and #366 (stale standard offset): both need your decision (remove DST Mode vs keep + warn;
  #366 says discuss first and decide #368 first). Not started.
- #381 (Moon score formula, A dial model vs B linear), #383 (Best Combinations model, A words vs B slice allocation),
  #384 (no astronomical night: A fallback window vs B message, with 06a): all needs-decision. Their 'either way' parts
  (Moon-up horizon test, sum not divided, Guide sentence) move the same snapshots/text the decision will, so left whole.
- #365 (Settings groups + backup pruning): issue says discuss before coding (groups, auto-backup name marker),
  and pruning deletes user files. Deferred.
- #429 (Optimizer tests): nothing to add now. Items 1/4/5 already tested by #380 (planners), #427 and #382
  (view-state), incl. the second part under an hour, the hidden-behind-trees window, a horizon edit under the same
  name and a To Do change. Items 2/3/6/7/8 each land with their fix: #381 (decision), #428 (07h, queued), #383
  (decision), #384 (decision), #405.
- #438 (D15 binned frame): labelled needs-confirmation, step 1 is confirming on a Bin2 night; no PHD2 logs on this machine (~/Documents/TestLogs absent, none under ~). Not started.
- #432 (Viewfinder slow connection): step 1 is reproducing with DevTools throttling in a browser, not possible here; fix shape depends on it. Not started.
- #449 (src/help): mechanical only once you choose A (delete) or B (move to docs/); both remove or move 4 MB of repo files, and A wants a check of astryx.tools for links. Not started.

## End of run (2026-11-27)
- To Do and Holding are exhausted apart from the items above, which all wait on a decision of yours, a corpus or browser check, or file deletion. I didn't attempt the four I'd deferred to the end (#397, #370, #376, #386): each is marked needs-decision or discuss-first, so taking the conservative option meant leaving them.
- #104–#296 are in Deferred on the board, outside the To Do and Holding columns you gave me. Not touched.
- Final commits this stretch: #404 Daily (7aa8aaf), #447, #421, #410 item 1, #412 items 1+3, #451 step 1. All pass just test-js and just check. Nothing is pushed.

## Tested by Stan (2026-11-27)
- Pass: #407, #433 (items 1-3, 6-10), #390, #391, #392, #393, #371, #372 (latitude field won't take a colon, so the error path can't be reached by typing), #378, #379, #375, #377, #380, #382, #427, #369 (via console; the menu item is disabled since #75), #388, #430, #387, #389 (last target's final sub may run past End, as designed), #385, #367 (all six views, plus the Optimizer date follow-up 3cab5e2), #412 items 1+3, #404, #406, #418, #411, #447, #421, #410 item 1 (wording; "(Issue #410)" since removed from Stated Limits), #451 voice approved, #400, #396 (date only; no matching session), #398 (13 Oct night), #399 (15 Sep night), #408 (untimed sub 5; I4/I1 side effect, see #460), #413, #395, #394, #401 items 1–5, #365, #373, #403 (Viewfinder; Object Detail is precessed, so covered by unit tests), #409 (speed only; results covered by tests), #402 (+ hold repeat 333 → 100 ms at Stan's request; Enter key-repeat lag accepted), #452, #443, #419, marked.min.js removal, #422, radio buttons drawn like checkboxes + text-secondary outline (Flat round), #424 (+ To Do search matches any listed name; catalogue search left as is; Import Target Database deleted), #425, #428, #441, #444, #448 (+ Tutorials menu numbered, 300 px cap removed), #453 (+ CLAUDE.md: start-up milestones stay on console, #177), test-only #420, #423, #426, #431, #434, #435, #437, #440, #442, #445, #446, #450, #454 (just test-js + just check green), #436, #439 items 1-3, 7 (regression run: #436 no change, ms subs only in flats, no flip 2#; #439 only D10 spread on 15 even-calibration nights), #414 (checked against the repo files by Claude at Stan's request; + version check line from #446), #417 (all 66 guide-stats figures match the appendix; deploy.sh reminder in astryx-data 8a2f6f0; PDF not built here) (2026-12-03).
- Not yet tested: everything else in this file's done list.
- Where we stopped (2026-11-28): Sequence Planner, Optimizer, Daily Visibility, To Do, Yearly, Best Months,
  Viewfinder and Admin import are done. Next was Log Analysis: #400 (Per-Sub CSV, web + desktop), #396 (Autorun
  starting after midnight → evening date + that evening's Imaging Log session), #398 (D3 title "N of M dithers"),
  #399 (night guided at 1 s → no I6/mismatch), #408 (I make a copy of a Session Log with one sub's time removed;
  Stan to give a log path). After that: #413 toast stack, #394/#395 imaging programs, #401 Combined Report,
  #415/#416 tutorials, #373 desktop target version, and the cleanup issues' "Stan should check" lists.
- Commits since testing began: 4b52854 (Reset & Optimize inline style → seq-plan.css), not yet in the list above.
- Test locations `Test 388` / `Test 371` and ~/Downloads/astryx-issues/test-369.csv can be deleted.
- Close on GitHub only after autorun is merged to main. #410 and #412 stay open for their remaining items.

## Run 2 (decisions 2026-12-03)

Every open decision was taken on 2026-12-03 and is recorded as a comment on its issue; read the
issue's last comments before starting it.

Rules (changed from run 1):
- Commit **and push to `autorun`** after each issue (never main). No version bumps, no issues closed,
  board untouched: each issue stays in To Do until Stan passes it in the app.
- Snapshots that move from a decided change: re-record, review the diff, and list what moved and why
  here. Never to make an unexplained failure go away.
- Playwright is installed (`~/.local/share/astryx-playwright`, headless Chromium). Run `just ui-checks`
  and `just ui-tutorials` after UI or tutorial changes. Baseline 2026-12-03 (2cf2b69): ui-checks 37
  passed, 4 failed (#329's three Settings checks look for `#filter-min-size` in the old one-page
  Settings; #343 expects rotation 0-359, which #433 changed to (-180, 180]); ui-tutorials stops with a
  TimeoutError in getting-started after step 22. Fix those checks first.
  Changed 2026-12-03 (Stan): no `just ui-tutorials` per issue; one run, by hand, once every issue
  is done. `just ui-checks` still after UI changes.
- Regression corpus: `regression-tests/.venv` + `~/Active/Releases/logs` (scratch dump script compares
  finding text). Run it before and after any session-analysis change (#397, #410, #438, #439, #441 item 5,
  #459, #460, #461) and log the differences.
- An issue that needs a decision from Stan: stop work on it, list the question under "Waiting for Stan"
  below, and move to the next (Stan, 2026-12-03).
- Never: touch main, delete outside the repo/scratchpad, change Cloudflare or GitHub settings,
  force/rewrite git ops. If an issue needs one, skip it and log why.

In scope (To Do + Holding): #366 #368 #370 #374 #376 #380 #381 #383 #384 #386 #397 #405 #410 #422
#426 #429 #431 #433 #437 #438 #439 #440 #441 (items 5, 9) #445 #448 (items 2, 5, 8) #449 #450 #451
(draft the tutorials' welcome steps for Stan's review) #454 #456 #458 #459 #460 #461, and #360's
workflow part (the Cloudflare build command stays with Stan: write it up here).
- #432 and #458 can't be reproduced here: fix from the code and say what Stan should check.
- #434's slow-tiles test lands with #432.

Out of scope: #411 item 1, #412 item 2, #453 item 1, #444 item 8 (kept for a session with Stan);
#462 and #455 (design first); #415 #416 (Stan's tutorial tests); #447 (In Progress).

Suggested order: small bugs (#459 #461 #460 #458), then #368 #366, #449, the browser-check fixes, #397
(+ #437 item 3, #440 item 1), #438 (+ #440 item 4), #439, #410, #441, #370, #376/#384 (+ #426 item 2),
#386 (+ #431), #381, #383 (+ #429), #380, #405, #374, #422, #433, #432 (+ #434), #448 (+ #450), #454,
#445, #456, #360, #451 last.

Testing and models from #374 on (Stan, 2026-12-03):
- Each issue goes to a subagent on the model tagged below; the main session keeps the queue, the
  background tests and the pushes.
- While working: the issue's own tests (every test file that loads a source file it changed), waited for.
- Done: commit locally, then `just test-js` in the background on a scratchpad worktree of that commit,
  and start the next issue. Green: push. Red: stop and fix it in a new commit (naming the issue) before
  going further. #451 and #360 change no JS and skip test-js (#360: check the YAML parses).
- At the end of the run: `just ui-checks`, `just ui-tutorials`, and one more full `just test-js`.

Remaining queue, with models:
| Issue | Model |
|---|---|
| #374 minor planets at RA 0h, Dec 0° | Opus |
| #422 astronomy and Best Months cleanup | Opus |
| #433 Viewfinder cleanup | Sonnet |
| #432 (+ #434 slow-tiles test) slow sky image | Opus |
| #448 items 2, 5, 8 (+ #450) tutorial engine/menu cleanup and tests | Sonnet |
| #454 conventions as tests | Sonnet |
| #445 app shell tests | Sonnet |
| #456 Optimizer cards show Imaging Log projects | Opus |
| #360 workflow part | Sonnet |
| #451 draft only | Sonnet |

### Waiting for Stan
- **#440 item 6, a uniformly bad night.** Decided (Stan, 2026-12-03): option A, sub tiers stay relative to the night; D8 is the warning. No change.
- **#441 `pixelScale || 1`:** decided and done in Run 3.
- **#360 Cloudflare test command.** `serve@14` decided and done (bc87fd6). Still Stan's: the Cloudflare build command (settings, not touched), e.g. `for tz in America/New_York UTC Australia/Sydney Asia/Kolkata; do TZ=$tz node --test --test-reporter=dot tests/*.test.js || exit 1; done`.
- **#451 Tip/Why boxes.** Decided (Stan, 2026-12-03) and done in Run 3: draft voice applied to every chapter's boxes and the tutorials' welcome steps; the horizon Tip's text order fixed.
- **#444 item 8, what keyboard access leaves out.** Decided (Stan, 2026-12-03): do (a) focus trap and (d) aria-expanded; not (b) or (c). Done in #444 follow-up 1. Done: sidebar views, dropdowns, the system menu (≡), the dialog's focus. Not done, say if wanted: (a) Tab is not kept inside an open dialog (it can move on to the page behind; a focus trap is a few lines in `openModal`); (b) the sidebar's pinned-target chips and the views' own controls built from `<div>`s (e.g. To Do rows, Imaging Log cards, Optimizer cards) are still mouse-only; (c) no arrow keys between sidebar views (Tab moves between them); (d) dropdown triggers don't report open/closed (`aria-expanded`) to screen readers.
- **#466 Reset All scope.** Decided (Stan, 2026-12-03): option C, Sub Gap and Dither Duration shown as rows with their own Reset; Reset All clears all four. Done in #466 follow-up 1. "Reset All" in Learned from your nights forgets the guiding and AF medians and keeps the learned Sub Gap and Dither Duration; `astryx reset-learned` still clears all four. Keep that split, or have Reset All clear all four too?
- **#465 Annotate's names.** Changed after Stan's first look (M 31 in Wider: 16 circles, no names): the size/brightness cut-off now only orders the names, it no longer withholds them. Every object in the view is circled (no cap) and the current target and the next 50 (`FOV_ANNOTATION_MAX_LABELS`, Stan 2026-12-03) are named wherever a name fits; other knobs in `APP_CONFIG` (`FOV_ANNOTATION_*`). Decided (Stan, 2026-12-03): the current target keeps both the Target size ellipse and its Annotate circle, Decided (Stan, 2026-12-03): names keep every merged designation, on the image and in the copy.
- **#462 the web app can't fetch MPC orbits.** Decided (Stan, 2026-12-03): option C, desktop-only; no proxy. Was: `get-orb` answers only a GET with a JSON body (POST → 405, a query string → 400 "Failed to decode JSON object"; checked with curl 2026-12-03). Browsers' `fetch`/XHR never send a body with GET, so CORS isn't the obstacle. Step 1 fetches through a desktop Rust command (`fetch_mpc_orbit`, new `ureq` 2 dependency); the web app says "the web app can't ask it for orbits yet; the desktop app can". Options: (a) a same-origin proxy, e.g. a small Worker in `wrangler.jsonc` forwarding `/api/mpc-orbit?desig=` as GET-with-body (changes the web deployment: yours to decide); (b) ask the MPC to accept POST or `?desig=`; (c) JPL SBDB (`ssd-api.jpl.nasa.gov/sbdb.api`, sends no CORS header: also needs a proxy). The CSP was not given the MPC host, since the browser can't use it; add it with (b).
- **#464 Jupiter and Saturn are off by 2′ and 5′.** Decided (Stan, 2026-12-03): add the perturbation terms. Done in #464 follow-up 1, with a shortened VSOP87 instead (Schlyter's terms made Saturn worse). The issue expected "about an arcminute" from JPL's approximate elements (Table 1, 1800-2050); against Horizons (3 dates, 2026-2027) Mercury, Venus, Uranus are within 12", Mars and Neptune within 33", but Jupiter 2′ and Saturn 5′ (JPL's own nominal heliocentric errors are 400" and 600": the table leaves out their mutual perturbations). Object Detail says so per planet (`PLANET_ERROR_ARCMIN` in astro-planet.js). Fine for framing with most cameras; for a long-focal-length planetary setup, adding the dozen largest Jupiter-Saturn perturbation terms (e.g. Meeus/Schlyter's, ~1′) or a truncated VSOP87 would fix it. Keep as is, or add the terms?
- **#464 older apps and the new database.** Decided (Stan, 2026-12-03): accept it, no FORMAT raise (no external users yet). An app without this commit treats `PLNET` rows as fixed at RA 0h, Dec 0° (Optimizer, Best Months, planners would use them there). The web app updates with the push, but a desktop app older than this commit that picks up the new database on start would show that. Raising `FORMAT` in astryx-data `bin/sources.py` (targets-meta `format` 2) would make older apps ignore the new database; with `APP_CONFIG.TARGET_DATA_FORMAT` raised to 2 in the same app commit. Not done: raise it, or accept the glitch for desktop users who don't update?
- **#462 step 2 Viewfinder time and Best Months for moving targets.** Decided (Stan, 2026-12-03): no Viewfinder time control; Best Months keeps moving targets out, as now. The Viewfinder has no time control, so a planet or minor planet is placed at the time now during tonight's darkness, else at the middle of the coming night (hourly track dusk→dawn). Want a time control (e.g. a slider over the night) instead? And Best Months is calendar-year and cached per location: for planets (and minor planets with a saved orbit) it could score them like other targets, but the cached value then goes stale as orbits are refetched, and the web app has no minor-planet orbits. Score them, or keep them out (as now)?

### Run 2 log
- **#459** done. Runs print from 1 everywhere (`AsiairLogParser.fmtRun`/`runNumber`: D5, D15 recovery cycles, I10/I11/I12 invariant text). D9 skips a Dec>RA ratio whose shown numbers would read equal. Corpus: only run numbers moved (+1, 22 findings over 15 nights); no D9 change (the 2026-09-15 night isn't in the corpus). Stan: open 2026-09-15 Combined Report — no D9 finding, "run 1 (Sh2-115)".
- **#461** done. An imaging block ends no later than the line that closed it (AF, flip, Autorun End) or the log's last time, so a stopped sub no longer runs its full exposure. Summary note (screen + PDF, shared `_wallClockNote`): "fully accounted for" only within `TRACKED_WALL_CLOCK_TOLERANCE_S` (30 s) either way; over the wall clock reads "X more than the wall clock (counted twice)". Corpus: 5 nights were tracked over the wall clock (2026-02-06, 03-09, 04-17, 06-15, 08-23); now none; 12 manual-stop nights' imaging shrinks by 0.1–10 min; no finding changed. No other overlap found pushing Tracked over. Stan: 2026-09-15 timeline should read 22:55–23:01, Tracked ≤ 120.3m.
- **#460** done. A block keeps its untimed sub lines (`untimedSubs`, image number, exposure, position); I4 counts a gap as explained when untimed subs fill it; I1 adds the exposure of untimed subs between two timed ones. Impact texts of all 10 invariants no longer quote issue numbers or internal names. Stan's damaged log (`untimed-sub5`): I1 and I4 failed before, now all invariants pass (checked with the regression context). Corpus: only the I3 impact wording changed (6 nights). (Commits for #461 and #460 were tested together with `just test-js`.)
- **#458** fixed from the code (not reproducible here, no GUI run). New `src-tauri/src/window_size.rs`: after the window-state plugin restores the main window, the first size it reports at or up to 200 px above the saved inner size settles it; if above, the difference (the frame) is taken off once with `set_size`. Equal sizes (Windows/macOS, or no frame error) change nothing; maximized saves are skipped. 3 Rust tests on the arithmetic. Stan: in a desktop build, resize, close and restart 3–4 times; the Window Size label should read the same each time. If it still grows, note by how much per restart.
- **#368** done. DST Mode removed: Settings dropdown, `getDSTConfig`/`updateDSTConfig`, the `dstConfig` default, `isDSTActive`'s modes (always the location's zone), tutorial step, tooltip, Guide row. `init()` deletes a stored `dstConfig` (also after a restore). Tests: planners' sites now drop `timeZone` to keep standard time (what "Never" did), so no snapshot moved; the #329 browser checks use Date Format in place of DST Mode, open the Targets group (Settings shows one group at a time since #365) and match the current "must be a number between" text: 3/3 pass. Settings tutorial: 13 of 15 steps ok; steps 12–13 (backup-keep-last/-months) point at desktop-only fields hidden on the web, which predates this; check them in the Settings tutorial test.
- **#366** done (Option A, as decided). `TimeUtils.standardOffsetHours(zone, at = now)` takes the smaller of the offsets now and half a year on (`APP_CONFIG.HALF_YEAR_MS`), not 1 Jan / 1 Jul. `DataManager.loadLocations()` works each zoned location's standard offset out again and saves it when it moved, so times and the Manage Locations "(UTC+x)" use the current one; this also runs after a restore. Tests: Almaty +6 → +5 (2024-03-01), and a stored `timezone: 6` Almaty location loads as +5 and is the only one re-saved. Morocco's Ramadan hour stays unhandled. Best Months aren't recalculated for a moved offset: they sample dusk to dawn per night, and an hour's shift in where the night search starts doesn't change a month. To check: nothing visible unless a location is in a zone that changed; Manage Locations offsets should read as before for US/European sites.
- **#449** done (Option A). `src/help/` (old MkDocs help, 4.0 MB) deleted; CLAUDE.md now says Help opens the Guide PDF. The `justfile` comment was already gone. No links to `/help/` in astryx-home, astryx-data or the app, so no `_redirects` line. To check: Help still opens the PDF; after the next deploy `app.astryx.tools/help/` no longer serves the old pages; the next installer is about 4 MB smaller.
- **Browser-check fixes** done (test code only). #343's caption check expects −30° (one range, (−180°, 180°], since #433). ui-tutorials: each tutorial now runs to its last step, not a fixed count (backup-restore's restore reloads and resumes at step 15, so the old count stopped one short and the next tutorial timed out: the "after step 22" stall); the log-analysis tutorial's test logs come from `regression-tests/TestLogs` if present, else `ASTRYX_LOGS` or `~/Active/Releases/logs`; a step whose target is `.desktop-only` is reported "desktop only, centered on the web" (Settings steps 12–13), not as a problem. Now: ui-checks 41/41, ui-tutorials all 16 tutorials, 0 step problems, 0 page errors.
- **#397** done, with #437 item 3 and #440 item 1 (as decided: the location first, else detect; without a location only a fall-back; a Data Quality note; times shown as the log's own). `AsiairLogParser.parse(text, location)` puts a night that crosses a clock change onto the evening's clock before parsing: with a location, from its zone (a repeated hour resolved by order, since log times only go forward); without one, a step back of over a minute and at most an hour (`LOG_CLOCK_CHANGE_TOLERANCE_S`, 60 s) is a fall-back; a step forward is left alone (can't be told from an hour's pause). `LogAnalysisManager.parseLog` is now async and re-parses with the night's Imaging Session location when its zone changes offset during the night. Display (`fmtTime`, `_formatNight`, Per-Sub CSV, CLI) maps back to the log's own text (`logClock`); the meridian-flip check converts through `toInstant`; PHD2 session starts after the change go onto the evening's clock (`toEveningClock`), so guiding joins the subs it ran under. Data Quality (screen + PDF): "The clock went back/forward an hour at HH:MM (…). Durations across it are counted in real time; the times shown are the log's own." New `tests/clock-change.test.js` (7 tests): US and EU fall-back and spring-forward give a normal night's wall clock, imaging and sub gaps; detection without a location; report times; real instants; bad guiding under subs 12–14 on a fall-back night rejects only those. Corpus: no night crosses a change; nothing moved (the 6 I3 wording diffs are #460's). Stan: if you have a log from 2025-11-02 or 2026-03-08/29, open it in Log Analysis and check the Data Quality line and Tracked time.
- **#438** not a bug, confirmed on the corpus; with #440 item 4. PHD2 writes a binned session's Camera line binned too ("full size = 640 x 480" at Bin2), and its lock positions are in binned pixels: 79 Bin2 sessions lock no further out than 591, 426; 683 Bin1 sessions within 1280 × 960. So D15 already measures each session against its own frame, and the calibration distribution isn't mixed. No code change beyond a comment in D15. New test: through `Phd2LogParser`, Bin2 locks 20 px from the right and 15 px from the bottom are flagged, a centered one isn't, Bin1 flags as before. Dividing by `binning` would fail it. Suggest closing #438 as not a bug.
- **#439** items 4–6 done (1–3 and 7 passed earlier), as decided 2026-12-03. Item 4: D5's Log disabled/enabled gaps, D10's calibration rate spread and D13's "too few AF runs" are no longer findings; `SessionDetectors.dataQualityNotes(context)` writes them as Data Quality sentences (screen and PDF, one paragraph each, through `SessionReportView._dataQualityNotes`, which replaces `_settleScanFailureText`). Log gaps still show on the timeline. Item 5: D11 gives a failure rate only from `AF_FAILURE_RATE_MIN_RUNS` (5) runs; below that, failures are an info finding "1 of 3 autofocus runs failed" (`D11_AF_FAILURES`). Item 6: no change: since #409 `measureSubGap` is binary search per sub, so `_subGapRec`'s second pass costs what the first does; its clean-tier filter changes which pairs and which median count, so reusing the parse's result would need the pairs kept. Tests: D11 below/at 5 runs; a night with a log gap, 4 calibrations and no AF gives none of the three findings and the three notes. Corpus: 32 "Log gap" D5 findings (17 nights), 20 D10 spread and 4 D13 too-few findings left the findings list; nothing else moved; no night had a D11 rate from under 5 runs (the two rate warnings are from 11 and 14). ui-checks 41/41 (one run had #342's tile count at 21 for 20, passed on rerun: flaky, see #432/#434); ui-tutorials 0 problems. Stan: open a night with a Log disabled gap (e.g. 2026-06-05): the findings list no longer has "Log gap", Data Quality says "The log was disabled …".
- **#410** item 2 done (e36d4aa) (Option A, as decided 2026-12-03), with the slow-AF record and the D7 wording. `Phd2LogParser.rmsBands(imagingScale, learnedMedianPx, nights)` gives the night's elevated/high/critical bands: the fixed ones (1.30/2.0/4.0") times the imaging pixel scale over the reference rig's 0.96"/px (`GUIDE_RMS_REFERENCE_PIXEL_SCALE`); once 5 nights on known rigs are learned (`GUIDE_RMS_LEARNED_MIN_NIGHTS`), times the user's median settled RMS in imaging pixels (newest 20, this night left out) over the reference 1.12" (`GUIDE_RMS_REFERENCE_MEDIAN`); without a matched Imaging Log rig, the fixed bands. `LogAnalysisManager.analyze` works the scale out (`FOVCalculations.plateScale`, moved from the report view's `_plateScale`) and uses the bands for the PHD2 anomalies, the headline RMS's critical-session exclusion (overall recomputed), fusion's pooled RMS, D8, D9 and the pier-side note. Learning is a deliberate call after analyze, like the sub gap (`LogAnalysisManager.learnGuideRms`, from the view and the CLI): `settings.learnedGuideRms` `{start, rmsPx}`, a night loaded again replaces its figure; `astryx reset-learned` clears it. D8's detail says which basis the bands came from. Slow AF stays 1.5 × median; threshold-calibration.md §5 now records why (163 s, between p90 113 s and max 225 s), but see Waiting for Stan: the median is the fixed 109 s, not each rig's, and §1 describes the scaling. D7: the calibration doc confirms 59 and 33 are two sessions' counts (2026-07-23 sessions 11 and 12), so it now reads "33 and 59 on the two known-bad ones". Tests: bands fixed/0.96/1.92; 1.0/1.5/2.5/5.0 reference-px of error give normal/elevated/high/critical at 3.84, 0.96 and 0.48"/px (unscaled, the widefield's ordinary night read high and the long rig's bad night normal); analyze with a 1.55"/px rig, learning, 4 vs 5 learned nights, own night excluded, no rig → fixed, reset. Corpus (no rig known): no band or severity moved; only D8's detail wording (3 nights) and D7's (3 nights). Stan: open a night whose Imaging Log session has a telescope and sensor: D8 (if any) should say "scaled to this rig's X"/px"; after 5 such nights it names your median.
- **#441** items 5 (first half) and 9 done (the rest passed earlier). Item 5: the Summary's Meridian Flip — Waiting / Meridian Flip rows read the parser's `summary.pauseTotalS` / `flipTotalS` instead of summing the run events in the view; on all 29 corpus nights the two splits are identical to the second (checked before the change), and the PDF reads the same rows (`_timeAccountingRows`). Item 9 (decided yes): `astryx analyze-logs SESSION_LOG [PHD2_LOG]`. clap's second LOG is optional (`Option<String>`), `cli_read_file` accepts only the named paths still; a guide log alone is refused ("guide.txt is a PHD2 Guide Log; give the night's Session Log too"); without a guide log the report says "No PHD2 guide log for this night" and the night is learned, as in the view. Guide appendix updated (one-log example, the new refusal). Tests: Rust parse of one and two logs and the path check (cargo 109 pass); JS: Session Log alone → PDF, learned; guide log alone → exit 1. Corpus: nothing moved. ui-checks 41/41 (one rerun for #342's flaky tile check). `pixelScale || 1`: see Waiting for Stan. Stan: in a desktop build, `astryx analyze-logs Autorun_Log_….txt > x.pdf` with no guide log.
- **#370** done (decided: solar midnight). Best Months' and Yearly's caches set `midnightJD` to the night's solar midnight, from a new `findNightSolarMidnight(date, longitude)` in `astro-sun.js` (local mean noon → `findSolarMidnight`), so neither the zone nor DST enters the transit score; Yearly's no-darkness altitude is now taken at solar midnight too. `getTransitHour`'s doc says hours after solar midnight (`nightScore` is symmetric about 0/24, so nothing else changed). `BEST_MONTHS_VERSION` 2 → 3, so every location recalculates at next start (#304's mechanism). Guide: both appendices' transit score now reads "solar midnight", with a paragraph saying what it is and why; Yearly chapter, the Yearly tutorial's Transit timing step and the Best Month tooltip say "the middle of the night". **Direction:** the months move *earlier*, not later as the issue's Constraints said: the clock-midnight reference sits before solar midnight (by 1.26 h at home in June), and a target transits at a later clock time on an earlier date. That matches the issue's own Problem ("Best Month is often a month later than the month it actually transits in the middle of the dark night"); its table's "one month later" reads the other way round. Sample of every 28th bundled target: home 161/341 moved, all earlier; Seattle 120/303, all earlier. Snapshots re-recorded and reviewed: Best Months, Cape Town M27 8→7, NGC3372 3→2, NGC104 10→9, nothing else (home/Helsinki/Mauna Kea run on standard time in the snapshot, close to solar midnight); Yearly, scores move by ≤ 0.055, and Helsinki's no-darkness weeks (days 112–140) take their altitude at solar midnight. New test: home's coordinates in New York (DST), Chicago and UTC give the same Best Month for every test target and Yearly M31 scores within 0.01. test-js passes; ui-checks 41/41; ui-tutorials 0 problems, 0 page errors.
- **#376/#384** done, with #426 item 2 (decided 2026-12-03: Option A, the darkest window, for both). `astro-sun.js`: `findDusk`/`findNextDawn` take the Sun's altitude (the astronomical ones are now wrappers); new `findDarkestWindow(date, lat, lon, tz, isDST)` → `{duskJD, dawnJD, darkness}` with darkness `astronomical` (−18°), `nautical` (−12°) or `sunset` (−0.833°), or null when the sun doesn't set; `DARK_WINDOWS` holds each window's dusk/dawn labels and note ("No astronomical darkness: from nautical dusk to dawn", "No astronomical or nautical darkness: from sunset to sunrise"). Daily Visibility, the Optimizer, the Sequence Planner and (my extension, so the planner and To-Do agree as #376 asks) the To-Do list all use it. Each says which window: DV's Target Details first row and its dusk/dawn markers, the Optimizer's summary (Suggested Targets and Best Combinations), the plan's summary line, the To-Do chart header (warning color in the HTML ones). The sun not setting (Tromsø, 21 June) is an explanation, not an error toast: DV shows a card in place of the timeline ("The sun doesn't set at X on DATE, so there's no night to show") and leaves no stale night; the Optimizer and To-Do say so in the view; the Sequence Planner still toasts (as an error, now "The sun doesn't set at X on DATE, so there's no night to plan") and clears the plan, Target Allocation "No plan". A custom start before dusk names the window's dusk. Best Months and Yearly unchanged (still score a night without astronomical darkness 0). Tests: consistency checks every night at every site (DV and planner agree on window and kind; astronomical wherever Best Months has a night); new test: London 21 June nautical, Helsinki sunset, home astronomical, with DV and planner timing matching; Tromsø → noNight and no session. view-state: the Optimizer's note shows only off astronomical nights. No snapshot moved. Guide: a paragraph each in Daily Visibility, Target Optimizer, Sequence Planner (which documented the refusal), To-Do; both appendices and Troubleshooting. (`just guide` not run: typst isn't installed here.) test-js passes; ui-checks 41/41; ui-tutorials 0 problems, 0 page errors.
  Stan: London on 21 June: DV says "No astronomical darkness: from nautical dusk to dawn", markers Nautical Dusk/Dawn; Optimizer, Sequence Planner and To-Do the same window. Helsinki 21 June: sunset to sunrise. Tromsø 21 June: the explanation in each view, no old night left on screen.
- **#386** done, with #431 items 2–3 (decided 2026-12-03: all five rules, including rule 2's change to what #305 settled). `SeqPlanCalculations.layoutNight`/`layoutTurn` lay each turn out once, as events, and the counts come from that timeline (`exposureCount` = whole subs in each imaging block, `imagingMinutes` = their total, `targetOverhead` = the rest); `generateTimelineEvents` draws the same events, so the two can't disagree. Rule 1: a target whose best turn can't hold its opening overhead and a sub is dropped into `skipped` and the rest re-planned (≤ 3 targets: re-optimized at an equal split; over the limit: the target before it, or after the first, takes its share). Rule 2: a flip whose pause starts before the opening calibration/AF ends isn't made. Rule 3: a flip whose AF and calibration leave no sub before the turn ends isn't made; imaging stops at the pause (`stopsForFlip`, "Stops at the meridian flip pause…" in the Imaging Plan). Rule 4: a periodic AF goes at a sub boundary only if a sub fits after it before the turn end or the pause. Only the night's last imaging block may run past the end (to whole subs). A slider-made 0-sub turn shows "Not planned: no time for a sub in this turn". Tests: `checkPlanRules` now checks every event inside its turn, no overlap, no empty/backwards events, counts and minutes against the blocks; the issue's four examples as tests (M 81 needed adding to the test targets); a 5% handover sweep; #305's test updated (no flip, overhead 2, imaging 118) plus a 10-min-later case that does flip. Sweep in the scratchpad (12 targets, every pair, every 15th night of 2026, plus 19 slider positions each): before, 352 plans with events outside their turn, 1522 with counts not matching the timeline and 30 284 of 31 350 slider positions bad; after, 0 of each. Snapshots re-recorded and reviewed: every plan's total subs equal or +1–2; handovers moved by 1–3%; Cerro Tololo's NGC 104 (1%, 0 subs) is now skipped; three handovers now end 0.5–0.6 min after the target drops under Min Alt (below the view's 1-min warning: home two galaxies M 33, custom start M 45 (already invalid), AF + flip offset M 31). Guide: Overheads (rules 1–4), Counting Exposures (per block), Sequence Planner's skipped line. test-js passes; ui-checks 41/41; ui-tutorials 0 problems, 0 page errors. Stan: home, 2 Mar 2026, M 31 + M 33, Min Alt 30, AF on: M 31 is listed as not planned; 16 Apr NGC 7000 + M 81: no flip on M 81; drag a slider to a few % and the line says no time for a sub.
- **#381** done (Option A, as decided 2026-12-03). The dial's haze model moved into `astro-moon.js`: `getMoonBrightness(illumination)` and `getMoonHazeReach(illumination)` (90° at full, 66° at 75%, 51° at half, 31° at 25%, 0 under ~5%), with `MOON_HAZE_FULL_SEPARATION_DEG` / `MOON_HAZE_DIMMING_LIMIT_MAG` in `APP_CONFIG` (`OPTIMIZER_MOON_FULL_SEPARATION_DEG` removed). `DVMoonDial` uses them (its `brightness()` and constants gone), and each Optimizer Moon-up sample scores `min(1, separation ÷ reach)`, 1 with no haze. The Moon-up test was already `isMoonUpDuring`'s (via `getMoonSamples`, #428), so nothing to change there. New test: home, 23 Dec 2026, M 63 (~80°) scores ≥ 70 and M 35 (~3°) ≤ 15 on Moon; 20 Feb 2026, M 33 under a 16% crescent ≥ 95. Snapshots re-recorded and reviewed: only Moon and Composite scores (and combos through them) moved; home 15 Oct: Moon 80–98 → 100 (order unchanged); Cerro Tololo 1 Mar (near full): Moon 1–2 → 78–100, NGC 2070 now above M 42. Guide: appendix-optimizer's formula, target-optimizer's table row; `to_scores` tooltip. test-js passes; ui-checks 41/41 (one rerun for #342's flaky tile panel). Stan: Optimizer on a full-Moon night: targets far from the Moon now score high on Moon, ones next to it near 0.
- **#383** done (Option B, as decided 2026-12-03), with #429 items 2, 3, 6 and 8. `SeqPlanOptimizer.scheduleSlots` was checked first but is too heavy to run per combination (hundreds per run), so each scored candidate keeps an altitude grid (`altitudeGrid`, one altitude per `OPTIMIZER_COMBO_STEP_MINUTES` = 5 min from session start). `_computeUsableHours` cuts the night at every window edge and grid point; each slice goes to the member highest then (tie: higher composite). `_comboScore` = Σ composite × usable hours, no division, so Solo Targets, Pairs and Triplets compare. Tests: #429 item 2 (solo = composite × window; pair/triplet usable ≤ sum of windows, at home), item 6 (apart windows, a crossing at 3 h, off-grid edges, a handover pair beats an overlapping one, same-hours pair ≤ its better member, solo/pair/triplet filling the night all score 500); item 3 (consistency.test.js: each card's peak is within 0.01° of the highest minute in its window, and with one stretch its Moon equals the Imaging Log's `getMinMoonSeparation`; 3 sites, 5 nights); item 8 (performance.test.js: `scanVisibility` finds the stretches a check every minute finds at every test site, also behind a 4° notch in a 45° wall). Items 1 (Moon-up vs `isMoonUpDuring`) were already covered by #428/#381, 4–5 (elimination counts after a removal; `resultsCurrent()` after a horizon edit/To-Do change) by view-state.test.js (#427, #382), 7 (London 21 June) by #376's test. Snapshots re-recorded and reviewed: scored lists unchanged, only combos moved. Home 15 Oct: pairs ~463 → ~926 (no longer halved); triplets reordered, M 31 + M 33 + M 45 first (900). Cerro Tololo 1 Mar: the best pairs (675, 657) now score below the NGC 3372 solo (711): the LMC and M 42 are higher early but have low composites, so they take slices from it. Guide: appendix-optimizer's Combinations (formula and slices), target-optimizer's Combo score bullet and paragraph; `to_comboScore` tooltip. test-js passes; ui-checks 41/41. Stan: Optimizer, Best Combinations: a pair's score is now on the same scale as a solo's; a pair of targets up at the same hours never beats the better one alone.
- **#380** remaining part done (decided 2026-12-03: both use the longest part; the Optimizer part passed earlier). New `findLongestNightVisibility(dusk, dawn, …)` in `astro-target.js`: the night's stretches from `scanVisibility`, the longest (first of equals, as the Optimizer takes it), and its full rise and set from `findNightVisibility` searched from the stretch's middle (so a stretch under way at dusk still gets its afternoon rise); the other stretches with it. Daily Visibility (`calculateSingleDay`) and the To-Do list's Rise/Set use it. Target Details' "Dips below min" row became "Also up" with the other parts' times, like the Optimizer card; `findVisibilityDip` (its only user) deleted, and the performance test's dip comparison with it. DV's separation (#425) runs over Rise–Set clipped to the night, so it now covers the card's Window too. Tests: consistency.test.js: 9 cases (London NGC 7023, Helsinki and London circumpolar dips where the later part is longer, home behind a 45° tree, no-dip controls): DV's Rise–Set within the night equals the card's Window to the minute, both list the same other stretches, and the To-Do takes the same. No snapshot moved. Guide: DV's Target Details table (Rise/Set, Also up), To Do List's Rise/Set, appendix-optimizer. test-js passes; ui-checks 41/41; ui-tutorials 0 problems, 0 page errors. Stan: any target whose Optimizer card shows "Also up" (e.g. London, 20 Dec 2026, Min Alt 30, NGC 7023): its card's Daily Visibility button opens on the same Rise–Set as the card's Window, with "Also up" for the other part; the To Do List row gives the same Rise/Set.
- **#405** done. (1) `scanVisibility` skips search steps it doesn't need: it checks the altitude every `VISIBILITY_SCAN_COARSE_STEPS` (60) minutes and halves only the intervals where the target could have crossed the horizon (between the lowest and highest point of the horizon profile and Min Alt), using the most altitude can change in a minute (the sky's turn). The stretches are bit-for-bit those of the old every-minute scan: performance.test.js now compares the two exactly at every test site, with no horizon and behind a 4° notch, plus a speed test (≥3× faster); a scratchpad run over half the bundled database at every site, both solstices, notional horizon and notch, found 0 differences. (2) The card's closest-Moon figure (not scored) is worked out only for the 37 cards kept. Scoring 2,000 targets at home, 20 Dec, Min Alt 30: 11.4 s → 0.5 s with the notional horizon, 11.1 s → 2.7 s behind a 10°/45° tree (the band between 30° and 45° still needs every minute's azimuth check). The whole database: 2.6 s flat, 15 s with that tree. (3) `scoreCandidates` split into `_prepareScoring` / `_scoreCandidate` / `_rankScored`; new `scoreCandidatesInChunks` scores 250 at a time (`OPTIMIZER_SCORE_CHUNK_SIZE`), yielding between chunks. `OptimizerView.execute()` is async and uses it, showing "Ranking targets: 250 of 2,000 checked" in the results area; each run takes a new id, and a newer run (or leaving the view) stops the older one at its next chunk. Lists under 250 show no progress line. No snapshot moved; new planners test: chunked = at once, progress calls, cancellation. Guide: a paragraph at the top of Target Optimizer › The Results. test-js passes; ui-checks 41/41; ui-tutorials deferred to the end of the run (Stan, 2026-12-03). Stan: Target Selection with a filter of a few thousand targets → Optimizer: the progress line counts up and the results come in a second or two; hold the date arrow: no runs queue, the last date's results show.
- **#374** done (Option B and Stars, as decided). New `APP_CONFIG.NO_FIXED_POSITION_TYPES` (`['MPLAN']`) and `hasFixedPosition(target)` in `astro-target.js`, decided from the record's type; a saved reference without a type keeps its position. Object Detail: Right Ascension and Declination read "Changes nightly", and the Observability section is one note (new `.detail-note` in base.css) saying Best Months and the planning views leave it out. Best Months stores nulls for them (clearing values earlier runs stored for RA 0h, Dec 0°) and counts them as neither visible nor not meeting criteria; `BEST_MONTHS_VERSION` 3 → 4, so every location is recalculated at the next start (also picks up Stars). The Optimizer's candidate pool and the Sequence Planner's pinned targets leave them out (the planner names them in an info toast; with only minor planets pinned, no "pin targets first"). `VisibilityTargets.setCurrentTarget` refuses one, so Daily Visibility, Yearly and the Viewfinder never get one (selecting it opens Object Detail only; a pinned one opens Object Detail even in views that follow the Current Target; a saved last target of Ceres falls back to the default). To Do: Not Observable, "position changes nightly, not computed" in place of Rise/Set. Imaging Log's Calculate Moon Data leaves Angle from Moon as it is for one, with an info toast. Type table: `STARS` row with the old 1STAR values (40°, 0.75/0.25); `1STAR`, `2STAR`, `ASTER` rows dropped (OBJECT_TYPES labels kept). Guide: Target Selection (Target Details), Best Months appendix (table + no Best Month), Yearly appendix table, To Do List, Sequence Planner. Tests: new minor-planets.test.js (8: the 13 in the catalogue, table keys ⊆ catalogue types, Best Months run, Optimizer pool, planner + toasts, Current Target, To Do, Object Detail); performance and view-state contexts now load astro-target.js. Ran the 17 test files that load a changed script: all pass, no snapshot moved. Stan: start the app (Best Months recalculate); search "Ceres": details say "Changes nightly" and the note, no Best Month; click it in results while on Daily Visibility: DV stays on the previous target; pin Ceres + one other → Sequence Planner plans the other with a toast naming MP 1; put Ceres on the To Do List: Not Observable, "position changes nightly, not computed"; an Optimizer run from a filter including Minor Planet shows none; a Stars target (Exotic) now has a 40° Best Month criterion.
- **#422** rest done (per-location date as decided; sky-brightness constants). Best Months "Calculated" is stored per location in `bestMonthsCalculated` (beside `bestMonthsAltitudes` / `bestMonthsVersions`), written by `setBestMonthsAltitude(name, altitude, timestamp)`, read by `getBestMonthsCalculated(name)`; Object Detail shows the selected location's date ("Never calculated" for one without). `SettingsManager.init()` moves a stored `lastBestMonthsCalculated` to `lastBestMonthsLocation` (the location it was for) and deletes it (also after a restore); `forgetBestMonthsExcept` prunes the dates too; the restore compare ignores `bestMonthsCalculated` and still the old key (older backups). Sky-quality model numbers (`solarBrightnessUltraSmooth`, `calculateSkyLight`) moved to `APP_CONFIG.SKY_QUALITY_MODEL`, the quality steps as a `QUALITY_RUNGS` table using the same arithmetic, so results are bit-for-bit the same. Tests: new settings test (migration, per-location dates), the prune test covers the dates; ran the 41 test files that load a changed script: all pass, no snapshot moved. Since #374 recalculates every location at the next start, each will get its own date then. Stan: start the app and let Best Months finish; Object Detail's Calculated shows today's time; switch to a location not recalculated (or add one and don't calculate): it reads its own date or "Never calculated", not the other's; Daily Visibility's sky shading and Yearly look as before.
- **#433** items 4 and 5 done (decided 2026-12-03: both; the true tangent-plane extent). Item 5: `calculateFOV` adds `tanWidthArcmin` / `tanHeightArcmin` (sensor / f, plane units as arcmin); the canvas shape, the pixels-per-arcmin scale, the sky image's span (Actual: the frame's diagonal; Wider: 3x the longer side), Wider's drag-box to RA/Dec conversion and `isInFrame` use them; the angular `fovWidth` / `fovHeight` stay for the displayed Field of View, resolution and Field Coverage. `FOVHips.buildPixels` unchanged (its span is plane units, as before). Cached sky images from before are another geometry, so the cache key prefix is now `APP_CONFIG.DSS_KEY_PREFIX` (`dsstan_`); old entries expire on their own. Item 4: `FOVCanvas.width` / `height` are the view's CSS-pixel size and all drawing uses them; `sizeToFrame` makes the canvas `devicePixelRatio` times as many pixels (CSS size set at run time) and `clear()` sets the scale. The Snapshot is drawn again through `FOVCanvas.drawOn(snapCanvas, ...)` at `FOV_DSS_FRAME_PIXELS` along its longer side (the sky image's own size, 1:1), so lines and text scale with it. Tests (viewfinder.test.js, 25 pass with viewfinder-hips): tangent extent at 135, 50 and 14 mm (0.1%, 4%, 29% less sky in the old scale) and `isInFrame` on it; device-pixel sizing and drawing on another canvas; fixtures moved to the tan fields. `tests/ui/checks.mjs` #343 snapshot-size check now expects the snapshot at the sky image's size (not the canvas size); not run. Guide: Wider limited for very wide lenses; Snapshot is full size.
- **#433 judgement:** the Wider drag box still moves in a flat approximation of the 3x image, so at 14 mm it only approximates Actual's frame there (said in the Guide). Snapshot size is fixed at the image's size even on a screen larger than that.
- **#433 Stan should check:** a wide lens (e.g. 14 mm on full frame, or a 24 mm on APS-C) on M42: the target ellipse, Moon circle and stars line up in Actual, and nothing drifts when you drag in Wider and go back to Actual; the same on a long lens (nothing should have moved). Crispness of the view on a 2x screen, resize and move the window between screens. Snapshot in Actual and Wider: 1,200 px on the longer side, sharp, overlays and caption in proportion (lines not thinner than on screen), Save and Copy work. Rotation, Crosshair and the N marker still right.
- **#432** (+ **#434** item 4, slow tiles) done, from the code (not reproducible here). `FOVHips.buildPixels` downloads `DSS_HIPS_TILES_IN_FLIGHT` (6) tiles at a time instead of all at once, and stops starting new ones once a tile has failed. `_fetchTilePixels` reads the body in pieces and restarts its `DSS_HIPS_TILE_TIMEOUT_MS` (15 s) timer on the response and on every piece, so a mirror times out when it stops sending, not when a tile on a slow link takes longer; decoding is outside the timer. A timed-out tile's error carries `timedOut`; `fromMirrors` throws `timedOut` only when every mirror timed out, and `notifyDSSRenderFailure(cacheKey, error)` then says "the sky survey servers stopped answering in time. Your connection may be slow; try again, or on a faster connection." (a refusal or no network keeps "no sky survey server answered"). Dead-mirror skip unchanged: the first 6 tiles each wait one timeout on it, then the next mirror goes first. Tests (viewfinder-hips.test.js): a fake 1 Mbit/s link shared by every download, on a test-driven clock, 110 KB tiles (64 px tiles so a small image needs 43, about the 320 mm IMX571 case; 38 s of data): the image loads, the first tile arrives well inside 15 s, no mirror skipped; with the first mirror never answering, it's asked at most 6 times, the skip is reported and the image loads; every mirror silent → `timedOut`, one refusing → not. All three failed on the old code (every tile aborted). viewfinder.test.js: the two toasts. Ran the 41 test files that load a changed script: 452 pass. Guide: Viewfinder (slow connection, the new message). Not done: a superseded build (target changed mid-download) still finishes its downloads in the background, sharing the link with the new one. Stan: in the web app, DevTools Network throttling to a custom 1 Mbit/s (or "Slow 4G"), clear the DSS cache or pick an uncached target at 400 mm on APS-C: the image loads slowly with the tile count and bar moving steadily, no "isn't answering" note; block skies.esac.esa.int (DevTools Request blocking) with throttling on: "ESA isn't answering, trying MAST…" and the image still loads; Offline (DevTools) fails at once, so it still reads "no sky survey server answered" (the "connection may be slow" toast needs servers that go silent, which DevTools can't fake; the tests cover it).
- **#448** items 2, 5, 8 and **#450** done. Item 2: Admin Tools' three "Open Admin Tools → ... Click Next when the dialog is open" steps are now click steps for ≡, Admin Tools and the item, as Getting Started does (the tutorial grew 32 → 37 steps; the first "Admin Tools Menu" step now clicks ≡ then Admin Tools, keeping its id `admin-submenu`; the dialog-opening steps keep their ids, so saved progress by step id (#447) still lands on them). Resume inside a Calculate Best Months, Equipment or Locations dialog now starts at the ≡ click and walks back in. `tests/ui/fill.mjs` lost its four hand-opening hooks for those steps (the stepper clicks click steps itself). Item 5 (decided yes): a click step watches `document.body` with a MutationObserver; when `_findTarget` no longer finds its control (Esc, click outside) it advances like a click does; the observer goes with the click listener in `_teardown`. Item 8 (decided yes): callouts show "Step N of M" in the header (`.tutorial-callout-progress`, smaller than the modal's so a 175 px callout's title still fits). #450 item 2: the 16a/16b cases (a moved stepId, a gone one, an index past the end, `atSavedStep`) were already in `tests/tutorial-resume.test.js` from #447/#415, so nothing to add; its old "no way-in step restarts" case relied on Admin Tools having none, so it now uses a made-up tutorial. New tests: Admin Tools resumes at ≡ from inside each dialog and opens each by three clicks; a callout shows its step number; a click step advances when its control goes (fake DOM, stub MutationObserver); a Next step doesn't watch. Item 3 (the browser restore check) left for Playwright, not in this pass. Guide: Introduction's "Getting Help as You Go" (Step N of M; a click step moves on when its control goes). tutorial-resume and tutorial-definitions tests pass. Stan: run Admin Tools in the app: the three dialogs open by clicking ≡, Admin Tools, the item; callouts say "Step N of M" and still fit; at a click step for a dialog's button press Esc: the tutorial moves to the next step; quit mid-dialog (say, in Manage Equipment) and Resume Tutorial: it asks for ≡ and takes you back in. `just ui-tutorials` has not been run for this.
- **#454** item 1 done (all six patterns, as decided 2026-12-03); item 2 passed earlier; item 3 (Playwright escaping check) not done. New `tests/conventions.test.js` + `tests/lib/conventions.js` count, per file under `src/js` (and `index.html` for styles), static `style="…"` (no `${`), `.style.cssText =`, `.style.x = '<literal>'`, colour literals (`#rgb`/`#rrggbb`/`rgb(`, skipping `Issue #nnn` lines), `|| <number>`, `setTimeout`/`setInterval` with a literal delay, and `console.log`. Comments are ignored; a line ending `// conventions: allow (why)` isn't counted. Counts may not exceed `tests/conventions-baseline.json` (generated from the tree: 17 console.log, 56 style literals, 88 static style attributes, 19 → 11 `|| n`; the issue's older counts had already fallen). A second test fails when the baseline is higher than the count, so a cleanup must lower it (`UPDATE_CONVENTIONS=1 node --test tests/conventions.test.js` rewrites it and refuses a rise); a third checks each regex. Fixes forced: `fov-controller.js` resize debounce 200 → `APP_CONFIG.RESIZE_REDRAW_DELAY_MS` (same 200). Allowed with comments: the `parseFloat(...) || 0` size lines (NaN means no size), the two `pixelScale || 1` (0 is missing, see Waiting for Stan), `utils-color.js`'s `rgb(` builder; whole files for colours: `session-report-pdf.js` and `seqplan-view.js` (PDF palettes, no theme on paper). Left in the baseline, not fixed: static styles (index.html 76, target-filter 7, todo-view 3, ui-manager 2), style literals (tutorial-engine 22, ui-manager 17, daily-visibility 6, others), 17 start-up/DB-upgrade `console.log`s, and `|| 0` in `session-*` and the report view (parser numbers; the session-analysis corpus would need a rerun to change them). Ran reference, phd2-parser, clock-change, viewfinder, performance, log-analysis, session-analysis, theme-colors and the new test: all pass, no snapshot moved. Stan: nothing to check in the app (the resize delay is unchanged at 200 ms).
- **#445** items 1-4 already passed (tests/app-shell.test.js). Item 5's unknown-view case is now a Node test in tests/startup.test.js (`loadView('no-such-view')` sets the hash to `#target-select`); the `#todo?q=50%` case, the failed-step toast and item 6 (Initialization Error page has no Clear Data) were already covered there (#356). Proven: ran app-shell, startup and conventions tests, 12 pass. No app code changed. Left for the end-of-run browser checks (checks.mjs): item 5's error after the UI is up leaves it running; item 7 (Escape/open-closes-others in the real DOM; the logic is in dropdown-close.test.js); item 8 (two toasts both visible); item 9 (Night first paint, Yearly redraw on theme switch, no white toast/tooltip text in Night); item 10 (every view with each modal: duplicate live IDs, console errors, document listener count). Stan: nothing to check in the app.
- **#456** done. Optimizer cards show a target's existing Imaging Log projects. `ImagingLogManager.projectsByDesignation` (designation → projects, the #394 matching: the project names it, a project's target lists it in Other, or it lists a project's target in its Other) now backs `imagedTest` too, so Manual List progress and the cards match the same way. `existingProjectsLookup(projects, sessions)` gives each project's id, name, Completed, first/last session date and imaging seconds (sub length × Used, or × Original when Used is 0 or blank; the project cards still count Used), earliest first, sessionless projects last. `OptimizerView` reads projects and sessions once per run (after ranking) and once when it shows a restored run, never per card. Individual Targets: a third column after a separator (`--optimizer-project-separator`), one line per project, `Existing Project (Completed) · <first> – <last> · Imaging: 7.0h`, or `Existing Project · No imaging yet`; Best Combinations: each target line puts its projects on the right, a second project leaving the left blank. Dates use the Date Format setting (`formatDisplayDate`), times `formatIntegrationTime` (so 8h 40m reads 8.7h, not the issue's "8h 40m"). Existing Project (link colour `--optimizer-project-link`; title = project name) calls the new `ImagingLogView.openProject(id)`, which sets the hash and has `init` run `navigateToProject` once the list is drawn. Both variables in all five themes. New tests/optimizer-projects.test.js (7: matching through Other, all statuses, order, dates, Original fallback vs Used on project cards, #394 still right, card and combo HTML, no-project card unchanged, No imaging yet, name escaped, openProject). Ran it plus view-state, html-escaping, imaging-log-cleanup/-totals, imaging-programs, imaging-program-designations, backup-restore, performance, log-analysis, theme-colors, app-shell, appearance, tutorial-definitions, conventions: all pass, no snapshot moved. Guide: Target Optimizer, A Result Card (new bullet) and Best Combinations; tutorial: Result Cards and Reading Combinations text. Stan: run the Optimizer on a night where a target you have a project for ranks (e.g. Source: Filter Targets with it in the pool): the card shows a separator and one line per project, (Completed) only on Completed ones, the dates and Imaging matching the project (more than the project card where Used is 0); a target with two projects shows two lines; Best Combinations shows the same per target line; click Existing Project: the Imaging Log opens with that project highlighted and its sessions open; check the separator and link in each theme (Night especially).
- **#360** workflow part done. `.github/workflows/release.yml` has a new first job `check` that `publish-tauri` needs: the Cargo.toml version must equal `APP_CONFIG.APP_VERSION` and, on a tag push, the tag must be `v` + that version (a manual run compares the two files only); then the Node tests in four time zones, `cargo fmt --check`, clippy `-D warnings` and `cargo test --lib` (the steps of `just check`, written out as `just` isn't on the runner). The four actions are pinned to SHAs with the tag in a comment (checkout 3d3c42e v7.0.1, rust-toolchain 3900882 = `stable` branch head, rust-cache d1527c8 v2.9.3, tauri-action 1deb371 v1.0.0). The fixed-name steps copy this version's exact file (`Astryx_<version>_amd64.deb`, `Astryx_<version>_x64-setup.exe`, version from Cargo.toml; a missing file fails) and upload to the release `tauri-action` made, by its `releaseId` output, so a manual run works. YAML parses and the version `sed` lines give 1.103.0 for both files; actionlint isn't installed and the workflow can't be run here. `docs/astryx-build-release.md` §4/§5b describe it. Not done, see Waiting for Stan: the Cloudflare build command and `serve@14`. Stan: on the next tag (try a `v…-rc.1` first): `check` runs and passes before the builds start; the bundle paths `src-tauri/target/release/bundle/deb|nsis/` and file names in the two fixed-name steps are inferred, so confirm they find the files (the Windows one was never confirmed); a manual `workflow_dispatch` run now creates a draft and uploads to it; a tag that differs from Cargo.toml fails in `check`.
- **#451** draft only (nothing in `guide/chapters/` changed). `docs/dev/guide-voice-draft-451.md` shows the one open item of the issue (Tip and Why this matters boxes) on `getting-started.md`, the chapter with the issue's own example: its 5 boxes with the original beside each draft, plus the six voice rules applied (situation first, at most one aside, plain words, no puns or exclamation marks, no new claims, facts and links identical). Result: 3 boxes get one opening sentence, 1 a reordered clause, 2 stay as they are. The other 16 chapters with boxes are not drafted. Not done: tutorial welcome steps matching the openings (optional). Stan: read the draft and say whether this voice is right; if yes the same size of change goes into the other chapters' boxes. Question added to Waiting for Stan (a garbled sentence in the horizon Tip).
- **#450** item 3 done: `tests/ui/checks.mjs` "#450 After a restore reloads the app, the backup-restore tutorial resumes at the step it was on" (`just ui-checks 450`, passes). It builds a real backup zip, runs the tutorial from Select Your Backup File through the restore dialog (Continue, Next, confirm box), clicks Restore, and fails unless the reloaded app resumes by itself at Restore Complete. No app bug found; the earlier failures were the check clicking before the callout's click listener existed. Acceptance ("with 16a reverted the run fails") not tried. `tests/ui/tutorials.mjs` unchanged (its own restore step still calls `start()` itself).

## Run 3 (Stan, 2026-12-03: finish everything decided)

Same rules as Run 2 (subagent per issue on its model, own tests only, main session runs `just test-js`
in the background and pushes when green, at most two in flight; `just ui-checks`, `just ui-tutorials`
and a final `just test-js` at the end). Run 2's "kept for a session with Stan" items are now in scope.
Parts that still wait on a decision (#410 / #440 item 6 and the AF factor, #451's other chapters, #462)
stay under "Waiting for Stan".

Queue, in order:

| Issue | What | Model |
|---|---|---|
| #449 | check astryx.tools for /help/ links; add `src/_redirects` if any | Sonnet |
| #450 | item 2's 16b cases (moved/gone stepId, index past the end), if not already covered | Sonnet |
| #437 + #440 | #437 items 3 and 6, #440 items 1 and 4 | Sonnet |
| #426 + #431 | #426 items 2 and 5, #431 items 2-3 | Sonnet |
| #411 | item 1: theme and font size before first paint | Opus |
| #412 | item 2: one dropdown wiring helper, view by view | Opus |
| #444 | item 8 keyboard access; Best Months template inline styles | Opus |
| #453 | item 1: the template inline styles to CSS | Sonnet |
| #445 + #454 | browser checks: #445 items 5, 7-10; #454 item 3 | Sonnet |
| #410 | decided 2026-12-03: slow AF at 1.5 × the rig's own median AF time, learned like the guiding bands (163 s until learned); with #440 item 6; corpus before/after | Opus |
| #441 | decided 2026-12-03: guide pixel scale from the log, else computed from pixel size × binning ÷ focal length, else the previous session's; none → RMS in pixels, arcsec thresholds skipped; corpus before/after | Opus |
| #451 | decided 2026-12-03: draft voice for every chapter's Tip/Why boxes and the tutorials' welcome steps; fix Getting Started's horizon Tip order | Sonnet |
| #463 | cancel the previous target's sky image download when the target changes (found in #432) | Sonnet |
| #465 | Viewfinder annotation, first step: Annotate checkbox, target-database layer, layer interface | Opus |
| #462 | minor planet positions, in steps: math + MPC fetch/1-day cache + Object Detail first, then each view | Opus |
| #464 | major planets (astryx-data branch; Stan deploys) and Pluto/Makemake/Haumea/Eris; after #462's math | Opus |
| #466 | Learned from your nights: show what Log Analysis has learned, reset per rig (added by Stan 2026-12-03) | Opus |

### Run 3 log
- **#449** done. Links to /help/: none found. Repo grep (src, guide, docs, README, src-tauri, tests) has none beyond the CLAUDE.md/notes text already removed; astryx.tools home, astryx-downloads, -features and -walkthrough pages contain no `/help` link; astryx.tools/help/ is 404. But `https://app.astryx.tools/help/` returned 200 (the old pages were live and indexable), so I added `src/_redirects` (`/help` and `/help/*` to the Guide PDF `APP_CONFIG.USER_GUIDE_URL`, 301). `wrangler.jsonc` uses Workers static assets with `directory: ./src`, which reads `_redirects` from that directory; no test reads it (none changed). The file also ships in the desktop bundle (a few hundred bytes, harmless). Not deployed. Stan: after the merge deploys, `curl -sI https://app.astryx.tools/help/` should give 301 to the PDF (and `/help/index.html`, `/help/search/x`); if it still gives 200 or 404, the deploy hasn't picked up `_redirects`. Skip the redirect (delete the file) if you'd rather it 404.
- **#450** item 2's 16b done. Already covered by #447's tests: `savedStepIndex` with a moved or gone stepId, an old record (no stepId) past the end through `start()` and `findInProgressTutorial`. Added one test in tests/tutorial-resume.test.js, run through `start()` with the real sequence-planner definition edited in the registry: two steps added in front of the saved `date` step resume at its new index (through the way-in step); the saved step removed starts at step 1 (not at whatever now sits at the old index) with no resume jump and no Resume offer; the tutorial cut shorter than the old index also starts at step 1 without an error. No source bug found, no source changed. Ran tutorial-*.test.js and conventions.test.js: 19 pass, no snapshot touched. Item 16a was already done (#415 test and the #450 browser check). Stan: nothing to check in the app.
- **#437 + #440** already covered; no test or source added. #437 item 3 (clock-change nights): tests/clock-change.test.js, US and EU, fall-back and spring-forward, with and without the night's location (#397). #437 item 6: tests/session-analysis.test.js "the time breakdown counts millisecond subs, and reads a flip numbered past 1" and "every line of the test nights is one the parser knows" (#436; unmatched lines empty for the ASIAir fixtures); tests/phd2-parser.test.js has the versioned first line (`PHD2 version 2.6.13,`) and an empty `unmatchedLines` for the PHD2 fixture. #440 item 1 (fusion across a clock change): clock-change.test.js "On a fall-back night, a stretch of bad guiding rejects only the subs that ran under it" (plus the PHD2-after-fall-back case). #440 item 4 (binned D15): session-analysis.test.js "D15 flags a Bin2 lock near the right or bottom edge" (#438). Left, as instructed: #440 item 6's uniformly bad night and the AF factor (#410). Ran clock-change, phd2-parser, session-analysis, conventions: all pass. Stan: nothing to check; the issues' remaining "Still to do" lines for these items can be struck.
- **#426 + #431** remaining items covered; one test added, no source changed. Already covered (landed with their fixes): #426 item 2, consistency.test.js "On a night without astronomical darkness every view takes the darkest window there is, and says which" (#376/#384: London nautical, Helsinki sunset, home astronomical, Tromso no night; Daily Visibility and the Sequence Planner agree on dusk/dawn); #431 items 2-3, planners.test.js `checkTimeline` (every event in its turn, none backwards or overlapping, count and minutes against the imaging blocks) run on all listed plans and the #386 examples (M 31 + M 33, 2 Mar; NGC 7000 + M 81, 16 Apr; flip in the last minutes; autofocus before the flip), plus the handover sweep in 5% steps for four pairs. "06f item 3" is #425 item 3 (Daily Visibility's separation is the closest approach over the target's stretch, `getMinMoonSeparation`, as the Imaging Log does); it landed (9eba204), and its own test checked the closest approach. New: consistency.test.js "Daily Visibility's separation matches the Imaging Log's for the same target and night" (home and London, M 31 and M 45, targets up from dusk, Min Alt 15: DV's number within 0.3 degrees of the Imaging Log's whole-night call). Ran consistency, planners, conventions: 51 pass, no snapshot touched. Stan: nothing to check in the app.
- **#411** item 1 done (items 2-4 passed earlier). New `src/js/early-appearance.js`, loaded in `<head>` right after the theme `<link>` and `config.js` (moved up from the body list; it defines only `APP_CONFIG` and `Log`), external since the CSP allows no inline script. It reads the `localStorage` copy `appearance` = `{theme, fontSizePx}` and sets the theme link's href and the root font size before the body is parsed; a theme outside the new `APP_CONFIG.THEMES` (the dropdown's five) or a size outside `FONT_SIZE_MIN_PX..MAX_PX` (integers) is ignored part by part, and unreadable JSON is ignored. Settings stay the source of truth: `SettingsManager.updateTheme`/`updateFontSize` write the copy after a successful save (a failed save leaves the copy as stored), and `App.loadStoredData` now applies the stored theme and font size right after `SettingsManager.init()` (`applyStoredAppearance`, which also rewrites the copy), before the targets load, instead of after `UIManager.init()`. `applyTheme` builds its href with `EarlyAppearance.themeHref`. First start (or cleared site data, or a desktop install whose webview data is new): no copy, so the first frames are Dark at 16 px as before, until settings load; but that is now right after the settings read, not after the ~14K targets; from the second start on, first paint is right. Desktop note: `just dev` shares the webview's localStorage with the installed app but not its database, so running a dev build rewrites the copy from the dev database's theme; the installed app's next start may show that theme for a moment, then corrects itself and the copy. Tests: new tests/early-appearance.test.js (copy applied, no copy → default, bad copies and bad parts, theme/font change writes the copy and the next start paints with it, failed save keeps the copy, `THEMES` = dropdown = theme files, script order in `<head>`); stored-data.test.js: start-up applies Night/20 px and writes the copy; appearance.test.js loads the new file. Ran the 45 test files that load config.js, settings-manager.js, app.js or read index.html (480 pass) plus conventions: all pass, no snapshot touched, no browser check added. Stan: web: choose Night and 20 px, reload (F5, and a hard reload) several times: no Dark frame, sidebar text already at 20 px; DevTools → Application → Local Storage shows `appearance`; delete it and reload: one Dark start, then Night, and the key is back. Desktop (`just dev` or a build): Night, close, restart: the window opens in Night; also check a restore of a backup with a different theme reloads into that theme, and the target-update reload stays Night.
- **#412** item 2 done (items 1 and 3 passed earlier). New `src/js/dropdown.js` (loaded just before `dropdown-position.js`): `Dropdown.wire(dropdown, { label, markSelected, onSelect })` finds the `.astryx-dropdown-trigger` and `.astryx-dropdown-menu` inside the dropdown; the trigger toggles `open`; picking an item (a `.disabled` one is ignored) marks it `.selected` if `markSelected`, sets the label's text if a label is given, closes, then calls `onSelect(item)`. `Dropdown.wireTrigger(dropdown)` is for a menu that handles its own clicks and stays open (Target Filter's Catalog/Type checkbox lists), `Dropdown.close(dropdown)` for their Select All. Closing the others and Escape stay in `DropdownPosition` (#412 item 1). #444 item 8's keyboard access goes in `wireTrigger`/`wire`, one place. Survey: 47 dropdowns in 10 files (all 47 in index.html), four variants (label + `.selected`; label only; neither, e.g. theme/font/window size/sky location/settings group; trigger only); FOV's `value || 'Select telescope...'` label equals the placeholder item's text, so it's the plain label case. Every view moved: ui-manager (theme, font size, window size, sidebar location, manage-locations Bortle, Best Months location, Settings group, date format, min altitude, backup delay, backup reminder), utilities (sky location, dust telescope/sensor), fov-controller (2), optimizer (start, source), daily visibility, yearly, to-do sort, sequence planner (`_wireDropdown(id, onSelect)` now a two-line lookup over the helper; location), imaging log (status, sort, `_wireSessionDropdown(id)` for the project/session modal's 10, catalog prefix), target filter (catalog, type, month). No view toggles `open` by hand now (the only `toggle('open')` left outside `dropdown.js` is the session report's accordions, not dropdowns). Removed the dead `startTimeMenu`/`startTimeDropdown` in seqplan and the trigger lookups only the old wiring used. Intended no behaviour change; small differences: the Settings group closes before the group switches (was after; same frame); labels are looked up at wiring, not at each click (the same elements). CLAUDE.md's Dropdowns row names the helper. Tests: new tests/dropdown-wire.test.js (7: trigger opens/closes, pick sets label + `.selected` + closes + calls back, no label/no mark leaves both, disabled item and a click between items do nothing, outside click and Escape close, opening one closes the other, `wireTrigger` + `close`); viewfinder.test.js loads `dropdown.js` and its stub elements answer `querySelector`. Ran the 22 files that load a changed source (plus dropdown-close, conventions, tutorial-definitions, app/desktop shell, startup) in four time zones: all pass, no snapshot touched; `just ui-checks`: 42 passed, 0 failed. Stan: in the app, try one dropdown of each kind: sidebar Theme, Font size, Location (changes location; Best Months offer), Settings (group switcher, Date format, Min altitude, both Backup ones), Manage Locations' Bortle (edit a location: label + saved value), Best Months' location, Viewfinder telescope/sensor (incl. "Select telescope..."), Optimizer start (Custom shows the time) and source (the greyed "Filter Targets" does nothing until a filter is loaded), Daily Visibility and Yearly Min Alt, To Do sort, Sequence Planner location/start/min alt (override outline)/overheads/frames per dither, Imaging Log status/sort, a project's status, a session's 9 dropdowns, Import Program's catalog prefix, Utilities sky location and dust telescope/sensor, Target Filter Catalog/Type (stay open while ticking; Select All closes) and Month. Each should open, pick, show the pick, close; any two never open at once.
- **#444** item 8 (keyboard access) and the Best Months template's inline styles done. All in shared places: `Dropdown.wireTrigger` (so all 47 dropdowns) makes the trigger focusable (`tabindex=0`, `role=button`, `aria-haspopup`); Enter/Space on it opens and closes, Up/Down opens; open, the focus goes to the `.selected` item (else the first); Up/Down/Home/End move (skipping `.disabled` and hidden items), Enter/Space picks (`Dropdown.menuKeydown`); a pick puts the focus back on the trigger (`Dropdown.close`). In the Target Filter's Catalog/Type lists the arrows move between the checkboxes, Enter ticks, Space is the checkbox's own; the list stays open. `DropdownPosition`'s Escape is now a capture listener: with a dropdown open it closes it, gives the focus back to the trigger of the one the focus was in, and stops there, so a dialog the dropdown is in stays open (before, one Escape closed both); with none open Escape goes on to the dialog as before. Sidebar views (`<li class="nav-item">`) get `tabindex="0"` and open on Enter/Space (`App.setupNavigation`). The system menu (≡) also, since Settings, Best Months, Backup etc. live there: Enter/Space on ≡ (a native button click with `detail 0`) or Down opens it with the focus on its first item; the menu uses `Dropdown.menuKeydown` over its visible items (hidden Resume and folded submenus skipped; Enter on Admin Tools/Tutorials unfolds); Escape closes it back to ≡. Its CSS transition now makes it visible at once on opening (a `visibility` transition starts hidden, which refused the focus; the fade is unchanged, closing still fades). The dialog: `.modal-content` has `role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1"`; `openModal` stores what had the focus (≡ for a system-menu item; kept from the first of two dialogs opened over each other) and focuses the dialog; `closeModal` gives it back. Focus outlines: new `--focus-outline` (= `--primary-color`) in all five theme files; `:focus-visible` 2 px outlines on sidebar views, ≡, dropdown triggers (outside), dropdown and menu items (inside, as the menus clip); the dialog box itself has none. Best Months: the template's 6 `style=` moved to classes in misc.css (`.best-months`, `-intro`, `-location-row`); progress, results and Cancel start `hidden`; the 17 `style.display` lines became `setBestMonthsRunning(modalBody, running)` and `showBestMonthsResults(modalBody, html)` (both do nothing if another dialog has replaced Best Months mid-run, as the old `if` guards did). Baseline lowered: ui-manager styleLiteral 17 → 0, index.html static styles 76 → 70. User Guide: describes no keyboard use beyond Esc closing a dialog (still true), so unchanged. Tests: new tests/keyboard-access.test.js (5: index.html markup, sidebar Enter/Space, ≡ open/arrows/skip hidden and folded/unfold/Home/End/Escape back to ≡, dialog takes focus and returns it incl. two stacked, dialog from the menu returns to ≡); dropdown-wire.test.js +5 (trigger attributes; Enter opens on the pick, arrows skip disabled, ends clamp, Space/Enter pick, focus back on trigger; Down opens on first, Enter closes; Escape returns focus and stops, not when none open; checkbox list); dropdown-close and viewfinder stubs updated. Ran the 15 test files that load a changed source or read index.html/CSS plus conventions (96 pass), no snapshot touched. New ui-check #444 (real Chromium keys: sidebar Enter, theme dropdown Enter/Down/Escape/pick, ≡ Enter/End/Enter into About, dialog has focus and role, Escape back to ≡); `just ui-checks`: 43 passed, 0 failed. Waiting for Stan: what is left out (focus trap, pinned chips, view-internal div controls). Stan: in the app, with the keyboard only: Tab to a sidebar view, Enter/Space opens it; Tab to the theme dropdown, Enter, arrows, Enter picks (outline visible in each of the five themes), Escape returns to the trigger; in Settings open Date format, Escape closes only the dropdown, a second Escape closes Settings and the focus is back on ≡; ≡ with Enter, arrows, Admin Tools Enter unfolds, Calculate Best Months Enter; Target Filter Catalog list: arrows, Enter ticks; with the mouse nothing should look different (no outlines on click). Best Months: Calculate hides itself and shows Cancel and the bar; finish and cancel both show the summary and bring Calculate back; layout of the location row unchanged.
- **#444 follow-up 1** (Stan's (a) and (d)). (a) `UIManager.keepTabInModal`, from the dialog's keydown listener: with a dialog open, Tab past its last visible, enabled control goes to its first, Shift+Tab before the first to the last; from the dialog box itself (as it opens) or anything behind it, Tab goes to the first, Shift+Tab to the last. A tutorial's callout or panel over the dialog is in the round, so its buttons stay reachable. (d) `Dropdown.setOpen(dropdown, open)` toggles `open` and the trigger's `aria-expanded`; the trigger, `Dropdown.close` and `DropdownPosition.closeOpenMenus` use it (so all 47 dropdowns); ≡ has `aria-haspopup`/`aria-expanded`, kept by `openSystemMenu`/`closeSystemMenu`. Tests: keyboard-access +2 (≡ aria-expanded; Tab round incl. hidden/disabled skipped, focus behind returns, no dialog = browser's), dropdown-wire 2 extended (aria-expanded on open, close, outside click, Escape); the stand-in DOM learned tag names and selector lists. Stan: in Settings, Tab past the last control comes back to Close, Shift+Tab from Close goes to the last; with a tutorial over a dialog, its Next button can still be reached by Tab.
- **#453** item 1 done (items 2-6 passed earlier). All 70 remaining inline `style=` in index.html's view templates moved to CSS classes; none remain, so nothing was added to Waiting for Stan. Baseline: index.html static styles 70 → 0, daily-visibility-view.js styleLiteral 6 → 2, todo-view.js 1 → 0. Shared in base.css: `.u-flex-1`, `.u-w-full`, `.u-mb-0/-05/-075/-1`, `.u-invisible`, `.check-label` (radio/checkbox rows), `.dialog-text` (+ `-center`, `-last`), `.dust-mote-body`; the margin utilities also have `.form-group.`/`.form-row.`/`.modal .form-group.` forms so they beat those rules' own margins. Per module: target-filter.css (radio row, `.filter-label`, dropdown action row, results header and options), misc.css (Locations dialog: intro, form, rows, hint, list section; Equipment `.equipment-divider`), imaging-log.css (Manage Project/Session/Import Program: target results and selected box, notes header, program-type options, `.form-row-5`/`-5-uneven`/`-4`, conditions header, integration time, last section, filter field), backup-restore.css (success title, saved-as line, stats title), daily-visibility.css. `display:none` ones became the `hidden` attribute with the JS that toggled them changed: Daily Visibility's `#timeline-section` and `#info-cards-container` (`.hidden = true/false`, plus `[hidden]` rules since their CSS sets `display`), the two Equipment panels (`_switchEquipmentTab` sets `panel.hidden`), and the unused-controls wrapper in Target Filter. The To Do chart button's `visibility:hidden` is the `u-invisible` class, removed by `todo-view.js` where it set `visibility = 'visible'`. Checked with a before/after script (not kept): every element that had a style, with each template placed inside `.modal`, full computed style compared in dark and light themes; two first-pass differences (the margins above, and the Moon & Conditions h4 under `.modal .settings-section h4`) were fixed; final run has no difference. Tests: conventions + the 13 test files reading index.html or the changed JS pass (183); `just ui-checks` 43 passed, 0 failed. Stan: look at Target Filter (sidebar: radio row, labels, dropdown Select all/Clear rows, Apply, results header with Create Imaging Program / Send to Optimizer), Manage Locations, Manage Equipment (tab switching, dividers), Manage Project (target search box, Selected Targets, Notes, Program Type), Manage Session (Moon & Conditions row, Integration Time), Import Program, Daily Visibility (a target, then the no-night case: timeline and cards come and go), To Do (Chart button invisible until loaded, then there), Utilities Dust Mote, Backup success dialog, the filter "too many results" and "Create program" dialogs. Nothing should look different in any theme.
- **#445 + #454** browser checks added to `tests/ui/checks.mjs` (`just ui-checks 445`, `just ui-checks 454`). #445 item 5: a stray `%` after `?` opens To Do, an unknown view goes to `#target-select`, and a view whose render throws (stubbed) leaves no Initialization Error page, the ≡ menu and the other views working. Item 7: opening a dropdown closes the others, Escape closes it, and inside Settings the first Escape closes the dropdown only and the second the dialog. Item 8: two toasts at once are both at opacity 1 and one doesn't cover the other. Item 9: with Night saved, the theme link is `night.css` at DOMContentLoaded and at the first frame; switching Dark to Light on Yearly Observability redraws the graph with the new `--bg-color` and none of the old; in Night no toast (four types) or tooltip text is `rgb(255, 255, 255)`. Item 10: for every sidebar view and six dialogs (Settings, Manage Locations, Manage Equipment, Backup, Restore, About) opened over each: no duplicate IDs in the live DOM, no console errors or page errors; the document listeners (counted by wrapping `document.addEventListener`/`removeEventListener`, `once` listeners left out) are the same after a second visit to a view as after the first, and after a second open and close of each dialog. A once-only handler installed on a view's first visit is not a leak, so the comparison starts at the second visit rather than at "before entering", as the issue worded it. #454 item 3: the fixture backup with `<b class="canary">"'&` in every text field (dates, times, zones, numbers kept) is restored into every store but Settings, the app reloads, and every view, the four Imaging Log tabs, a project, Settings, Manage Locations, the three Manage Equipment tabs, Backup and Restore are searched for `.canary`; it also requires the canary to show as text in at least four places, so a check that reaches nothing fails. Proven: with `escapeHtml` taken off the project card's name, the check fails ("a project: 10"). **One real bug found and fixed** (item 10): closing the Backup dialog while its record counts were still being read (or opening another dialog over it) threw "Cannot set properties of null (setting 'textContent')" from `updateBackupSizeEstimates`. `BackupManagerWeb.updateBackupCounts` and `updateBackupSizeEstimates` now return when the dialog's elements are gone, and `openNewBackupModal`'s setup stops after the estimate if the dialog went; test in tests/backup.test.js. Can't be checked in a headless browser: the real first paint (frames before the stylesheet loads; the check reads the theme link, not pixels), and Tauri's webview (the checks run the web build). Acceptance "reverting any one of 14a-14e fails a test" was not tried for each. Ran backup and conventions tests: 12 pass, no snapshot touched; `just ui-checks` (all): 51 passed, 0 failed. Stan: in the app, open Backup and close it at once (Escape) a few times, and open Restore right after: nothing should appear in the console; otherwise nothing to check.
- **#410** slow AF per rig done (as decided 2026-12-03); #440 item 6 not done (see Waiting for Stan; the old #410 slow-AF question there is replaced). D11 flags a successful AF over `AF_DURATION_OUTLIER_FACTOR` (1.5) × the median AF duration of the user's own earlier nights on the same telescope and sensor, once `AF_DURATION_LEARNED_MIN_NIGHTS` (5, new) are learned (newest `ASIAIR_LEARNED_WINDOW_NIGHTS`, this night left out); until then, and on a night with no Imaging Log telescope and sensor, 1.5 × `AF_DURATION_TYPICAL_S` (163 s), as before. Keyed per rig, not global like `learnedGuideRms`: the guiding median is in imaging pixels so one set fits every rig, but AF duration has no such scale, so a second rig's longer AF would shift the first's flag. `settings.learnedAfDuration` `[{start, telescope, sensor, afS}]` (Imaging Log names; afS the night's median successful AF), learned deliberately after analyze like `learnGuideRms` (`LogAnalysisManager.learnAfDuration(context)`, from the view and `astryx analyze-logs`); a night loaded again replaces its figure; only nights whose Imaging Log session names both are learned. `LogAnalysisManager.analyze` puts `context.afDuration` (`SessionDetectors.afDurationReference(medianS, nights)`, basis `reference`/`learned`); D11 falls back to the reference without it (the regression harness). Shared `_recentLearned` for the window (guiding median now uses it and `SessionFusion._median`, same result). In settings, so in backups like `learnedGuideRms`; `astryx reset-learned` clears it (its message now also says guiding and autofocus figures are forgotten; there is no reset in the UI). D11's detail says which median: "Reference median is 109s, from the reference rig; after 5 nights with a telescope and sensor in the Imaging Log, that rig's own median is used." or "Your median AF duration over N earlier nights with this telescope and sensor is Xs."; the title's "typical" number is the one used. Docs: threshold-calibration.md §5 (table row + why per rig), design doc D11, Guide (Combined Report appendix: Autofocus health row + a paragraph under Where the Limits Come From; command-line appendix's reset-learned row), log-thresholds test comment. Tests (log-analysis.test.js +2): no learned nights → 160 s not slow, 170 s slow, "typical 109s"; analyze + learn (once per night, under the rig), 4 earlier nights on the rig + 1 on another rig → still reference (own night left out, other rig not counted), a 5th → learned median 150 s, 170 s not slow, 230 s slow with "typical 150s" and the learned wording; no rig → reference and nothing learned; reset clears. Ran the 46 test files that load a changed source (config.js is in nearly all): 495 pass, no snapshot moved. Corpus before/after (scratchpad `corpus410-before.log`/`-after.log`, 29/29 both; 2 manifest nights' logs missing as before): only D11's slow-AF detail wording moved, on the 6 nights that have one (2025-11-17, 11-23, 12-20, 2026-03-09, 05-11, 08-09); no code, severity or title changed. Stan: load 5 nights whose Imaging Log sessions name the same telescope and sensor (Log Analysis, each with its Session Log); on a sixth night, any slow-AF finding should say "Your median AF duration over 5 earlier nights with this telescope and sensor is …s" with that number in the title; a night with no Imaging Log session should still say 109s; `astryx reset-learned` then brings back 109s.
- **#441** `pixelScale || 1` (decided 2026-12-03): no static fallback. Each guide session's scale is its header's `Pixel scale`, else 206.265 × pixel size (µm) × binning ÷ focal length (mm) from its `Camera`/`Binning`/`Focal length` lines (`APP_CONFIG.ARCSEC_PER_RADIAN_UM_PER_MM`), else the session before's, else the log's (stated in any header, else worked out); a parsed 0 is missing (`_positiveNumber`). Each session records `pixelScaleSource` ('log', 'computed', 'previousSession'). A log with none keeps RMS in guide pixels: parser RMS/peak anomalies and the critical-session exclusion skipped, `metrics.guideRmsInPixels` set, D8 skipped (D9 and sub RMS tiers already skip with no per-sub RMS), the night not learned for the bands, Guide Stability judged on nothing, RA/Dec balance, verdict, Guiding Analysis and pier-side figures in "px" on screen and PDF, Pixel Scale row "— (not in the log; RMS in guide pixels)". Data Quality says so; it also notes a worked-out scale ("6.37"/px is worked out…", row "(worked out)") and sessions that took the session before's. Both `conventions: allow` lines gone (baseline had no entry; conventions test passes). I9's impact text updated. Docs: design doc (D8 paragraph, `pixelScaleSource` in §4.2), Guide (Guiding Analysis: Guide pixel scale; Data Quality list). Tests: phd2-parser +5 (stated; computed 6.37/12.74 at Bin1/Bin2; previous session's 6.29; none → px, no RMS anomalies under 0.01" bands; 0 scale/binning/focal length missing), session-analysis +2 (unscaled night through fusion, detectors, screen report and PDF: 0.20 px, note, no D8/D9; Data Quality notes for computed and borrowed). Ran the 46 test files that load a changed source: 502 pass, conventions 3 pass, no snapshot moved. Corpus before/after (scratchpad `corpus441-before.log`/`-after.log`, 29/29 both, identical; findings dump identical apart from random ids): every corpus log states its scale, so nothing moved. One choice to check: a session with nothing of its own and no session before (e.g. the first) takes the log's scale from a later header, marked as that source, with no Data Quality note. Stan: copy a PHD2 guide log, delete `Pixel scale = … arc-sec/px, ` from its headers and load it with its Session Log: Pixel Scale should read "6.37"/px (worked out)" (ASI120MM Mini on 123 mm) with the Data Quality note; then also delete `Focal length = 123 mm`: RMS in "px" throughout (verdict, Guiding Analysis, PDF), no Elevated Guiding finding, and the Data Quality note.
- **#451** Tip/Why boxes done as decided (draft voice, one opening line on the imager's situation, facts word for word). Boxes changed per chapter: getting-started 4 (time zone, coordinates, reducer, minimum altitude; the horizon Tip only rewrapped so the compass/inclinometer sentence is no longer split), sequence-planner 1, target-optimizer 2, target-selection 2, daily-visibility 2, imaging-log 1, first-night 1, viewfinder 1, yearly-observability 2, todo-list 1, log-analysis 1: 18 boxes, plus the horizon Tip rewrapped. Left as is: the other 26 of 45 (plain how-to boxes, boxes that already have the voice, and the data-loss boxes in introduction.md and backup-restore.md, which the issue puts out of scope); recipes.md, utilities.md and admin-tools.md have none changed. Tutorials with a one-sentence situation opening added to the first step: getting-started, target-search, target-filtering, todo, daily-visibility, yearly-observability, target-optimizer, sequence-planner, imaging-projects, log-analysis (10; the rest already open in the voice or have no matching box). `docs/dev/guide-voice-draft-451.md` deleted (its content lives in the chapters). `just guide` builds, no warnings; tutorial-definitions, tutorial-resume and conventions tests pass (19). Stan: read the PDF's Getting Started boxes first, then the opening lines of the Tip/Why boxes in Daily Visibility, Target Optimizer, Yearly Observability and Log Analysis (the least literal ones), and the ten tutorial welcome steps in the app.
- **#463** done. Each sky image request has an `AbortController` (`FOVView.startSkyRequest()`, which aborts the one before it; `_skyRequest`). Its signal goes through `FOVHips.buildImage` → `buildPixels` (starts no new tile once aborted, `throwIfAborted` before and after the "Building image" pause) and `fromMirrors` (an abort is rethrown at once: no `onSkip`, no `_mirrorIndex` change, not counted as a timeout) → `_fetchTilePixels`, which chains the signal into its own per-tile controller by hand (the timeout controller stays; the listener is removed in `finally`; an abort from the signal rejects as the abort, not as `timedOut`). Aborted by: a new Actual or Wider request, `destroy()` (leaving the Viewfinder), `init()`, and unticking the DSS checkbox. The controller's catch returns quietly when its signal is aborted, so nothing is cached, no toast, no warning. Desktop: the same code, `fetch` in the webview (a Tauri command is used only for the DSS cache's file storage, not for tiles), so one path covers both. The generation checks stay: they still discard a result that arrives while the cache is read, a cached image's `img.onload`, and progress events (the abort stops downloads, not those); the build's own generation check after the download is now unreachable in practice but costs nothing and is shared with the cached path. Tests: viewfinder-hips.test.js (on the slow-link clock, first mirror dead: abort at 5 s rejects `AbortError` not `timedOut`, no skip reported, `_mirrorIndex` unchanged, no tile asked after the abort, a second image then completes); viewfinder.test.js (second request aborts the first's signal, only the second is saved, no toast, second painted; `destroy()` aborts a third). Ran viewfinder-hips, viewfinder, conventions: 34 pass; ui-checks 51 passed, 0 failed. Stan: in the web app with DevTools Network throttling (1 Mbit/s), pick an uncached target, then another within a few seconds: in the Network tab the first target's `Npix*.jpg` requests show cancelled and stop, the second loads sooner than before; no error toast; going back to the first target later still fetches it fully (nothing was cached for the aborted one). Leaving the Viewfinder mid-download cancels the requests too.
- **#466** Learned from your nights (Opus, own worktree). Log Analysis has a new collapsed card listing the guiding median (one row for all rigs, in imaging px: `learnedGuideRms` isn't kept per rig) and each rig's AF median, with nights, in-use status, newest night and the reference figures (1.12", 109 s). Reset per row and Reset All confirm first; an open report keeps its figures until the logs are loaded again (the toast says so). Findings that quote a learned median (D8, D11) link to the card. New `astryx learned` command (Rust `Learned` variant, parse test); the `reset-learned` help now names the guiding and AF medians. Backup → restore round-trip test: Settings carries the learned figures, restore replaces them, and backup-compare sees them. Guide: Log Analysis, command line, backup, combined report. Tests: 6 in log-analysis, 1 in backup, ui-check #466; targeted tests, `cargo test --lib cli` and ui-checks (52) pass. Check in the app: open Log Analysis, press Enter on "Learned from your nights" and see your real nights; reset one rig (No, then Yes), restart, and it stays gone; click the link on a finding that quotes a learned median; compare `astryx learned` with the screen.
- **#466 follow-up 1** (Stan's option C). A second table in Learned from your nights, "The Sequence Planner's timings": Sub Gap and Dither Duration, each with nights (learned nights with a figure for it), the stored average, newest night, status (In use from the first night, else "Default (5 s)" / "Default (25 s)") and its own Reset (`LogAnalysisManager.learnedTimingRows`, `learnedSummary().timings`). Reset on a timing: `SettingsManager.removeLearnedTiming(key)` sets it to its default, nulls that figure in `learnedNights` and drops nights left with neither (so their logs teach again; a night kept for the other figure doesn't relearn this one, said in the Guide). Reset All = `resetLearnedValues()`, all four, like `astryx reset-learned`; its confirmation says so. `astryx learned` prints the timings as a second table after the reference line; cli.rs help updated. Guide: Log Analysis and Command Line. Tests: log-analysis +2 (rows at default and learned, HTML resets; timing reset keeps the other, drops empty nights), the reset test now checks Reset All clears the timings, CLI test checks the new table; ui-check #466 extended (timing rows, Default after Reset All); ui-check 466 passes. Stan: open Learned from your nights; your Sub Gap and Dither Duration should match the Sequence Planner's; Reset one (No, then Yes), then Reset All; `astryx learned` shows the second table.
- **#465** done. Annotate checkbox (`#fov-annotate`, after Crosshair) labels target-database objects in the view. Layer interface in new `fov-annotation.js`: a layer's `objectsIn(frame)` returns `{ ra, dec, label, sizeArcmin, kind, mag, names }`, frame = `{ raDeg, decDeg, tanWidthArcmin, tanHeightArcmin, angleDeg }`; `FOVAnnotation.layers()` holds only `targetDatabaseLayer` for now. In-frame test and placement use `FOVCalculations.getTargetFrameOffset` + `isInFrame` (the fov-hips gnomonic projection, as the target marker), so RA 0h and the poles need no special case; minor planets skipped (`hasFixedPosition`). Duplicates: entries naming each other in Other and within 1′ (`FOV_ANNOTATION_DUPLICATE_ARCMIN`, so close pairs that are aliases by mistake stay apart) are one circle labelled with their database designations, shortest first ("C 55 / NGC 7009"); aliases not in the database (PK, UGC…) are left out of the label. Order: current target, then above the cut-off, then size, then magnitude; cut-offs and caps in `APP_CONFIG` (see Waiting for Stan); `FOVCanvas.drawAnnotations` draws circles least important first, then names greedily, skipping one that would overlap a name already drawn (never the current target's); circles at least 3 px; names upright whatever the camera angle; colours `--fov-annotation`, `--fov-annotation-current`, `--fov-annotation-halo` in all five themes (Night red). Actual annotates the frame at its dragged-to center and camera angle; Wider annotates the whole 3× wider image, north up. Snapshot redraws through the same paths, so it includes them. Remembered in `SettingsManager.settings.fovAnnotate` (default off); the other checkboxes still reset per visit. Guide (checkbox list, Overlays table, crowding paragraph) and a tutorial callout step after Crosshair. Tests: new viewfinder-annotation.test.js (edges inside/outside, camera turned 90°, RA 0h wrap, Dec 89.9°, minor planet, duplicate merge and 4′ non-merge, cut-off growth with the frame, label and marker caps, overlap skip, theme colours, setting saved and restored through the checkbox, unticked draws none); the #407 theme test now covers the three annotation colours; the #391 init test stubs `getFovAnnotate`. Ran viewfinder*, conventions, tutorial-definitions and every test that loads index.html or the changed files: all pass (44 in the viewfinder, conventions and tutorial files); ui-checks 51 passed, 0 failed. Stan: open the Viewfinder on M 31 with a ~2° frame and tick Annotate: M 31, M 32 and M 110 circled and named, M 31 in yellow; turn the camera — circles stay on their objects, names upright; Wider shows more objects, fewer names; try a crowded field (Markarian's Chain, Abell 1656 near NGC 4874) for clutter; a Snapshot has them; switch to Night and Light; leave and come back, and restart the app — still ticked.
- **#462 step 1** minor planet positions (math, MPC fetch/cache, Object Detail). MPC `get-orb` checked with curl first: GET with a JSON body `{"desig": "4"}` (POST → 405); the answer is `[{"mpc_orb": [{KEP, COM, CAR, epoch_data {epoch MJD, timesystem TDT}, system_data {refsys Ecliptic, refframe ICRF}, designation_data, categorization, ...}], ...}, 200]`, unknown objects `mpc_orb: []`. New `astro-minor-planet.js` (Kepler solve, Earth from Standish EMB elements less the Moon's share via `getMoonPosition`, light-time, WGS84 topocentric parallax, astrometric J2000; limits in its header) and `minor-planet-orbits.js` (parser of the KEP block, one-day cache in localStorage on both platforms, offline → saved orbit with a note, none → "Changes nightly" with the reason). Desktop fetches through a new Rust command `fetch_mpc_orbit` (`ureq` 2; `cargo test minor_planets` passes); the web app can't (see Waiting for Stan). Accuracy vs JPL Horizons (Ceres, Vesta, Apophis; elements epoch 2026-06-09): ≤ 5" at the epoch, ≤ 15" six months on, ≤ 36" nine months on; the topocentric shift matches to 0.02". Object Detail: RA/Dec (JNow, like other targets), Position At (now, location time), Altitude / Azimuth, Orbit (epoch, fetched), and a note (accuracy, or the < 0.05 AU Horizons warning, or why stale/none). Tests: new `tests/minor-planet.test.js` (10, fixtures in `tests/fixtures/mpc/`), `minor-planets.test.js` updated; every test file loading a changed source passes (531 + the two minor-planet files in four zones); `just ui-checks` 52 passed. Guide (target-selection) updated. **Check in the app (desktop):** open Ceres/Vesta/Apophis in Object Detail: RA/Dec near Horizons' (or Stellarium's), alt/az sensible for the location, orbit epoch and fetched time; reopen within a day (no refetch), offline after a day (note names the saved orbit). On the web: the note says the web app can't fetch orbits. **Step 2 needs:** a decision on the web fetch (Waiting for Stan); then a shared "position at JD" source for targets (fixed RA/Dec or `getMinorPlanetPosition`) that the views call per sample — `hasFixedPosition` callers (seqplan-view, best-months, todo-view, fov-annotation, imaging-log-view, optimizer-calculations, target-search, ui-manager) and the astro-target functions taking a constant `raHours, decDeg` (scanVisibility, findNightVisibility, getHoursAboveAltitude, transit/peak) need a per-time position; orbits fetched (async) before a view calculates; the Viewfinder icon and hourly track.
- **#464** major planets and the bright dwarf planets as targets (data + math + Object Detail; the per-view "position at time" is #462 step 2). **astryx-data** branch `planets-464` (not pushed, not deployed): new `target-lists/manual/planets.csv` (Mercury to Neptune, catalogue Planet, new type `PLNET`, RA/Dec 0, Mag at brightest, size the largest apparent diameter), Pluto/Haumea/Eris/Makemake as MP 134340/136108/136199/136472 in `minor_planets.csv` (all four checked with MPC get-orb: orbits exist, epoch MJD 61200); `build.sh` merges planets.csv and keeps "Planet"; built with `--force` (the "new type PLNET" check fails on purpose): database 1796319229, 14,038 (+11, nothing else changed); docs (data decisions, format, manual README, changelog). **App:** `PLNET` in `NO_FIXED_POSITION_TYPES` (so Best Months, Optimizer, Sequence Planner, To Do times, Current Target, Viewfinder annotation leave planets out as minor planets), `APP_CONFIG.PLANET_TYPE`, `OBJECT_TYPES.PLNET` 'Planet'. New `astro-planet.js` (after astro-minor-planet.js): Standish Table 1 elements for the 7 planets, `isMajorPlanet`, `getPlanetPosition(name, jd, observer)` → `{ ra, dec, distance, errorArcmin }`; astro-minor-planet.js gains `getStandishHeliocentric` (the Earth's code, now shared) and `getAstrometricPosition(heliocentricAt, jd, observer)` (light-time, topocentric), which `getMinorPlanetPosition` now wraps. Accuracy vs Horizons: see Waiting for Stan (Jupiter 2′, Saturn 5′, rest ≤ 33"); topocentric shift matches to 0.5"; Pluto and Eris from MPC orbits within 1". Object Detail: a planet's RA/Dec (JNow), Position At, Altitude / Azimuth, note "Worked out from JPL's approximate planetary elements, good to about N′" (no fetch, so the web app shows planets too); dwarf planets go through the step-1 MPC path unchanged. Optimizer "note": the Object Detail observability note and the Guide's Source row say planets are left out (no toast: a Filter pool would show it on every run). Guide: target-selection, target-optimizer, todo-list, appendix-best-months, appendix-accuracy (rows for planets and minor planets). Tests: new `tests/planet.test.js` (6: planets vs Horizons ×3 dates within the quoted error, topocentric shift, Pluto/Eris, fixture rows shaped as the new database, Optimizer exclusion for filter and To Do, Object Detail for Mars and Saturn), fixtures `get-orb-pluto.json`/`get-orb-eris.json`; minor-planet(s) tests load astro-planet.js, and the catalogue test accepts PLNET rows so it survives the deploy. The 50 test files that load a changed source pass in four zones (537 each); conventions passes; `just ui-checks` 52 passed, 0 failed. **Stan, check:** open Mars, Jupiter, Saturn in Target Details once the database is in (web and desktop): RA/Dec and alt/az against Stellarium; Pluto/Eris on desktop (MPC orbit). **Deploying the data:** the app commit must be live first (an older app would place planets at RA 0h, Dec 0° and plan them); then in astryx-data merge `planets-464` into main, `./deploy.sh`, `just guide-stats` and paste into the Target Database appendix (Planet catalog, Planet type, Minor Planet 17), commit and push astryx.
- **#464 follow-up 1** (Stan: Jupiter and Saturn to about 1′). Over 1980-2060 against Horizons (401 dates each, every 73 days), JPL's Table 1 elements are worse than the three test dates showed: Jupiter up to 608" (10′), Saturn 996" (17′). Schlyter's dozen terms on top of them: Jupiter 597" max (no gain), Saturn 1604" (worse); his terms correct his own elements, and JPL's fitted rates already absorb part of the great inequality. So Jupiter and Saturn now use VSOP87B (IMCCE files VSOP87B.jup/.sat), shortened to terms with A·0.1^n > 1e-5 rad (L, B) or 1e-4 AU (R): 58 terms Jupiter, 89 Saturn, in `PLANET_VSOP87` in astro-planet.js, `getVsop87Heliocentric`; worst 13.9" and 13.8" over 1980-2060 (full series 3.5"/2.4", the rest is the Earth from Table 1). The other five planets unchanged (Standish). `PLANET_HELIOCENTRIC` maps each planet to its source; `isMajorPlanet` checks it; Jupiter/Saturn rows removed from `PLANET_ELEMENTS`. `PLANET_ERROR_ARCMIN` Jupiter 3 → 1, Saturn 5 → 1. Object Detail note: "Worked out from published planetary theory (JPL's approximate elements; VSOP87 for Jupiter and Saturn), good to about 1′." Guide: Accuracy appendix, Finding Targets. Tests: planet.test.js +1 (new fixture tests/fixtures/horizons/jupiter-saturn-1980-2060.json, all 802 within 15"), Saturn note now 1′. Also fixed dropdown-close.test.js for #444 follow-up 1 (it loads dropdown.js now). `just test-js` passes in all four time zones; ui-check 444 passes (no ui-check for 464/465). Stan: Object Detail on Jupiter and Saturn: RA/Dec should match Stellarium or SkySafari to within a few arcseconds of the shown precision; the note says 1′.
- **#464 follow-up 2** (Stan: having to clear Min Size and Limiting Mag to see the planets). `TargetFilter.applyFilters`: a target without a fixed position (planets, minor planets; `hasFixedPosition`) passes Min Size and Limiting Mag. Guide: Finding Targets, the filter notes. Test: target-aliases.test.js +1. Stan: Reset, tick only Planet and Minor Planet under Catalog, leave Min Size and Limiting Mag at their defaults: all seven planets and the 17 minor planets listed; a galaxy catalog still obeys both limits.
- **#462 step 2** (with #464's planets) position at each time, part 1: shared math + Daily Visibility, Yearly Observability, To Do List, Viewfinder, Current Target. **Math:** every astro function taking `raHours, decDeg` also takes a moving target as `raHours` = a track `jd => { ra, dec, ... }`, `decDeg` = null (`positionAt` in astro-core; getAltitude/getAltAz, scanVisibility, findTargetTransit (iterates `TRACK_TRANSIT_ITERATIONS`), getPeakAltitude, getHoursAboveAltitude, the Moon separation functions). Fixed targets take the old code paths unchanged: all snapshot/reference/consistency/performance tests pass untouched. `getTargetPosition(target, observer, orbit)` in astro-target gives `{ra, dec}` / a topocentric track / null (minor planet, no orbit). Tracks (`getPlanetTrack`, `getMinorPlanetTrack`, via `getAstrometricTrack` in astro-minor-planet) interpolate hourly geocentric vectors and add the site's parallax exactly: max 0.15" from the full position (Mercury), 0.01" for minor planets; inside `MINOR_PLANET_CLOSE_APPROACH_AU` each position is worked out in full. Yearly for Mars 2.3 s vs 1.1 s for a fixed target (6.8 s before the tracks). **Orbits:** `MinorPlanetOrbits.positionOf` (saved orbit, any age) and `refresh(targets)` (fetches missing/day-old ones, retries a failure after `MINOR_PLANET_ORBIT_RETRY_MS`; the view recalculates when a fetch was made), `noPositionText` ("Fetching the orbit…" / "No orbit: <reason>"), `closeApproachNote`. Web: the fetch fails as in step 1, so minor planets show the reason and no position; planets work on both. **Views:** Daily Visibility (curve, rise/set, separation, close-approach note on the target card; no-orbit message in place of the chart), Yearly Observability (per night; no-orbit text in the subtitle), To Do List (times and altitude sparkline; no orbit → Not Observable with the reason), Viewfinder (placed now during tonight's darkness, else mid-night; ringed-dot icon; hourly track dots with first/last times; "Position:" row on the card), Current Target and pinned targets no longer refuse planets/minor planets. Object Detail's observability note names the views that place it. **Left for later (part 2):** Sequence Planner (pinned filter in seqplan-view.js:76 and seqplan-calculations/optimizer/timeline), Best Months (still stores nothing for them; see Waiting for Stan), Object Detail's observability charts, Imaging Log's Moon separation (imaging-log-view.js:922), Target Optimizer (stays excluded by decision). Best Months cached values for fixed targets are unaffected (no recalculation needed). Tests: new tests/moving-targets.test.js (getTargetPosition fixed/planet/minor planet/no orbit; Daily Visibility rise/set/peak, Yearly nightly peaks and Viewfinder placement for Mars and Ceres against getPlanetPosition/getMinorPlanetPosition; a fixed target's Yearly unchanged), minor-planets.test.js updated (Current Target, To Do with Mars). 24 affected test files + conventions: 379 pass; `just ui-checks` 52 pass. **Stan, check in the desktop app:** select Ceres (or Vesta) and Mars in Target Selection → Daily Visibility shows a curve and rise/set (Ceres shows "Fetching the orbit…" briefly the first time); Yearly Observability draws a year; the To Do List (Rise Time sort and chart) times them; the Viewfinder shows the ringed dot with hourly dots through the night and the time on the card. In the web app Ceres should say why it has no position; Mars should work.
- **#462 step 2, part 2**: Sequence Planner, Object Detail, Imaging Log. **Sequence Planner:** pinned planets and minor planets are no longer filtered out; `loadPinnedTargets` keeps the catalogue record as `body` on each planning target (null for fixed ones), and `SeqPlanView._placeTargets(session)` (called by generatePlan and Reset & Optimize) passes copies with `MinorPlanetOrbits.positionOf` for the plan's location, so a moving target's `ra` is its track and seqplan-calculations/optimizer/timeline (isVisibleAt, findTargetRise/Set, findTargetTransit, getAltAz, getAltitude, all track-aware since part 1) needed no change. A minor planet with no orbit is left out with "Left out of the plan, no position: MP 1 (Fetching the orbit…)" / "(No orbit: <reason>)"; the plan is made again when a fetch is done (only while the planner is the current view). **Object Detail:** there are no observability charts in Object Detail, so I read this as its Observability section: for a moving target it now shows tonight's peak altitude and time (darkest window, getPeakAltitude) and the longest stretch above the global Min Altitude and horizon in darkness (getNightSamples/getHoursAboveAltitude, as the To Do List), plus the close-approach note; no orbit shows "Fetching the orbit…"/"No orbit: …", and the section is redrawn when the fetch ends. Best Month stays out (Waiting for Stan). The note now reads "every view but Best Months and the Optimizer places it". **Imaging Log:** Calculate Moon Data awaits the orbit refresh, then takes the Angle from Moon with the target's position (a track for moving targets); no orbit leaves the field and toasts the reason. Fixed targets take the same calls with their own ra/dec: no snapshot moved. Guide: sequence-planner, target-selection, imaging-log. Tests: moving-targets.test.js +3 (Sequence Planner: Mars, Ceres and M 42 all planned on 2026-12-02 at 20°, each moving target up through its turn and transiting when the full position does, MP 99 left out with the reason; Object Detail peak vs exact; Imaging Log angle for Mars/Ceres vs the exact positions and M 42 as before); minor-planets.test.js (pinned Ceres kept with its body; Object Detail no-orbit text); view-state.test.js loads the three orbit files. 17 affected files + conventions in four zones: pass; `just ui-checks`: 52 passed, 0 failed. **Stan, check in the desktop app:** pin Mars and Ceres with a few fixed targets, open the Sequence Planner: both get turns and timeline curves (Ceres may be left out with "Fetching the orbit…" for a moment, then the plan redraws); Object Detail for Mars shows Tonight's Peak and Above N°; an Imaging Log project on Mars or Ceres fills Angle from Moon.
- **#465 follow-up** (Stan's first look): (1) Snapshot caption missing: not from Annotate but from #433's full-size redraw, which leaves the view's scale on the snapshot's context, so the caption was drawn ~2× and below the image; `drawSnapshotCaption` now resets the transform first (unit test: the caption box lies inside the snapshot after a scaled redraw; the #343 UI check compared only the caption's text). (2) More names: the size/brightness cut-off now orders names instead of withholding them; the first 25 after the current target are named. `FOVCanvas.drawAnnotations` tries eight places around each circle (right, left, above, below, corners) and takes the first in the view that covers no name already drawn and no other circle's outline; with none, the name is left out (the current target's goes beside its center). Tests updated in viewfinder-annotation.test.js. Stan: Snapshot shows its caption again (Actual and Wider); M 31 in Wider names the small galaxies around it without names crossing circles or each other; a crowded field (Markarian's Chain) stays readable.
- **#465 follow-up 2** (Stan): every database object in the view circled (the 300-marker cap `FOV_ANNOTATION_MAX_MARKERS` removed) and up to 50 names (`FOV_ANNOTATION_MAX_LABELS` 25 → 50). Stan wonders about Annotate's settings (name limit, cut-offs) in the Viewfinder UI: not done, his to decide after trying 50. Stan: M 31 in Wider, and a dense field (Virgo, Markarian's Chain) in Wider: all circles present, names readable, drawing still quick when turning or dragging.
- **#465 follow-up 3** (Stan, 2026-12-03): Annotate's numbers are the user's, not config. Ticking Annotate shows, indented under it, "N targets in view", **Circle** and **Name** dropdowns (1 = the current target, ¼, ½, ¾ of the total, All; rounded, each count once; Name offers no more than Circle, and lowering Circle lowers Name) and **Copy visible targets** (the circled labels, one a line, plain text). The pick is remembered as a step 0–`FOV_ANNOTATION_STEPS` (`SettingsManager` `fovAnnotateCircleStep` / `fovAnnotateNameStep`, both All by default), since the total changes with every frame. The size/brightness cut-offs and `FOV_ANNOTATION_MAX_LABELS` are gone: order is current target, size, brightness. Step logic (`countAt`, `choices`, `choose`) is in `FOVAnnotation`, free of the Viewfinder, for Stan's planned plate-solved image annotation and online-catalog layers. Densest regions in the database (1° square): Coma Cluster 53, then LMC, Pisces, Hercules, Perseus; Markarian's Chain 21.
