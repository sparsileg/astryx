/**
 * data-manager.js
 * Manages locations, target database, and pinned targets
 */

const DataManager = {
    locations: {},
    targetDatabase: [],
    // From the target database's targets-meta.json (Issue #477): its
    // catalogues' prefixes and ranks, and its targets' former names
    _catalogueByPrefix: new Map(),
    _catalogueRank: new Map(),
    _targetNames: { database: null, names: null },
    _compactNames: { database: null, targets: null },
    _renamedTo: new Map(),
    _formerNames: new Map(),
    _diameters: {},
    pinnedTargets: [],
    // Imaging notes (Issue #530): Astryx's, by designation, from the file
    // that comes with the target database; the user's own, as stored; and
    // both by the object they are about (twinKey), for every twin to find them
    _astryxNotes: {},
    targetNotes: [],
    _astryxNoteByObject: new Map(),
    _myNotesByObject: new Map(),
    telescopes: {},
    sensors: {},
    filters: {},

    /**
     * Initialize - load all data from IndexedDB
     */
    async init() {
        try {
            await this.loadLocations();
            await this.loadTargets();
            await this.loadPinnedTargets();
            await this.loadTargetNotes();
            await this.loadTelescopes();
            await this.loadSensors();
            await this.loadFilters();
            console.log('DataManager initialized successfully');
            return true;
        } catch (error) {
            console.error('Error initializing DataManager:', error);
            return false;
        }
    },

// ============================================================================
    // Locations
    // ============================================================================

    /**
     * Sort a horizon array by azimuth ascending. Single source of truth for
     * horizon ordering (Issue #206) — getHorizonElevationAtAzimuth relies on
     * this invariant and does not sort internally.
     */
    sortHorizonByAzimuth(horizon) {
        return [...horizon].sort((a, b) => a.azimuth - b.azimuth);
    },

    /**
     * Check whether a horizon array is already sorted by azimuth, so the
     * startup migration can skip writing back locations that don't need it
     * (Issue #206).
     */
    isHorizonSorted(horizon) {
        for (let i = 1; i < horizon.length; i++) {
            if (horizon[i].azimuth < horizon[i - 1].azimuth) return false;
        }
        return true;
    },

    /**
     * Load all locations from IndexedDB
     */
    async loadLocations() {
        const locationArray = await DBManager.getAll(APP_CONFIG.STORES.LOCATIONS);
        this.locations = {};
        locationArray.forEach(loc => {
            this.locations[loc.name] = {
                latitude: loc.latitude,
                longitude: loc.longitude,
                elevation: loc.elevation,
                timezone: loc.timezone,
                timeZone: loc.timeZone ?? null,
                bortle: loc.bortle,
                horizon: loc.horizon || APP_CONFIG.NOTIONAL_HORIZON
            };
        });

        // One-time migration: locations saved before time zones were stored
        // take this computer's zone when its standard offset matches theirs.
        // Others are left for the user to set; until then they get no DST.
        const computerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const computerOffset = TimeUtils.standardOffsetHours(computerZone);
        for (const name of Object.keys(this.locations)) {
            const location = this.locations[name];
            if (location.timeZone === null && location.timezone === computerOffset) {
                location.timeZone = computerZone;
                await DBManager.put(APP_CONFIG.STORES.LOCATIONS, { name, ...location });
            }
        }

        // The stored standard offset is a snapshot from the last save; a
        // zone can change its own since (Asia/Almaty, +6 to +5 in 2024).
        // Work it out again from the zone, and save it when it moved, so
        // every time and the Manage Locations list use the current one
        // (Issue #366)
        for (const name of Object.keys(this.locations)) {
            const location = this.locations[name];
            if (!location.timeZone || !TimeUtils.isValidTimeZone(location.timeZone)) continue;
            const timezone = TimeUtils.standardOffsetHours(location.timeZone);
            if (timezone !== location.timezone) {
                Log.debug(`Location "${name}": standard offset ${location.timezone} is now ${timezone} (Issue #366)`);
                location.timezone = timezone;
                await DBManager.put(APP_CONFIG.STORES.LOCATIONS, { name, ...location });
            }
        }

        // One-time migration guard: fix any horizon that predates the
        // sorted-on-save invariant (Issue #206). Check-then-write so an
        // already-sorted fleet of locations costs zero DB writes.
        for (const name of Object.keys(this.locations)) {
            const horizon = this.locations[name].horizon;
            if (!this.isHorizonSorted(horizon)) {
                Log.debug(`Sorting out-of-order horizon for location "${name}" (Issue #206 migration)`);
                this.locations[name].horizon = this.sortHorizonByAzimuth(horizon);
                await DBManager.put(APP_CONFIG.STORES.LOCATIONS, {
                    name: name,
                    ...this.locations[name]
                });
            }
        }
    },

    /**
     * Get all locations
     */
    getLocations() {
        return this.locations;
    },

    /**
     * Get a specific location
     */
    getLocation(name) {
        return this.locations[name];
    },

    /**
     * The name in records (keyed by name) that matches name, ignoring case
     * and surrounding spaces, or undefined, so a save never silently
     * replaces a record (Issue #326)
     */
    existingName(records, name) {
        const wanted = name.trim().toLowerCase();
        return Object.keys(records).find(key => key.trim().toLowerCase() === wanted);
    },

    /**
     * Save a location
     */
    async saveLocation(name, location) {
        // Ensure horizon exists, initialize with notional if not provided
        if (!location.horizon) {
            location.horizon = APP_CONFIG.NOTIONAL_HORIZON;
        }

        // Guarantee sorted-by-azimuth invariant on every save (Issue #206)
        location.horizon = this.sortHorizonByAzimuth(location.horizon);

        // The standard offset follows from the time zone
        if (location.timeZone) {
            location.timezone = TimeUtils.standardOffsetHours(location.timeZone);
        }

        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.put(APP_CONFIG.STORES.LOCATIONS, {
            name: name,
            ...location
        });
        this.locations[name] = location;
    },

    /**
     * Target fields holding one value per location, keyed by location name
     */
    PER_LOCATION_FIELDS: ['bestMonth', 'peakAltitude', 'visibilityStart', 'visibilityEnd'],

    /**
     * Delete a location. Its Best Months data is removed from the targets
     * first, in one bulk write, so a failure leaves the location in place
     * (Issue #316). Memory changes only once the write has succeeded
     * (Issue #349).
     */
    async deleteLocation(name) {
        await this.cleanupLocationDataFromTargets(name);
        await DBManager.delete(APP_CONFIG.STORES.LOCATIONS, name);
        delete this.locations[name];
    },

    /**
     * Remove a location's per-location data from every target that has it.
     * Memory changes only once the write has succeeded (Issue #316).
     */
    async cleanupLocationDataFromTargets(locationName) {
        const holds = target => this.PER_LOCATION_FIELDS.some(field =>
            target[field] && typeof target[field] === 'object' && target[field][locationName] !== undefined);
        const changed = this.targetDatabase.filter(holds);
        if (changed.length === 0) return;

        const cleaned = changed.map(target => {
            const copy = { ...target };
            for (const field of this.PER_LOCATION_FIELDS) {
                if (copy[field] && typeof copy[field] === 'object') {
                    const { [locationName]: _removed, ...rest } = copy[field];
                    copy[field] = rest;
                }
            }
            return copy;
        });
        await this.bulkUpdateTargets(cleaned);

        changed.forEach((target, i) => {
            for (const field of this.PER_LOCATION_FIELDS) target[field] = cleaned[i][field];
        });
    },

    /**
     * Remove per-location values held for a location that no longer exists:
     * a restore that replaces the locations drops some without running
     * deleteLocation's cleanup (Issue #354). Run once at startup, after
     * the locations and targets are loaded.
     */
    async pruneDroppedLocations() {
        const dropped = new Set();
        for (const target of this.targetDatabase) {
            for (const field of this.PER_LOCATION_FIELDS) {
                const values = target[field];
                if (!values || typeof values !== 'object') continue;
                for (const name of Object.keys(values)) {
                    if (!this.locations[name]) dropped.add(name);
                }
            }
        }
        for (const name of dropped) {
            await this.cleanupLocationDataFromTargets(name);
        }
        await SettingsManager.forgetBestMonthsExcept(Object.keys(this.locations));
    },

    // ============================================================================
    // Target Database
    // ============================================================================

    /**
     * Load all targets from IndexedDB
     */
    async loadTargets() {
        this.targetDatabase = await DBManager.getAll(APP_CONFIG.STORES.TARGETS);

        // In Tauri, if targets table is empty, force a fresh load from CSV
        // regardless of stored target version. This handles the case where
        // a userdata restore sets target-version but targets aren't in SQLite.
        if (typeof window.__TAURI__ !== 'undefined' && this.targetDatabase.length === 0) {
            const meta = await this.fetchTargetMeta();
            // Loading reads the targets again, catalogue table included
            if (meta && await this.fetchAndLoadTargets(meta)) return;
        }
        await this.loadTargetMeta();
    },

    /**
     * The catalogue table and renames saved with the stored targets (Issue
     * #477). One saved for another version (targets restored from a backup),
     * or none (targets loaded before they came with them), is replaced from
     * the targets-meta.json of the stored version; when no source has that
     * version, the bundled one's is used without saving it. One without its
     * version's notes (Issue #530), or saved before the diameters (Issue
     * #548), is replaced the same way, and stays in use when it can't be.
     */
    async loadTargetMeta() {
        const version = await this.getTargetVersion();
        const record = await DBManager.get(APP_CONFIG.STORES.SETTINGS, 'target-meta');
        const saved = record?.value.version === version ? record.value : null;
        if (saved?.notesVersion === version && saved.diameters) {
            this.setTargetMeta(saved);
            return;
        }
        const offers = (await Promise.all(this.targetSources()
            .map(async ({ base, remote }) => ({ base, meta: await this.fetchTargetMeta(base, remote) }))))
            .filter(({ meta }) => this.hasCatalogueTable(meta));
        const matching = offers.find(({ meta }) => String(meta.version) === version);
        if (matching) {
            const value = await this.storedTargetMeta(matching.meta, matching.base);
            await DBManager.put(APP_CONFIG.STORES.SETTINGS, { id: 'target-meta', value });
            this.setTargetMeta(value);
        } else if (saved) {
            this.setTargetMeta(saved);
        } else if (offers.length > 0) {
            this.setTargetMeta(await this.storedTargetMeta(offers[0].meta, offers[0].base));
        } else {
            this.setTargetMeta({ catalogues: [], renames: {} });
        }
    },

    /** False for a targets-meta.json from before the catalogue table, which has catalogue counts instead */
    hasCatalogueTable(meta) {
        return Array.isArray(meta?.catalogues);
    },

    /**
     * What is kept of a targets-meta.json with its targets, and the notes
     * from the file it names. When those can't be read, the notes stored
     * now stay, under their own notesVersion, and loadTargetMeta tries again
     * at the next start.
     */
    async storedTargetMeta(meta, base) {
        const version = String(meta.version);
        const kept = { version, catalogues: meta.catalogues, renames: meta.renames ?? {}, diameters: meta.diameters ?? {} };
        const notes = await this.fetchAstryxNotes(meta, base);
        if (notes) return { ...kept, notes, notesVersion: version };
        const stored = (await DBManager.get(APP_CONFIG.STORES.SETTINGS, 'target-meta'))?.value;
        return { ...kept, notes: stored?.notes ?? {}, notesVersion: stored?.notesVersion ?? null };
    },

    setTargetMeta({ catalogues, renames, diameters = {}, notes = {} }) {
        this._catalogueByPrefix = new Map(catalogues.flatMap(c => c.prefixes.map(prefix => [prefix, c.name])));
        this._catalogueRank = new Map(catalogues.filter(c => c.rank !== null).map(c => [c.name, c.rank]));
        this._renamedTo = new Map(Object.entries(renames));
        this._formerNames = new Map();
        for (const [old, name] of this._renamedTo) {
            this._formerNames.set(name, [...(this._formerNames.get(name) ?? []), old]);
        }
        this._diameters = diameters;
        this._astryxNotes = notes;
        this.indexTargetNotes();
    },

    /** A planet's or minor planet's diameter in km, or null when it isn't known (Issue #548) */
    diameterOf(target) {
        return this._diameters[target.object] ?? null;
    },

    /**
     * A target's name in this target database, for a name saved under an
     * earlier one (Issue #477); any other name is returned as it is
     */
    currentTargetName(name) {
        return this._renamedTo.get(name) ?? name;
    },

    /** Names the target had in earlier target databases (Issue #477) */
    formerNames(target) {
        return this._formerNames.get(target.object) ?? [];
    },

    /**
     * The same for every target that is one object under several names (M 1,
     * NGC 1952, Sh 2-244): its group from the target database, or its own
     * name when it has no twin (Issue #477)
     */
    twinKey(target) {
        return target.group ?? target.object;
    },

    /** The catalogue a designation prefix (M, Sh, NGC) belongs to, or '' */
    catalogueForPrefix(prefix) {
        return this._catalogueByPrefix.get(prefix) ?? '';
    },

    /**
     * Which of several twins the filter shows: the lowest rank. A catalogue
     * without one ranks last (Issues #54, #424)
     */
    catalogueRank(catalogue) {
        return this._catalogueRank.get(catalogue) ?? Infinity;
    },

    /**
     * Bulk update targets in storage.
     * Callers are responsible for batching if needed.
     * @param {Array} targets - Array of target objects to write
     */
    async bulkUpdateTargets(targets) {
        await DBManager.putBulk(APP_CONFIG.STORES.TARGETS, targets);
    },

    /**
     * Get all targets
     */
    getTargets() {
        return this.targetDatabase;
    },

    /**
     * How a search query matches: `matches(text)` for lower-case text
     * containing it, and `isCatalogueQuery` when it is a designation
     * (M 31, Sh 2-248), which matches names only, skipping the other field,
     * so it doesn't return unrelated objects that merely reference it; its
     * twins come with it instead, so IC 443 and Sh 2-248 list the same
     * targets (Issue #478)
     */
    queryMatcher(query) {
        const lowerQuery = query.toLowerCase().trim();

        // Catalogue + number without a space ("m31", "ngc7000") also matches the spaced form ("m 31")
        const match = lowerQuery.match(/^([a-z]+)(\d+(?:[-.]\d+)*)$/);
        const spacedQuery = match ? `${match[1]} ${match[2]}` : null;

        return {
            isCatalogueQuery: !!match || /^[a-z]+\s+\d+(?:[-.]\d+)*$/.test(lowerQuery),
            matches: text => text.includes(lowerQuery) || (spacedQuery !== null && text.includes(spacedQuery)),
            matchesWhole: text => text === lowerQuery || text === spacedQuery
        };
    },

    /**
     * The search query's matches among a target's other designations: part
     * of a name for a word ("lbn"), the whole name for a designation
     * ("IC 443"), so "M 1" doesn't pick out M 101 (Issue #488)
     */
    matchingOtherNames(target, query) {
        const { isCatalogueQuery, matches, matchesWhole } = this.queryMatcher(query);
        const test = isCatalogueQuery ? matchesWhole : matches;
        return new Set(this.otherNames(target).filter(name => test(name.toLowerCase())));
    },

    /** A target's other designations, from its other field, in order */
    otherNames(target) {
        return (target.other ?? '').split(',').map(name => name.trim()).filter(Boolean);
    },

    /**
     * The name a designation search found only in the target's other
     * field, one no target has as its own (UGC 3918, in C 7's), or
     * undefined: the result row is headed by it (Issue #490)
     */
    otherOnlyName(target, query) {
        const { isCatalogueQuery, matchesWhole } = this.queryMatcher(query);
        return isCatalogueQuery ? this.otherOnlyMatch(target, matchesWhole) : undefined;
    },

    otherOnlyMatch(target, matchesWhole) {
        return this.otherNames(target).find(name => matchesWhole(name.toLowerCase()) && !this.isTargetName(name));
    },

    /** Whether a target has this name as its own, any case (Issue #490) */
    isTargetName(name) {
        if (this._targetNames.database !== this.targetDatabase) {
            this._targetNames = { database: this.targetDatabase, names: new Set(this.targetDatabase.map(t => t.object.toLowerCase())) };
        }
        return this._targetNames.names.has(name.toLowerCase());
    },

    /**
     * Search targets by query, in catalogue order, stopping at `limit` matches
     */
    searchTargets(query, limit = Infinity) {
        const { isCatalogueQuery, matches, matchesWhole } = this.queryMatcher(query);
        const nameMatches = target => matches(target.object.toLowerCase()) ||
            (target.common && matches(target.common.toLowerCase()));

        let found;
        if (isCatalogueQuery) {
            // A designation matches names, and whole names in other fields
            // that no target has as its own (Issue #490), with their twins
            const direct = target => nameMatches(target) || this.otherOnlyMatch(target, matchesWhole) !== undefined;
            const groups = new Set(this.targetDatabase.filter(t => t.group && direct(t)).map(t => t.group));
            found = target => direct(target) || groups.has(target.group);
        } else {
            found = target => nameMatches(target) || (target.other && matches(target.other.toLowerCase()));
        }

        // Issue #314: one pass, no de-duplication (object is the primary key in both backends)
        const results = [];
        for (const target of this.targetDatabase) {
            if (found(target)) {
                results.push(target);
                if (results.length >= limit) break;
            }
        }
        return results;
    },

    /**
     * Get a specific target by object name, or by a name it had in an
     * earlier target database, so data saved under that name still finds it
     * (Issue #477)
     */
    getTarget(objectName) {
        const name = this.currentTargetName(objectName);
        return this.targetDatabase.find(t => t.object === name);
    },

    /** A name as searches compare it: lower case, without its spaces ("M 100" is "m100", Issue #551) */
    compactName(name) {
        return name.toLowerCase().replace(/\s+/g, '');
    },

    /**
     * The target a whole designation names, in any case and with or without
     * its spaces: a target's own name, one it had in an earlier target
     * database, or one that is only in a target's Other field (Issue #553)
     * @returns {Object|undefined}
     */
    findByDesignation(name) {
        const exact = this.getTarget(name);
        if (exact) return exact;
        if (this._compactNames.database !== this.targetDatabase) {
            const targets = new Map();
            const add = (designation, target) => {
                const key = this.compactName(designation);
                if (!targets.has(key)) targets.set(key, target);
            };
            // A target's own name comes before another's use of it in Other
            for (const target of this.targetDatabase) add(target.object, target);
            for (const target of this.targetDatabase) this.formerNames(target).forEach(former => add(former, target));
            for (const target of this.targetDatabase) this.otherNames(target).forEach(other => add(other, target));
            this._compactNames = { database: this.targetDatabase, targets };
        }
        return this._compactNames.targets.get(this.compactName(name));
    },

    async getTargetVersion() {
        const record = await DBManager.get(APP_CONFIG.STORES.SETTINGS, 'target-version');
        return record ? record.value : null;
    },

    async setTargetVersion(version) {
        await DBManager.put(APP_CONFIG.STORES.SETTINGS, {
            id: 'target-version',
            value: version
        });
    },

    /** The target database bundled with the app */
    bundledTargetSource() {
        return { base: APP_CONFIG.TARGET_DATA_PATH, remote: false };
    },

    /** The web app's target database on astryx.tools (Issue #344) */
    remoteTargetSource() {
        return { base: APP_CONFIG.TARGET_REMOTE_DATA_URL, remote: true };
    },

    /**
     * Desktop also looks for a newer target database on astryx.tools, so one
     * reaches it without an app release. The web app's bundled copy is that
     * one already (Issue #344).
     */
    remoteTargetsEnabled() {
        return typeof window.__TAURI__ !== 'undefined';
    },

    /** Every place a target database can come from */
    targetSources() {
        return this.remoteTargetsEnabled()
            ? [this.bundledTargetSource(), this.remoteTargetSource()]
            : [this.bundledTargetSource()];
    },

    /**
     * The newest target database the sources offer, as {base, remote, meta},
     * or null when none of them answered
     */
    async fetchNewestTargetMeta(sources) {
        let newest = null;
        for (const source of sources) {
            const meta = await this.fetchTargetMeta(source.base, source.remote);
            if (meta && (!newest || Number(meta.version) > Number(newest.meta.version))) {
                newest = { ...source, meta };
            }
        }
        return newest;
    },

    /** True when meta describes a newer target database than the stored one */
    async isNewerThanStored(meta) {
        const storedVersion = await this.getTargetVersion();
        return !storedVersion || Number(meta.version) > Number(storedVersion);
    },

    /**
     * Fetch with a time limit, so an unreachable server can't hold up startup
     * (Issue #344)
     */
    async _fetchWithTimeout(url, timeoutMs, options = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...options, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    },

    /**
     * Download a target database and replace the stored one. Nothing is
     * written unless the whole file parsed cleanly and holds the number of
     * targets meta says (Issue #344).
     */
    async fetchAndLoadTargets(meta, base = APP_CONFIG.TARGET_DATA_PATH) {
        try {
            const response = await this._fetchWithTimeout(base + meta.filename, APP_CONFIG.TARGET_DOWNLOAD_TIMEOUT_MS);
            if (!response.ok) {
                console.warn('Target CSV file not found or unavailable');
                return false;
            }
            const text = await response.text();
            const parsed = CSVUtils.parseTargetCSV(text);

            if (parsed.errors.length > 0) {
                console.warn('Target CSV parse errors, database not loaded:', parsed.errors);
                return false;
            }

            if (parsed.targets.length !== meta.count) {
                console.warn(`Target CSV holds ${parsed.targets.length} targets, expected ${meta.count}; database not loaded`);
                return false;
            }

            // A meta from before the catalogue table (Issue #477) leaves it
            // to loadTargetMeta
            const stored = this.hasCatalogueTable(meta) ? await this.storedTargetMeta(meta, base) : null;
            await DBManager.replaceTargets(parsed.targets, String(meta.version), stored);
            await this.loadTargets();
            Log.debug(`Target database loaded: ${parsed.targets.length} targets (version ${meta.version})`);
            return true;
        } catch (error) {
            console.warn('Failed to fetch and load targets:', error.message);
            return false;
        }
    },

    /**
     * A target database's targets-meta.json, or null when it can't be read
     * or is in a format this version doesn't know. A remote one that can't
     * be reached is expected (offline), so it's only a debug message.
     */
    async fetchTargetMeta(base = APP_CONFIG.TARGET_DATA_PATH, remote = false) {
        const warn = remote ? Log.debug : console.warn;
        try {
            const response = await this._fetchWithTimeout(base + 'targets-meta.json?v=' + Date.now(),
                APP_CONFIG.TARGET_META_TIMEOUT_MS, { cache: 'no-store' });
            if (!response.ok) {
                warn(`targets-meta.json not found or unavailable at ${base}`);
                return null;
            }
            const meta = await response.json();
            // Files from before the format field are format 1
            if ((meta.format ?? 1) !== APP_CONFIG.TARGET_DATA_FORMAT) {
                warn(`targets-meta.json at ${base} is format ${meta.format}; this version reads ${APP_CONFIG.TARGET_DATA_FORMAT}`);
                return null;
            }
            return meta;
        } catch (error) {
            warn(`Failed to fetch targets-meta.json from ${base}:`, error.message);
            return null;
        }
    },

    /**
     * Astryx's imaging notes for a target database, { designation: text },
     * from the file its targets-meta.json names (Issue #530); none when it
     * names no file, null when the file can't be read
     */
    async fetchAstryxNotes(meta, base) {
        if (!meta.notesFilename) return {};
        try {
            const response = await this._fetchWithTimeout(base + meta.notesFilename, APP_CONFIG.TARGET_META_TIMEOUT_MS);
            if (!response.ok) {
                console.warn(`${meta.notesFilename} not found or unavailable at ${base}`);
                return null;
            }
            return await response.json();
        } catch (error) {
            console.warn(`Failed to fetch ${meta.notesFilename} from ${base}:`, error.message);
            return null;
        }
    },

    // ============================================================================
    // Imaging Notes (Issue #530)
    // ============================================================================

    /**
     * Load the user's own notes: { designation, text, changed }, changed an
     * ISO date. Each is kept under the designation it was written for, not
     * the object's group, which a later target database can change.
     */
    async loadTargetNotes() {
        this.targetNotes = await DBManager.getAll(APP_CONFIG.STORES.TARGET_NOTES);
        this.indexTargetNotes();
    },

    /**
     * Find each note's object in this target database. A note whose target
     * isn't in it is kept but shown nowhere.
     */
    indexTargetNotes() {
        this._astryxNoteByObject = new Map();
        for (const [designation, text] of Object.entries(this._astryxNotes)) {
            const target = this.getTarget(designation);
            if (target) this._astryxNoteByObject.set(this.twinKey(target), { designation: target.object, text });
        }
        this._myNotesByObject = new Map();
        for (const note of this.targetNotes) {
            const target = this.getTarget(note.designation);
            if (!target) continue;
            const key = this.twinKey(target);
            this._myNotesByObject.set(key, [...(this._myNotesByObject.get(key) ?? []), note]);
        }
    },

    /** Astryx's note on a target or its twin, { designation, text }, or null */
    getAstryxNote(target) {
        return this._astryxNoteByObject.get(this.twinKey(target)) ?? null;
    },

    /**
     * The user's own notes on a target or its twins: normally one at most,
     * more when a target database joined objects that each had one
     */
    getMyNotes(target) {
        return this._myNotesByObject.get(this.twinKey(target)) ?? [];
    },

    /**
     * Save the user's note under a designation; an empty one is deleted
     */
    async saveMyNote(designation, text) {
        const trimmed = text.trim();
        const others = this.targetNotes.filter(note => note.designation !== designation);
        if (trimmed === '') {
            await DBManager.delete(APP_CONFIG.STORES.TARGET_NOTES, designation);
            this.targetNotes = others;
        } else {
            const note = { designation, text: trimmed, changed: new Date().toISOString() };
            await DBManager.put(APP_CONFIG.STORES.TARGET_NOTES, note);
            this.targetNotes = [...others, note];
        }
        this.indexTargetNotes();
    },

    // ============================================================================
    // Pinned Targets
    // ============================================================================

    /**
     * Load pinned targets from IndexedDB
     */
    async loadPinnedTargets() {
        this.pinnedTargets = await DBManager.getAll(APP_CONFIG.STORES.PINNED_TARGETS);
    },

    /**
     * Get all pinned targets
     */
    getPinnedTargets() {
        return this.pinnedTargets;
    },

    /**
     * The fields a pin keeps for a catalogue target: its name and position,
     * never a copy of the whole record (Issue #332)
     */
    pinnedRecord(target) {
        return { name: target.object, ra: target.ra, dec: target.dec, common: target.common ?? '' };
    },

    /**
     * Pin a target
     */
    async pinTarget(target) {
        // Check if already pinned
        const existing = this.pinnedTargets.find(t => t.name === target.name);
        if (existing) {
            return false;
        }

        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.put(APP_CONFIG.STORES.PINNED_TARGETS, target);
        this.pinnedTargets.push(target);
        document.dispatchEvent(new CustomEvent('pinned-targets-updated'));
        return true;
    },

    /**
     * Unpin a target
     */
    async unpinTarget(name) {
        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.delete(APP_CONFIG.STORES.PINNED_TARGETS, name);
        await this.loadPinnedTargets();
        document.dispatchEvent(new CustomEvent('pinned-targets-updated'));
        return true;
    },

    // ============================================================================
    // Telescopes
    // ============================================================================

    /**
     * Load all telescopes from IndexedDB
     */
    async loadTelescopes() {
        const telescopeArray = await DBManager.getAll(APP_CONFIG.STORES.TELESCOPES);
        this.telescopes = {};
        telescopeArray.forEach(({ name, ...telescope }) => {
            this.telescopes[name] = telescope;
        });
    },

    /**
     * Get all telescopes
     */
    getTelescopes() {
        return this.telescopes;
    },

    /**
     * Get a specific telescope
     */
    getTelescope(name) {
        return this.telescopes[name];
    },

    /**
     * Save a telescope
     */
    async saveTelescope(name, telescope) {
        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.put(APP_CONFIG.STORES.TELESCOPES, {
            name: name,
            ...telescope
        });
        this.telescopes[name] = telescope;
    },

    /**
     * Delete a telescope
     */
    async deleteTelescope(name) {
        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.delete(APP_CONFIG.STORES.TELESCOPES, name);
        delete this.telescopes[name];
    },

    // ============================================================================
    // Sensors
    // ============================================================================

    /**
     * Load all sensors from IndexedDB
     */
    async loadSensors() {
        const sensorArray = await DBManager.getAll(APP_CONFIG.STORES.SENSORS);
        this.sensors = {};
        sensorArray.forEach(({ name, ...sensor }) => {
            this.sensors[name] = sensor;
        });
    },

    /**
     * Get all sensors
     */
    getSensors() {
        return this.sensors;
    },

    /**
     * Get a specific sensor
     */
    getSensor(name) {
        return this.sensors[name];
    },

    /**
     * Save a sensor
     */
    async saveSensor(name, sensor) {
        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.put(APP_CONFIG.STORES.SENSORS, {
            name: name,
            ...sensor
        });
        this.sensors[name] = sensor;
    },

    /**
     * Delete a sensor
     */
    async deleteSensor(name) {
        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.delete(APP_CONFIG.STORES.SENSORS, name);
        delete this.sensors[name];
    },

    // ============================================================================
    // Guide gear (Issue #506)
    // ============================================================================

    /**
     * Whether a telescope or sensor is guide gear: a guide scope or guide
     * camera has role 'guide'; one without a role is imaging gear
     */
    isGuideGear(item) {
        return item?.role === APP_CONFIG.EQUIPMENT_ROLE_GUIDE;
    },

    /** The telescopes or sensors of one role, keyed by name */
    _byRole(items, guide) {
        return Object.fromEntries(Object.entries(items).filter(([, item]) => this.isGuideGear(item) === guide));
    },

    getImagingTelescopes() {
        return this._byRole(this.telescopes, false);
    },

    getGuideScopes() {
        return this._byRole(this.telescopes, true);
    },

    getImagingSensors() {
        return this._byRole(this.sensors, false);
    },

    getGuideCameras() {
        return this._byRole(this.sensors, true);
    },

    /**
     * Whether an imaging telescope guides through an off-axis guider: its
     * guide scope is itself
     */
    guidesOffAxis(name) {
        return !!name && this.telescopes[name]?.guideScope === name;
    },

    /**
     * What an imaging telescope guides with: {offAxis, scopeName, scope,
     * cameraName, camera, scaleArcsec}, the scale the guide camera's
     * pixels see at Bin1 (null until both are known). Null when it names
     * no guide gear.
     */
    guideRig(name) {
        const telescope = this.telescopes[name];
        if (!telescope || this.isGuideGear(telescope)) return null;
        const { guideScope: scopeName, guideCamera: cameraName } = telescope;
        if (!scopeName && !cameraName) return null;
        const scope = scopeName ? this.telescopes[scopeName] : undefined;
        const camera = cameraName ? this.sensors[cameraName] : undefined;
        return {
            offAxis: this.guidesOffAxis(name),
            scopeName, scope, cameraName, camera,
            scaleArcsec: FOVCalculations.plateScale(scope, camera),
        };
    },

    /**
     * The imaging telescopes that name a guide scope ('telescope') or
     * guide camera ('sensor') as their guide gear
     */
    guideGearUsers(field, name) {
        const key = field === 'telescope' ? 'guideScope' : 'guideCamera';
        return Object.keys(this.telescopes).filter(tel => tel !== name && this.telescopes[tel][key] === name);
    },

    // ============================================================================
    // Filters
    // ============================================================================

    /**
     * Load all filters from IndexedDB
     */
    async loadFilters() {
        const filterArray = await DBManager.getAll(APP_CONFIG.STORES.FILTERS);
        this.filters = {};
        filterArray.forEach(({ name, ...filter }) => {
            this.filters[name] = filter;
        });
    },

    /**
     * Get all filters
     */
    getFilters() {
        return this.filters;
    },

    /**
     * Save a filter, replacing the one of that name. Its details (kind,
     * bands, SPCC curve, maker, model) are all optional (Issue #504).
     */
    async saveFilter(name, filter = {}) {
        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.put(APP_CONFIG.STORES.FILTERS, { name, ...filter });
        this.filters[name] = filter;
    },

    /**
     * Every filter and sensor, keyed by name, for the PixInsight scripts:
     * they match a frame's FILTER to a filter here, and its INSTRUME to a
     * sensor's fitsCameraName (Issues #455, #504). Guide cameras are left
     * out: no frame they take is processed (Issue #506)
     */
    equipmentExport() {
        return {
            app: 'Astryx',
            version: APP_CONFIG.APP_VERSION,
            exported: new Date().toISOString(),
            filters: this.filters,
            sensors: this.getImagingSensors(),
        };
    },

    /**
     * Delete a filter
     */
    async deleteFilter(name) {
        // Memory changes only once the write has succeeded (Issue #349)
        await DBManager.delete(APP_CONFIG.STORES.FILTERS, name);
        delete this.filters[name];
    },
};
