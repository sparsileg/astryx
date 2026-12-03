/**
 * viewfinder-hips.test.js
 * The Viewfinder's sky image built from HiPS survey tiles (Issue #342).
 * fixtures/healpix/nested.json holds HEALPix NESTED pixel numbers from healpy
 * (the reference HEALPix library) for 40 positions at five orders, including
 * the poles, RA 0h and the face edges near Dec ±41.8°.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const healpy = require('./fixtures/healpix/nested.json');

const context = loadApp(['js/config.js', 'js/fov-hips.js']);
const { FOVHips, APP_CONFIG } = get(context, '({ FOVHips, APP_CONFIG })');

const RAD = Math.PI / 180;
const TILE = APP_CONFIG.DSS_HIPS_TILE_WIDTH;

// Full NESTED pixel number from a face position (BigInt: order 18 needs 40 bits)
function nestedIndex(face, ix, iy, nside) {
    const spread = n => {
        let out = 0n;
        for (let bit = 0n; (BigInt(n) >> bit) > 0n; bit++) {
            if ((BigInt(n) >> bit) & 1n) out |= 1n << (2n * bit);
        }
        return out;
    };
    return BigInt(face) * BigInt(nside) ** 2n + spread(ix) + 2n * spread(iy);
}

test('HEALPix pixel of a sky position matches healpy at orders 0 to 18', () => {
    for (const { ra, dec, nest } of healpy.cases) {
        for (const [order, want] of Object.entries(nest)) {
            const nside = 2 ** Number(order);
            const p = FOVHips.skyToFace(ra * RAD, dec * RAD, nside);
            const got = nestedIndex(p.face, Math.floor(p.x), Math.floor(p.y), nside);
            assert.strictEqual(got, BigInt(want), `RA ${ra} Dec ${dec} order ${order}`);
        }
    }
});

test('the tile holding a position is the healpy pixel one tile order up', () => {
    for (const { ra, dec, nest } of healpy.cases) {
        // A tile at order k is the order k pixel; its pixels are at order k + 9
        const p = FOVHips.skyToFace(ra * RAD, dec * RAD, 2 ** 9 * TILE);
        const tile = FOVHips.tileIndex(9, p.face, Math.floor(p.x / TILE), Math.floor(p.y / TILE));
        assert.strictEqual(tile, nest['9'], `RA ${ra} Dec ${dec}`);
        const p4 = FOVHips.skyToFace(ra * RAD, dec * RAD, 2 ** 4 * TILE);
        assert.strictEqual(FOVHips.tileIndex(4, p4.face, Math.floor(p4.x / TILE), Math.floor(p4.y / TILE)), nest['4']);
    }
});

test('tile paths follow HiPS 1.0: Norder, Dir in steps of 10000, Npix', () => {
    assert.strictEqual(FOVHips.tilePath(3, 100), 'Norder3/Dir0/Npix100.jpg');
    assert.strictEqual(FOVHips.tilePath(6, 9999), 'Norder6/Dir0/Npix9999.jpg');
    assert.strictEqual(FOVHips.tilePath(6, 10000), 'Norder6/Dir10000/Npix10000.jpg');
    assert.strictEqual(FOVHips.tilePath(9, 1372138), 'Norder9/Dir1370000/Npix1372138.jpg');
});

test('in a tile image the HEALPix x index is the row and y the column', () => {
    // Measured against NASA SkyView's DSS2 (see fov-hips.js); this pins it
    assert.strictEqual(FOVHips.tileOffset(0, 0), 0);
    assert.strictEqual(FOVHips.tileOffset(0, 1), 4, 'y + 1 is the next column');
    assert.strictEqual(FOVHips.tileOffset(1, 0), TILE * 4, 'x + 1 is the next row');
    assert.strictEqual(FOVHips.tileOffset(TILE + 2, 3 * TILE + 5), (2 * TILE + 5) * 4, 'position within its own tile');
});

test('the tangent-plane projection lands at the right angular distance and direction', () => {
    const centres = [[83.82, -5.39], [0.1, 20], [37.95, 89.26], [6.02, -72.08], [210.8, 54.35]];
    for (const [ra0, dec0] of centres) {
        for (const [xi, eta] of [[0, 0], [0.01, 0], [0, 0.01], [-0.02, 0.015], [0.03, -0.03]]) {
            const { ra, dec } = FOVHips.tanToSky(ra0 * RAD, dec0 * RAD, xi, eta);
            // Forward gnomonic projection back to the tangent plane
            const cosC = Math.sin(dec0 * RAD) * Math.sin(dec) + Math.cos(dec0 * RAD) * Math.cos(dec) * Math.cos(ra - ra0 * RAD);
            const x = Math.cos(dec) * Math.sin(ra - ra0 * RAD) / cosC;
            const y = (Math.cos(dec0 * RAD) * Math.sin(dec) - Math.sin(dec0 * RAD) * Math.cos(dec) * Math.cos(ra - ra0 * RAD)) / cosC;
            assert.ok(Math.abs(x - xi) < 1e-12 && Math.abs(y - eta) < 1e-12, `centre ${ra0},${dec0} point ${xi},${eta}: ${x},${y}`);
        }
    }
});

test('the tile order is the coarsest at least as fine as the image, capped at the survey depth', () => {
    for (const arcsecPerPixel of [0.2, 0.8, 1.1, 3, 9, 18, 45, 400]) {
        const deg = arcsecPerPixel / 3600;
        const order = FOVHips.pickOrder(deg);
        if (order < APP_CONFIG.DSS_HIPS_MAX_ORDER) {
            assert.ok(FOVHips.pixelDegAtOrder(order) <= deg, `${arcsecPerPixel}″: order ${order} not fine enough`);
        }
        if (order > 0) {
            assert.ok(FOVHips.pixelDegAtOrder(order - 1) > deg, `${arcsecPerPixel}″: order ${order - 1} would do`);
        }
    }
    assert.strictEqual(FOVHips.pickOrder(0.1 / 3600), APP_CONFIG.DSS_HIPS_MAX_ORDER);
    // The survey's own pixel scale at its deepest order (properties: 2.236E-4°)
    assert.ok(Math.abs(FOVHips.pixelDegAtOrder(9) - 2.236e-4) < 1e-6);
});

// Tiles whose pixels are blank except one bright pixel at a given sky position
function oneStarTiles(starRa, starDec, order) {
    const nside = 2 ** order * TILE;
    const star = FOVHips.skyToFace(starRa * RAD, starDec * RAD, nside);
    const ix = Math.floor(star.x), iy = Math.floor(star.y);
    const starTile = FOVHips.tilePath(order, FOVHips.tileIndex(order, star.face, Math.floor(ix / TILE), Math.floor(iy / TILE)));
    const requested = [];
    const loadTile = async path => {
        requested.push(path);
        const data = new Uint8ClampedArray(TILE * TILE * 4);
        if (path === starTile) data.fill(255, FOVHips.tileOffset(ix, iy), FOVHips.tileOffset(ix, iy) + 3);
        return { width: TILE, height: TILE, data };
    };
    return { loadTile, requested };
}

// Brightest pixel of a built image
function brightest({ width, data }) {
    let best = -1, at = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i] > best) { best = data[i]; at = i / 4; }
    }
    return { col: at % width, row: Math.floor(at / width), value: best };
}

test('a star north-east of the centre appears up and to the left, at its distance', async () => {
    const frame = { raDeg: 83.82, decDeg: -5.39, fovDeg: 0.5, width: 50, height: 50 };
    const degPerPixel = frame.fovDeg / frame.width;
    const order = FOVHips.pickOrder(degPerPixel);
    // 10 pixels north and 15 east of the centre
    const starDec = frame.decDeg + 10 * degPerPixel;
    const starRa = frame.raDeg + 15 * degPerPixel / Math.cos(frame.decDeg * RAD);
    const { loadTile, requested } = oneStarTiles(starRa, starDec, order);
    const image = await FOVHips.buildPixels(frame, loadTile);
    const star = brightest(image);
    assert.ok(star.value > 0, 'star drawn');
    // Centre is between pixels 24 and 25; the star sits ~15 left and ~10 up
    assert.ok(Math.abs(star.col - (24.5 - 15)) <= 1.5, `column ${star.col}`);
    assert.ok(Math.abs(star.row - (24.5 - 10)) <= 1.5, `row ${star.row}`);
    assert.strictEqual(image.order, order);
    assert.ok(requested.every(p => p.startsWith(`Norder${order}/`)), 'every tile at the chosen order');
    assert.strictEqual(new Set(requested).size, requested.length, 'each tile fetched once');
    assert.ok(image.data.every((v, i) => i % 4 !== 3 || v === 255), 'opaque');
});

test('fields over a pole, across RA 0h and across a face edge come out whole', async () => {
    const frames = [
        { raDeg: 37.95, decDeg: 89.9, fovDeg: 1, width: 30, height: 30 },
        { raDeg: 120, decDeg: -89.9, fovDeg: 1, width: 30, height: 30 },
        { raDeg: 359.95, decDeg: 20, fovDeg: 1, width: 30, height: 20 },
        { raDeg: 45, decDeg: 41.81, fovDeg: 2, width: 20, height: 30 },
    ];
    for (const frame of frames) {
        // Tiles filled grey; any pixel left black was never sampled
        const loadTile = async () => ({ width: TILE, height: TILE, data: new Uint8ClampedArray(TILE * TILE * 4).fill(128) });
        const image = await FOVHips.buildPixels(frame, loadTile);
        assert.strictEqual(image.data.length, frame.width * frame.height * 4);
        assert.ok(image.data.every(v => v === 128 || v === 255), `RA ${frame.raDeg} Dec ${frame.decDeg}: every pixel sampled`);
    }
});

test('a tile comes from the next mirror when one fails, and that mirror is tried first after', async () => {
    const mirrors = [...APP_CONFIG.APIS.DSS_HIPS_MIRRORS].map(m => m.url);
    const names = [...APP_CONFIG.APIS.DSS_HIPS_MIRRORS].map(m => m.name);
    FOVHips._mirrorIndex = 0;
    const asked = [];
    const skips = [];
    const onSkip = (skipped, next) => skips.push(`${skipped}>${next}`);
    const down = new Set([mirrors[0], mirrors[1]]);
    const fetchFrom = async url => {
        asked.push(url);
        if ([...down].some(m => url.startsWith(m))) throw new Error('down');
        return url;
    };
    assert.strictEqual(await FOVHips.fromMirrors('Norder3/Dir0/Npix1.jpg', fetchFrom, onSkip), `${mirrors[2]}/Norder3/Dir0/Npix1.jpg`);
    assert.deepStrictEqual(asked, mirrors.slice(0, 3).map(m => `${m}/Norder3/Dir0/Npix1.jpg`));
    assert.deepStrictEqual(skips, [`${names[0]}>${names[1]}`, `${names[1]}>${names[2]}`], 'each skip named');
    asked.length = 0;
    skips.length = 0;
    await FOVHips.fromMirrors('Norder3/Dir0/Npix2.jpg', fetchFrom, onSkip);
    assert.deepStrictEqual(asked, [`${mirrors[2]}/Norder3/Dir0/Npix2.jpg`], 'the mirror that answered goes first');
    assert.deepStrictEqual(skips, [], 'nothing skipped');

    // It wraps round to the start of the list
    down.clear();
    mirrors.slice(2).forEach(m => down.add(m));
    assert.strictEqual(await FOVHips.fromMirrors('x.jpg', fetchFrom, onSkip), `${mirrors[0]}/x.jpg`);
    assert.strictEqual(skips.at(-1), `${names.at(-1)}>${names[0]}`);
    down.clear();
    mirrors.forEach(m => down.add(m));
    skips.length = 0;
    await assert.rejects(FOVHips.fromMirrors('y.jpg', fetchFrom, onSkip), /down/, 'fails once every mirror has');
    assert.strictEqual(skips.length, mirrors.length - 1, 'no skip reported after the last mirror');
    FOVHips._mirrorIndex = 0;
});

test('progress counts every tile up to the total, then reports building', async () => {
    const frame = { raDeg: 83.82, decDeg: -5.39, fovDeg: 1, width: 40, height: 40 };
    const events = [];
    const loadTile = async () => ({ width: TILE, height: TILE, data: new Uint8ClampedArray(TILE * TILE * 4) });
    const image = await FOVHips.buildPixels(frame, loadTile, e => events.push({ ...e }));
    const counts = events.filter(e => 'loaded' in e);
    assert.deepStrictEqual(counts.map(e => e.loaded), [...Array(image.tiles + 1).keys()], '0, 1, … total');
    assert.ok(counts.every(e => e.total === image.tiles));
    assert.ok(events.at(-1).building, 'building last');
    assert.strictEqual(events.filter(e => e.building).length, 1);
});

// Issue #434 item 4 (#432): tiles over a slow link that every download
// shares, on a clock the test turns. A tile is the size of a real DSS2 colour
// tile; the link is 1 Mbit/s, a phone hotspot at a dark site. Tiles are
// 64 px here, so a small image needs as many as a real one (projecting
// 1200 px takes seconds in a test).
const TILE_BYTES = 110000;
const LINK_TILE = 64;
const LINK_BYTES_PER_S = 125000;
const LINK_STEP_MS = 50;
const LINK_LATENCY_MS = 200;
const LINK_GIVE_UP_MS = 10 * 60 * 1000;

function slowLink(deadMirrors = []) {
    const linkContext = loadApp(['js/config.js', 'js/fov-hips.js']);
    get(linkContext, `APP_CONFIG.DSS_HIPS_TILE_WIDTH = ${LINK_TILE}`);
    let now = 0, nextTimer = 1;
    const timers = new Map();
    const transfers = new Set();
    const asked = [];
    const abortError = () => new DOMException('The operation was aborted.', 'AbortError');
    Object.assign(linkContext, {
        AbortController, Blob,
        setTimeout: (fn, ms = 0) => { timers.set(nextTimer, { at: now + ms, fn }); return nextTimer++; },
        clearTimeout: id => timers.delete(id),
        createImageBitmap: async () => ({ width: LINK_TILE, height: LINK_TILE }),
        document: { createElement: () => ({ getContext: () => ({
            drawImage() {},
            getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
        }) }) },
        fetch: (url, { signal }) => new Promise((resolve, reject) => {
            asked.push(url);
            if (deadMirrors.some(m => url.startsWith(m))) {
                signal.addEventListener('abort', () => reject(abortError()));
                return;
            }
            const transfer = { answerAt: now + LINK_LATENCY_MS, remaining: TILE_BYTES, chunks: [], waiting: null };
            const read = () => new Promise((res, rej) => {
                if (signal.aborted) rej(abortError());
                else if (transfer.chunks.length > 0) res({ done: false, value: transfer.chunks.shift() });
                else if (transfer.remaining === 0) res({ done: true });
                else transfer.waiting = { res, rej };
            });
            transfer.answer = () => resolve({
                ok: true, status: 200,
                body: { getReader: () => ({ read }) },
                async blob() {
                    const parts = [];
                    for (let r = await read(); !r.done; r = await read()) parts.push(r.value);
                    return new Blob(parts);
                }
            });
            signal.addEventListener('abort', () => {
                transfers.delete(transfer);
                if (transfer.answerAt > now) reject(abortError());
                transfer.waiting?.rej(abortError());
            });
            transfers.add(transfer);
        })
    });

    // One step of the clock: due timers fire, answers arrive, and the link's
    // bytes are shared among the downloads under way
    const step = () => {
        now += LINK_STEP_MS;
        [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at)
            .forEach(([id, t]) => { if (timers.delete(id)) t.fn(); });
        const flowing = [...transfers].filter(t => t.answerAt <= now);
        flowing.forEach(t => {
            if (!t.answered) { t.answered = true; t.answer(); }
            const bytes = Math.min(t.remaining, Math.ceil(LINK_BYTES_PER_S * LINK_STEP_MS / 1000 / flowing.length));
            t.remaining -= bytes;
            t.chunks.push(new Uint8Array(bytes));
            if (t.remaining === 0) transfers.delete(t);
            if (t.waiting) {
                const { res } = t.waiting;
                t.waiting = null;
                res({ done: false, value: t.chunks.shift() });
            }
        });
    };
    const run = async promise => {
        let settled = false;
        const outcome = promise.then(value => { settled = true; return { value }; }, error => { settled = true; return { error }; });
        while (!settled && now < LINK_GIVE_UP_MS) {
            for (let i = 0; i < 3; i++) await new Promise(setImmediate);
            if (!settled) step();
        }
        return { ...(await outcome), ms: now };
    };
    const hips = get(linkContext, 'FOVHips');
    const events = [];
    const build = (frame, signal) => hips.buildPixels(frame,
        path => hips.fromMirrors(path, url => hips._fetchTilePixels(url, signal), (skipped, next) => events.push({ skipped, next, ms: now }), signal),
        e => { events.push({ ...e, ms: now }); }, signal);
    // Let the link run for a while without waiting for an image to finish
    const advance = async ms => {
        const until = now + ms;
        while (now < until) {
            for (let i = 0; i < 3; i++) await new Promise(setImmediate);
            step();
        }
    };
    return { hips, asked, events, build, run, advance };
}

// 43 tiles, about what a 320 mm IMX571 frame needs: 4.7 MB, 38 s at 1 Mbit/s
const SLOW_FRAME = { raDeg: 83.82, decDeg: -5.39, fovDeg: 2.9, width: 240, height: 160 };

test('over a slow shared link an image longer than the timeout still loads, with progress along the way', async () => {
    const link = slowLink();
    const { value, error, ms } = await link.run(link.build(SLOW_FRAME));
    assert.ifError(error);
    const timeout = APP_CONFIG.DSS_HIPS_TILE_TIMEOUT_MS;
    assert.ok(value.tiles * TILE_BYTES / LINK_BYTES_PER_S * 1000 > timeout, `the image (${value.tiles} tiles) needs longer than one timeout`);
    assert.ok(ms > timeout, `took ${ms} ms`);
    assert.deepStrictEqual(link.events.filter(e => e.skipped), [], 'no mirror skipped');
    assert.strictEqual(link.asked.length, value.tiles, 'each tile asked once');
    const firstTile = link.events.find(e => e.loaded === 1);
    assert.ok(firstTile.ms < timeout, `first tile at ${firstTile.ms} ms`);
});

test('over a slow link a mirror that never answers is skipped after one timeout', async () => {
    const dead = APP_CONFIG.APIS.DSS_HIPS_MIRRORS[0];
    const link = slowLink([dead.url]);
    const { value, error } = await link.run(link.build(SLOW_FRAME));
    assert.ifError(error);
    const askedDead = link.asked.filter(url => url.startsWith(dead.url)).length;
    assert.ok(askedDead > 0 && askedDead <= APP_CONFIG.DSS_HIPS_TILES_IN_FLIGHT, `${askedDead} tiles asked of the dead mirror`);
    assert.ok(link.events.some(e => e.skipped === dead.name), 'the skip is reported');
    assert.strictEqual(link.asked.length, value.tiles + askedDead);
    assert.notStrictEqual(link.hips._mirrorIndex, 0, 'the next mirror goes first after');
});

test('an image fails as timed out only when every mirror timed out', async () => {
    const link = slowLink(APP_CONFIG.APIS.DSS_HIPS_MIRRORS.map(m => m.url));
    const { error } = await link.run(link.build({ ...SLOW_FRAME, width: 60, height: 40 }));
    assert.ok(error, 'fails');
    assert.strictEqual(error.timedOut, true, 'every mirror stopped answering: the connection may be slow');

    const mirrors = APP_CONFIG.APIS.DSS_HIPS_MIRRORS;
    const refusedOnce = url => Promise.reject(url.startsWith(mirrors[1].url)
        ? new Error('HTTP 503')
        : Object.assign(new Error('no answer'), { timedOut: true }));
    FOVHips._mirrorIndex = 0;
    const refused = await FOVHips.fromMirrors('z.jpg', refusedOnce).catch(e => e);
    assert.strictEqual(refused.timedOut, false, 'a mirror refused: not only a slow connection');
    FOVHips._mirrorIndex = 0;
});

test('aborting an image stops its tile downloads and blames no mirror (Issue #463)', async () => {
    const dead = APP_CONFIG.APIS.DSS_HIPS_MIRRORS[0];
    const link = slowLink([dead.url]);
    const first = new AbortController();
    const abandoned = link.build(SLOW_FRAME, first.signal).catch(e => e);
    await link.advance(APP_CONFIG.DSS_HIPS_TILE_TIMEOUT_MS / 3);
    const askedBefore = link.asked.length;
    assert.ok(askedBefore > 0, 'tiles were in flight');
    first.abort();
    const error = await abandoned;
    assert.strictEqual(error.name, 'AbortError', 'rejects as aborted, not as a failed or timed out download');
    assert.notStrictEqual(error.timedOut, true);
    assert.deepStrictEqual(link.events.filter(e => e.skipped), [], 'no mirror reported as skipped');
    assert.strictEqual(link.hips._mirrorIndex, 0, 'the mirror that was not answering is not marked failed');

    await link.advance(APP_CONFIG.DSS_HIPS_TILE_TIMEOUT_MS * 2);
    assert.strictEqual(link.asked.length, askedBefore, 'no tile is started after the abort');

    const second = await link.run(link.build(SLOW_FRAME, new AbortController().signal));
    assert.ifError(second.error);
    assert.ok(second.value.tiles > 0, 'the next image completes');
});
