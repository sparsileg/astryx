/**
 * asteroid-orbits.js
 * The saved file of asteroid orbits the asteroid check searches (Issue
 * #531): reading it, downloading it from JPL, and asking JPL whether newer
 * orbits are out. Desktop only; src-tauri/src/commands/asteroids.rs writes
 * the file and describes its layout.
 *
 * Not the target database's minor planets, whose orbits come one at a time
 * from the Minor Planet Center (minor-planet-orbits.js).
 */

const AsteroidOrbits = {

    MAGIC: 'AXASTER1',

    // The file's columns and search table while a check needs them
    // (about 100 MB): { orbits, table }
    _loaded: null,
    // The download under way, which goes on when the view is left
    _download: null,
    _received: 0,       // bytes of it

    /**
     * The saved orbits, read on first use
     * @returns {Promise<Object|null>} { orbits, table }; null before the
     *   first download
     */
    async load() {
        if (!this._loaded) {
            const orbits = this.parse(await window.__TAURI__.core.invoke('get_asteroid_orbits'));
            this._loaded = orbits && { orbits, table: asteroidOrbitTable(orbits) };
        }
        return this._loaded;
    },

    /** Let the memory go; the next load reads the file again */
    release() {
        this._loaded = null;
    },

    /**
     * The file's columns, or null for no bytes
     * @param {ArrayBuffer} buffer
     * @returns {Object|null} { count, epochJD (TT, most orbits'),
     *   downloadedAt (ms), epoch, e, a, i, node, argperi, meanAnomaly, H, G,
     *   name(index) }
     */
    parse(buffer) {
        if (buffer.byteLength === 0) return null;
        const text = new TextDecoder();
        if (text.decode(new Uint8Array(buffer, 0, 8)) !== this.MAGIC) {
            throw new Error('the asteroid orbits file isn\'t one this Astryx reads');
        }
        const view = new DataView(buffer);
        const count = view.getUint32(8, true);
        const namesLength = view.getUint32(12, true);
        let at = 32;
        const column = Type => {
            const values = new Type(buffer, at, count);
            at += values.byteLength;
            return values;
        };
        const orbits = {
            count,
            epochJD: view.getFloat64(16, true),
            downloadedAt: view.getFloat64(24, true),
        };
        for (const name of ['epoch', 'e', 'a', 'i', 'node', 'argperi', 'meanAnomaly']) orbits[name] = column(Float64Array);
        orbits.H = column(Float32Array);
        orbits.G = column(Float32Array);
        const ends = column(Uint32Array);
        const names = new Uint8Array(buffer, at, namesLength);
        orbits.name = index => text.decode(names.subarray(index ? ends[index - 1] : 0, ends[index]));
        return orbits;
    },

    /** Whether a download is under way */
    downloading() {
        return this._download !== null;
    },

    /** How much of a download has come, in MB */
    receivedMB() {
        return Math.round(this._received / 1e6);
    },

    /**
     * Download the orbits from JPL, replacing the saved ones. A second call
     * joins the download under way.
     * @param {Function} onProgress - called as it goes on, by the last caller
     */
    download(onProgress) {
        this._onProgress = onProgress;
        this._download ??= this._fetch().finally(() => {
            this._download = null;
            this._received = 0;
        });
        return this._download;
    },

    async _fetch() {
        const { invoke, Channel } = window.__TAURI__.core;
        const channel = new Channel();
        channel.onmessage = bytes => {
            this._received = bytes;
            this._onProgress();
        };
        await invoke('download_asteroid_orbits', { maxH: APP_CONFIG.ASTEROID_MAX_H, onProgress: channel });
        this.release();
    },

    /**
     * Ask JPL which epoch its orbits have now, when it last answered long
     * enough ago: APP_CONFIG.ASTEROID_EPOCH_CHECK_MS, or
     * ASTEROID_EPOCH_CHECK_DUE_MS once these orbits' next epoch is due,
     * until orbits with a newer one are downloaded (Issue #539)
     * @param {Object} orbits - the saved orbits
     * @returns {Promise<string|null>} why it couldn't be asked, or null
     */
    async checkForNewer(orbits) {
        const dueJD = orbits.epochJD + APP_CONFIG.MPC_EPOCH_INTERVAL_DAYS - APP_CONFIG.ASTEROID_EPOCH_DUE_DAYS;
        const wait = dateToJD(new Date()) >= dueJD ? APP_CONFIG.ASTEROID_EPOCH_CHECK_DUE_MS : APP_CONFIG.ASTEROID_EPOCH_CHECK_MS;
        if (Date.now() - (this._latest()?.checkedAt ?? -Infinity) < wait) return null;
        try {
            const epochJD = await window.__TAURI__.core.invoke('fetch_asteroid_epoch');
            localStorage.setItem(APP_CONFIG.ASTEROID_EPOCH_KEY, JSON.stringify({ epochJD, checkedAt: Date.now() }));
            return null;
        } catch (e) {
            console.warn('AsteroidOrbits: asking JPL for its orbits\' epoch failed:', e);
            return String(e.message ?? e);
        }
    },

    /** The epoch (JD) of JPL's orbits when it's newer than these ones', or null */
    newerEpoch(orbits) {
        const epochJD = this._latest()?.epochJD;
        return epochJD > orbits.epochJD ? epochJD : null;
    },

    _latest() {
        try {
            return JSON.parse(localStorage.getItem(APP_CONFIG.ASTEROID_EPOCH_KEY));
        } catch (e) {
            return null;
        }
    },
};
