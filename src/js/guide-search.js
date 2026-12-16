/**
 * guide-search.js
 * Searching the in-app User Guide (Issue #496, after Kansha's): a plain
 * substring search over the guide's sections, which is quick at its size.
 *
 * A query is its words, all required, ignoring case; a "quoted phrase"
 * must match whole. Words match at the start of a word. A word the guide
 * doesn't hold is read as the nearest guide word. Heading matches rank
 * first, then sections where the words sit close, then by how often they
 * occur. No DOM here: GuideView marks the words in the page.
 */

const GuideSearch = {
    WORDY: /[\p{L}\p{N}]/u,

    /**
     * Where `term` next occurs in `low` from `from` at the start of a word
     * ("rth" isn't found in "north"; "filter" is in "filters"); -1 when it
     * doesn't. A term that starts with a mark ("#tags") may follow a letter.
     */
    wordAt(low, term, from = 0) {
        if (term === '') return -1;
        const free = !this.WORDY.test(term[0]);
        for (let i = low.indexOf(term, from); i !== -1; i = low.indexOf(term, i + 1)) {
            if (free || i === 0 || !this.WORDY.test(low[i - 1])) return i;
        }
        return -1;
    },

    has(low, term) {
        return this.wordAt(low, term) !== -1;
    },

    /** The query's terms, lower case: each word, and each "quoted phrase"
     * whole (an unclosed quote runs to the end); quoted is true for those. */
    parse(query) {
        const out = [];
        for (const m of query.toLowerCase().matchAll(/"([^"]*)"?|(\S+)/g)) {
            const text = (m[1] ?? m[2] ?? '').replace(/\s+/g, ' ').trim();
            if (text !== '' && !out.some(o => o.text === text)) out.push({ text, quoted: m[1] !== undefined });
        }
        return out;
    },

    /** The guide's text in one string, and its words with how often each
     * occurs; worked out once per guide. */
    _corpora: new WeakMap(),
    corpus(guide) {
        let c = this._corpora.get(guide);
        if (!c) {
            const all = guide.chapters
                .flatMap(ch => ch.sections.map(s => `${s.title} ${s.text}`))
                .join('\n')
                .toLowerCase();
            const vocab = new Map();
            for (const [w] of all.matchAll(/[\p{L}\p{N}]+/gu)) vocab.set(w, (vocab.get(w) ?? 0) + 1);
            c = { all, vocab };
            this._corpora.set(guide, c);
        }
        return c;
    },

    /** Edits from `a` to `b` (Levenshtein), or `max + 1` once past `max`. */
    editDistance(a, b, max) {
        if (Math.abs(a.length - b.length) > max) return max + 1;
        let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
        for (let i = 1; i <= a.length; i++) {
            const row = [i];
            let least = i;
            for (let j = 1; j <= b.length; j++) {
                row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
                least = Math.min(least, row[j]);
            }
            if (least > max) return max + 1;
            prev = row;
        }
        return prev[b.length];
    },

    /**
     * The terms searched for: the query's own, a word the guide doesn't
     * hold read as the nearest guide word (APP_CONFIG.GUIDE_SEARCH's
     * edits, more for long words; ties to the commoner word). Words found
     * at a word start, short words, and quoted phrases stay.
     */
    terms(guide, query) {
        const { TYPO_MIN_LETTERS, TYPO_EDITS, LONG_WORD_LETTERS, LONG_WORD_EDITS } = APP_CONFIG.GUIDE_SEARCH;
        const { all, vocab } = this.corpus(guide);
        return this.parse(query).map(({ text, quoted }) => {
            if (quoted || text.length < TYPO_MIN_LETTERS || !/^[\p{L}\p{N}]+$/u.test(text) || this.has(all, text)) return text;
            const max = text.length >= LONG_WORD_LETTERS ? LONG_WORD_EDITS : TYPO_EDITS;
            let best = text;
            let bestD = max + 1;
            let bestN = 0;
            for (const [w, n] of vocab) {
                if (w.length < TYPO_MIN_LETTERS) continue;
                const d = this.editDistance(text, w, max);
                if (d > max) continue;
                if (d < bestD || (d === bestD && n > bestN)) {
                    best = w;
                    bestD = d;
                    bestN = n;
                }
            }
            return best;
        });
    },

    /** What the search looked for in place of `query`, when a typo was
     * read as a guide word; else null. */
    correctedQuery(guide, query) {
        const own = this.parse(query).map(t => t.text);
        const used = this.terms(guide, query);
        return used.some((t, i) => t !== own[i]) ? used.map(t => (t.includes(' ') ? `"${t}"` : t)).join(' ') : null;
    },

    /** The terms to mark in the text, longest first. */
    markTerms(guide, query) {
        return [...new Set(this.terms(guide, query))].sort((a, b) => b.length - a.length);
    },

    count(text, word) {
        let n = 0;
        for (let i = this.wordAt(text, word); i !== -1 && n < APP_CONFIG.GUIDE_SEARCH.MAX_COUNTED; i = this.wordAt(text, word, i + word.length)) n++;
        return n;
    },

    /**
     * The shortest stretch holding every term once at least, from
     * `places` ({term, start, end}, in order of start): its start, end,
     * and the index of its first place. Null when a term is missing.
     */
    closest(places, terms) {
        const have = new Map();
        let best = null;
        let lo = 0;
        for (let hi = 0; hi < places.length; hi++) {
            have.set(places[hi].term, (have.get(places[hi].term) ?? 0) + 1);
            while (have.size === terms) {
                const stretch = { start: places[lo].start, end: Math.max(...places.slice(lo, hi + 1).map(p => p.end)), first: lo };
                if (!best || stretch.end - stretch.start < best.end - best.start) best = stretch;
                const t = places[lo].term;
                const n = (have.get(t) ?? 1) - 1;
                if (n === 0) have.delete(t);
                else have.set(t, n);
                lo++;
            }
        }
        return best;
    },

    placesIn(text, terms) {
        const out = [];
        terms.forEach((w, term) => {
            for (let i = this.wordAt(text, w), n = 0; i !== -1 && n < APP_CONFIG.GUIDE_SEARCH.MAX_PLACES; i = this.wordAt(text, w, i + w.length), n++) {
                out.push({ term, start: i, end: i + w.length });
            }
        });
        return out.sort((a, b) => a.start - b.start);
    },

    /** How near the terms sit: up to NEAR_SCORE when side by side, nothing
     * once they're far apart. One term: nothing. */
    nearness(stretch, terms) {
        const { NEAR_SCORE, NEAR_CHARS_PER_POINT } = APP_CONFIG.GUIDE_SEARCH;
        if (terms.length < 2 || !stretch) return 0;
        const gap = stretch.end - stretch.start - terms.reduce((n, t) => n + t.length, 0);
        return Math.max(0, NEAR_SCORE - Math.floor(Math.max(0, gap) / NEAR_CHARS_PER_POINT));
    },

    /** Text around the first match (where the terms sit closest, for
     * several), the match itself apart: {before, match, after}. */
    snippet(text, low, terms) {
        const { SNIPPET_BEFORE, SNIPPET_AFTER, SNIPPET_WHOLE, SNIPPET_PLAIN } = APP_CONFIG.GUIDE_SEARCH;
        let at = -1;
        let len = 0;
        const stretch = terms.length > 1 ? this.closest(this.placesIn(low, terms), terms.length) : null;
        if (stretch) {
            at = stretch.start;
            len = stretch.end - stretch.start <= SNIPPET_WHOLE ? stretch.end - stretch.start : (terms.find(t => low.startsWith(t, at))?.length ?? 0);
        } else {
            for (const t of terms) {
                const i = this.wordAt(low, t);
                if (i !== -1 && (at === -1 || i < at)) {
                    at = i;
                    len = t.length;
                }
            }
        }
        if (at === -1) return { before: '', match: '', after: text.slice(0, SNIPPET_PLAIN) + (text.length > SNIPPET_PLAIN ? '…' : '') };
        let start = Math.max(0, at - SNIPPET_BEFORE);
        if (start > 0) start = text.indexOf(' ', start) + 1 || start;
        if (start > at) start = at;
        let end = Math.min(text.length, at + len + SNIPPET_AFTER);
        if (end < text.length) end = text.lastIndexOf(' ', end) > at + len ? text.lastIndexOf(' ', end) : end;
        return {
            before: (start > 0 ? '…' : '') + text.slice(start, at),
            match: text.slice(at, at + len),
            after: text.slice(at + len, end) + (end < text.length ? '…' : ''),
        };
    },

    /**
     * The sections that match `query`, best first, at most MAX_HITS: each
     * {chapter, section, before, match, after}. A section matches when it
     * holds every term. Heading matches come first; then sections where
     * the terms sit close; then by how often they occur; then in the
     * guide's order.
     */
    search(guide, query) {
        const terms = this.terms(guide, query);
        if (terms.length === 0) return [];
        const scored = [];
        let order = 0;
        for (const chapter of guide.chapters) {
            for (const section of chapter.sections) {
                order++;
                const title = section.title.toLowerCase();
                const text = section.text.toLowerCase();
                if (!terms.every(w => this.has(title, w) || this.has(text, w))) continue;
                const inTitle = terms.every(w => this.has(title, w));
                const near = this.nearness(this.closest(this.placesIn(text, terms), terms.length), terms);
                const score = (inTitle ? APP_CONFIG.GUIDE_SEARCH.HEADING_SCORE : 0) + near + terms.reduce((n, w) => n + this.count(text, w), 0);
                scored.push({ hit: { chapter, section, ...this.snippet(section.text, text, terms) }, score, order });
            }
        }
        scored.sort((a, b) => b.score - a.score || a.order - b.order);
        return scored.slice(0, APP_CONFIG.GUIDE_SEARCH.MAX_HITS).map(s => s.hit);
    },

    /** The chapter that holds section `id`, and the section; null if none. */
    findSection(guide, id) {
        for (const chapter of guide.chapters) {
            const section = chapter.sections.find(s => s.id === id);
            if (section) return { chapter, section };
        }
        return null;
    },
};
