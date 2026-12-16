/**
 * guide-view.js
 * The User Guide inside the app (Issue #496, after Kansha's): the PDF's
 * chapters as HTML, contents or search results on the left, a chapter on
 * the right. The hash names the section and the search
 * (#guide?s=imaging-log/sessions&q=moon), so each section shown is a
 * history entry and Back and Forward walk the guide.
 */

const GuideView = {
    guide: undefined,
    /** What the page shows: the section, the search, and the key of the
     * chapter's HTML drawn (its id and the words marked) */
    _at: null,
    _q: '',
    _drawn: null,
    _hits: [],
    /** The marked matches of the section open, in page order, and the one now */
    _stepMarks: [],
    _stepAt: -1,
    /** Where the next section opened by a step starts: 'first', 'last' or null */
    _startAt: null,
    /** The reader has scrolled by hand since the section opened: the
     * contents follows the page from then on */
    _byHand: false,
    /** The highest guide history entry (history.state.guide) still ahead */
    _lastEntry: 0,
    _keyHandler: null,
    _zoomFrom: null,

    render(container, params) {
        container.innerHTML = '';
        container.appendChild(document.getElementById('guide-view-template').content.cloneNode(true));
        // The guide's two panes scroll; the main area doesn't
        container.classList.add('guide-open');
        this.guide = undefined;
        this._at = null;
        this._drawn = null;
        if (history.state?.guide === undefined) this._lastEntry = 0;
        this.wire();
        this.showMessage('Loading the User Guide…');
        GuideManager.load().then(guide => {
            if (App.currentView !== this) return;
            this.guide = guide;
            if (guide === null) {
                this.showMessage(`The User Guide could not be read: ${GuideManager.error}`, true);
                return;
            }
            this.renderContents();
            this.show(params);
        });
    },

    destroy() {
        document.getElementById('app')?.classList.remove('guide-open');
        document.removeEventListener('keydown', this._keyHandler);
        this._keyHandler = null;
        this.closeZoom();
    },

    el(id) {
        return document.getElementById(id);
    },

    wire() {
        this.el('guide-search-form').addEventListener('submit', e => {
            e.preventDefault();
            const text = this.el('guide-search').value.trim();
            // The same search again: the next match
            if (this._q !== '' && text === this._q) {
                this.step(1);
                return;
            }
            this.go(this._at?.section.id ?? GuideManager.INTRODUCTION, text);
        });
        this.el('guide-search').addEventListener('keydown', e => {
            if (e.key === 'Enter' && e.shiftKey && this._q !== '' && e.target.value.trim() === this._q) {
                e.preventDefault();
                this.step(-1);
            }
        });
        this.el('guide-prev-match').addEventListener('click', () => this.step(-1));
        this.el('guide-next-match').addEventListener('click', () => this.step(1));
        this.el('guide-show-contents').addEventListener('click', () => this.go(this._at?.section.id ?? GuideManager.INTRODUCTION));
        this.el('guide-back').addEventListener('click', () => history.back());
        this.el('guide-forward').addEventListener('click', () => history.forward());
        this.el('guide-message-pdf').addEventListener('click', () => UIManager.openUserGuide());
        this.el('guide-contents').addEventListener('click', e => {
            const button = e.target.closest('button[data-section]');
            if (button) this.go(button.dataset.section);
        });
        this.el('guide-hits').addEventListener('click', e => {
            const button = e.target.closest('button[data-section]');
            if (button) this.go(button.dataset.section, this._q);
        });
        for (const id of ['guide-prev-chapter', 'guide-next-chapter']) {
            this.el(id).addEventListener('click', e => this.go(e.currentTarget.dataset.section));
        }
        const page = this.el('guide-page');
        page.addEventListener('scroll', () => this.onScroll());
        // Watched, not handled: these only say the reader is moving the page
        for (const kind of ['wheel', 'keydown', 'pointerdown', 'touchstart']) {
            page.addEventListener(kind, () => { this._byHand = true; }, { passive: true });
        }
        page.addEventListener('pointerdown', e => this.clickedIn(e.target));
        this.el('guide-doc').addEventListener('click', e => this.onDocClick(e));
        this.el('guide-zoom').addEventListener('click', e => {
            if (e.target === e.currentTarget) this.closeZoom();
        });
        this.el('guide-zoom-close').addEventListener('click', () => this.closeZoom());
        // Ctrl+F finds in the guide; Escape closes a picture
        this._keyHandler = e => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                e.preventDefault();
                this.el('guide-search').focus();
                this.el('guide-search').select();
            } else if (e.key === 'Escape' && !this.el('guide-zoom').hidden) {
                e.preventDefault();
                this.closeZoom();
            }
        };
        document.addEventListener('keydown', this._keyHandler);
    },

    showMessage(text, offerPdf = false) {
        const message = this.el('guide-message');
        message.hidden = false;
        this.el('guide-message-text').textContent = text;
        this.el('guide-message-pdf').hidden = !offerPdf;
    },

    /** The hash for a section and a search */
    hashFor(section, query = '') {
        const params = new URLSearchParams({ s: section });
        if (query.trim() !== '') params.set('q', query.trim());
        return `#guide?${params}`;
    },

    /** Show a section (and a search) as a new history entry */
    go(section, query = '') {
        const hash = this.hashFor(section, query);
        if (window.location.hash === hash) {
            this.show(new URLSearchParams(hash.split('?')[1]));
            return;
        }
        const entry = (history.state?.guide ?? 0) + 1;
        window.location.hash = hash;
        history.replaceState({ guide: entry }, '');
        this._lastEntry = entry;
    },

    chapterName(chapter) {
        return `${chapter.appendix ? `Appendix ${chapter.label}` : chapter.label}. ${chapter.title}`;
    },

    /** The section and search the hash names */
    show(params) {
        if (!this.guide) return;
        const found = GuideSearch.findSection(this.guide, params.get('s') ?? '');
        const first = this.guide.chapters[0];
        const at = found ?? { chapter: first, section: first.sections[0] };
        const q = (params.get('q') ?? '').trim();
        if (q !== this._q || !this._at) this.el('guide-search').value = q;
        this._at = at;
        this._q = q;
        this.el('guide-message').hidden = true;

        const entry = history.state?.guide ?? 0;
        this._lastEntry = Math.max(this._lastEntry, entry);
        this.el('guide-back').disabled = entry === 0;
        this.el('guide-forward').disabled = entry >= this._lastEntry;

        this._hits = q === '' ? [] : GuideSearch.search(this.guide, q);
        this.renderSide();
        this.renderChapter();
    },

    // ── The left pane: contents, or search results ────────────────────

    /** Every chapter, each with its level-2 sections (shown for the
     * chapter open) */
    renderContents() {
        const toc = this.el('guide-toc');
        toc.innerHTML = '';
        for (const chapter of this.guide.chapters) {
            const item = document.createElement('li');
            item.dataset.chapter = chapter.id;
            item.appendChild(this.tocButton(chapter.id, this.chapterName(chapter)));
            const sections = document.createElement('ol');
            for (const section of chapter.sections.filter(s => s.level === 2)) {
                const li = document.createElement('li');
                li.appendChild(this.tocButton(section.id, section.title));
                sections.appendChild(li);
            }
            item.appendChild(sections);
            toc.appendChild(item);
        }
    },

    tocButton(section, text) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.section = section;
        button.textContent = text;
        return button;
    },

    renderSide() {
        const searching = this._q !== '';
        this.el('guide-contents').hidden = searching;
        this.el('guide-results').hidden = !searching;
        this.el('guide-steps').hidden = !searching || this._hits.length === 0;
        if (!searching) {
            for (const item of this.el('guide-toc').children) {
                const open = item.dataset.chapter === this._at.chapter.id;
                item.classList.toggle('open', open);
                item.firstChild.classList.toggle('cur', open);
            }
            this.markContents(this._at.section.id);
            return;
        }
        const hits = this._hits;
        const max = APP_CONFIG.GUIDE_SEARCH.MAX_HITS;
        this.el('guide-results-count').textContent = hits.length === 0
            ? `No matches for “${this._q}”`
            : `${hits.length}${hits.length === max ? '+' : ''} ${hits.length === 1 ? 'match' : 'matches'} for “${this._q}”`;
        const corrected = GuideSearch.correctedQuery(this.guide, this._q);
        this.el('guide-corrected').hidden = corrected === null;
        this.el('guide-corrected-query').textContent = corrected ?? '';
        const list = this.el('guide-hits');
        list.innerHTML = '';
        for (const hit of hits) {
            const li = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.section = hit.section.id;
            button.classList.toggle('cur', hit.section.id === this._at.section.id);
            const where = document.createElement('span');
            where.className = 'guide-hit-where';
            where.textContent = hit.chapter.title + (hit.section.level > 1 ? ` › ${hit.section.title}` : '');
            const snip = document.createElement('span');
            snip.className = 'guide-hit-snippet';
            const mark = document.createElement('mark');
            mark.textContent = hit.match;
            snip.append(hit.before, mark, hit.after);
            button.append(where, snip);
            li.appendChild(button);
            list.appendChild(li);
        }
    },

    /** Mark the contents entry for the level-2 section holding `id` */
    markContents(id) {
        const sections = this._at.chapter.sections;
        let i = sections.findIndex(s => s.id === id);
        while (i >= 0 && sections[i].level > 2) i--;
        const current = i >= 0 && sections[i].level === 2 ? sections[i].id : null;
        for (const button of this.el('guide-toc').querySelectorAll('li li button')) {
            const on = button.dataset.section === current;
            button.classList.toggle('cur', on);
            if (on) button.setAttribute('aria-current', 'location');
            else button.removeAttribute('aria-current');
        }
    },

    // ── The right pane: the chapter ───────────────────────────────────

    renderChapter() {
        const { chapter, section } = this._at;
        const terms = this._q === '' ? [] : GuideSearch.markTerms(this.guide, this._q);
        const doc = this.el('guide-doc');
        const key = [chapter.id, ...terms].join('\u0000');
        let marks;
        if (this._drawn === key) {
            marks = [...doc.querySelectorAll('mark')];
        } else {
            doc.innerHTML = chapter.html;
            marks = this.markText(doc, terms);
            this._drawn = key;
            this.renderChapterButtons();
        }
        this._byHand = false;

        // The section's matches, from its heading up to the next section's
        const byId = id => doc.querySelector(`[id="${CSS.escape(id)}"]`);
        const heading = section.level === 1 ? null : byId(section.id);
        const nextId = chapter.sections[chapter.sections.indexOf(section) + 1]?.id;
        const next = nextId ? byId(nextId) : null;
        const after = (a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
        const inSection = marks.filter(m => (!heading || after(heading, m)) && (!next || after(m, next)));
        this._stepMarks = terms.length === 0 ? [] : (inSection.length > 0 ? inSection : marks);
        const from = this._startAt;
        this._startAt = null;
        const words = this._q === '' ? [] : GuideSearch.terms(this.guide, this._q);
        const firstMark = from === 'first' ? this._stepMarks[0]
            : from === 'last' ? this._stepMarks.at(-1)
            : this.nearestMark(this._stepMarks, words);
        this.setCurrent(firstMark ? this._stepMarks.indexOf(firstMark) : -1, false);

        // Pictures are sized in the HTML, so the place doesn't move as they load
        const page = this.el('guide-page');
        if (firstMark) firstMark.scrollIntoView({ block: 'center' });
        else if (heading) heading.scrollIntoView({ block: 'start' });
        else page.scrollTop = 0;
        this.markContents(section.id);
    },

    renderChapterButtons() {
        const chapters = this.guide.chapters;
        const i = chapters.indexOf(this._at.chapter);
        const set = (id, chapter, text) => {
            const button = this.el(id);
            button.hidden = !chapter;
            if (!chapter) return;
            button.dataset.section = chapter.id;
            button.textContent = text(this.chapterName(chapter));
        };
        set('guide-prev-chapter', chapters[i - 1], name => `‹ Previous chapter: ${name}`);
        set('guide-next-chapter', chapters[i + 1], name => `Next chapter: ${name} ›`);
    },

    /** A click in the text: the reader is reading there; mark its section */
    clickedIn(target) {
        const doc = this.el('guide-doc');
        if (!this._at || !doc.contains(target)) return;
        let id = this._at.chapter.id;
        for (const s of this._at.chapter.sections) {
            if (s.level === 1) continue;
            const el = doc.querySelector(`[id="${CSS.escape(s.id)}"]`);
            if (el && (el === target || el.contains(target) || (el.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)) id = s.id;
        }
        this.markContents(id);
    },

    /**
     * The section being read, once the reader scrolls: the one whose
     * heading was last scrolled past a reading line near the top of the
     * page, until the last screenful, where the line slides down to the
     * bottom as the page does, so the short sections at a chapter's end
     * are marked one by one.
     */
    onScroll() {
        const page = this.el('guide-page');
        if (!this._at || !this._byHand) return;
        const box = page.getBoundingClientRect();
        const left = page.scrollHeight - page.clientHeight - page.scrollTop;
        const high = box.top + APP_CONFIG.GUIDE_READING_LINE_PX;
        const line = left >= page.clientHeight ? high : high + (box.bottom - high) * (1 - Math.max(0, left) / page.clientHeight);
        let id = this._at.chapter.id;
        for (const s of this._at.chapter.sections) {
            if (s.level === 1) continue;
            const el = this.el('guide-doc').querySelector(`[id="${CSS.escape(s.id)}"]`);
            if (el && el.getBoundingClientRect().top <= line) id = s.id;
        }
        this.markContents(id);
    },

    /** A click in the chapter: a picture opens full size; a link to a
     * section moves there; a web link opens in the browser */
    onDocClick(e) {
        const img = e.target.closest('figure.shot img');
        if (img) {
            this.openZoom(img);
            return;
        }
        const a = e.target.closest('a');
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute('href') ?? '';
        if (href.startsWith('#')) this.go(href.slice(1));
        else if (/^https?:/.test(href)) UIManager.openExternal(href, href);
    },

    // ── Stepping through the matches ──────────────────────────────────

    setCurrent(i, scroll) {
        for (const m of this.el('guide-doc').querySelectorAll('mark.now')) m.classList.remove('now');
        this._stepAt = i;
        const mark = this._stepMarks[i];
        if (mark) {
            mark.classList.add('now');
            if (scroll) mark.scrollIntoView({ block: 'center' });
        }
        const result = this._hits.findIndex(h => h.section.id === this._at.section.id);
        this.el('guide-step-count').textContent = (i >= 0 ? `Match ${i + 1} of ${this._stepMarks.length}` : 'No match here')
            + (result >= 0 ? ` · Result ${result + 1} of ${this._hits.length}` : '');
    },

    step(dir) {
        const hits = this._hits;
        if (hits.length === 0) return;
        const i = this._stepAt + dir;
        if (i >= 0 && i < this._stepMarks.length) {
            this.setCurrent(i, true);
            return;
        }
        // Past this section's matches: the next (or previous) result, round the ends
        const result = hits.findIndex(h => h.section.id === this._at.section.id);
        const r = result === -1 ? (dir > 0 ? 0 : hits.length - 1) : (result + dir + hits.length) % hits.length;
        if (hits[r].section.id === this._at.section.id) {
            this.setCurrent(dir > 0 ? 0 : this._stepMarks.length - 1, true);
            return;
        }
        this._startAt = dir > 0 ? 'first' : 'last';
        this.go(hits[r].section.id, this._q);
    },

    /**
     * Wrap each occurrence of `terms` (lower case) in the text under
     * `root` in <mark>; returns the marks, in page order. Each knows its
     * term and where it starts in the page's text, for nearestMark.
     */
    markText(root, terms) {
        if (terms.length === 0) return [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const nodes = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
        const marks = [];
        let offset = 0;
        for (const node of nodes) {
            let rest = node;
            let pos = offset;
            offset += node.data.length;
            for (;;) {
                const low = rest.data.toLowerCase();
                let at = -1;
                let len = 0;
                for (const t of terms) {
                    const i = GuideSearch.wordAt(low, t);
                    if (i !== -1 && (at === -1 || i < at)) {
                        at = i;
                        len = t.length;
                    }
                }
                if (at === -1) break;
                const hit = rest.splitText(at);
                rest = hit.splitText(len);
                const mark = document.createElement('mark');
                mark.dataset.term = hit.data.toLowerCase();
                mark.dataset.at = String(pos + at);
                pos += at + len;
                hit.replaceWith(mark);
                mark.append(hit);
                marks.push(mark);
            }
        }
        return marks;
    },

    /** Where to take the reader among `marks`: the first mark of the
     * shortest stretch of text holding every one of `terms`; else the first */
    nearestMark(marks, terms) {
        if (terms.length < 2) return marks[0];
        const places = [];
        for (const mark of marks) {
            const term = terms.indexOf(mark.dataset.term ?? '');
            const start = Number(mark.dataset.at);
            if (term !== -1) places.push({ term, start, end: start + mark.textContent.length, mark });
        }
        const run = GuideSearch.closest(places, terms.length);
        return run ? places[run.first].mark : marks[0];
    },

    // ── Pictures at full size ─────────────────────────────────────────

    openZoom(img) {
        this._zoomFrom = document.activeElement;
        const zoom = this.el('guide-zoom');
        const big = this.el('guide-zoom-img');
        const caption = img.closest('figure')?.querySelector('figcaption')?.textContent.trim() ?? '';
        big.src = img.src;
        big.alt = img.alt;
        this.el('guide-zoom-caption').textContent = caption;
        zoom.hidden = false;
        this.el('guide-zoom-close').focus();
    },

    closeZoom() {
        const zoom = this.el('guide-zoom');
        if (!zoom || zoom.hidden) return;
        zoom.hidden = true;
        this._zoomFrom?.focus();
        this._zoomFrom = null;
    },

    /**
     * The HTML of section `id` in a chapter's HTML, for the help popup: its
     * heading and what follows, up to the next heading of the same or a
     * higher level. A chapter's own id gives the whole chapter. Null when
     * it isn't there.
     */
    sectionHtml(chapterHtml, id) {
        const template = document.createElement('template');
        template.innerHTML = chapterHtml;
        const nodes = [...template.content.childNodes];
        const level = n => (n.nodeType === Node.ELEMENT_NODE ? /^H([1-6])$/.exec(n.tagName)?.[1] : undefined);
        const start = nodes.findIndex(n => n.nodeType === Node.ELEMENT_NODE && n.id === id);
        if (start === -1 || level(nodes[start]) === undefined) return null;
        const own = Number(level(nodes[start]));
        const out = [nodes[start]];
        for (const n of nodes.slice(start + 1)) {
            const l = level(n);
            if (l !== undefined && Number(l) <= own) break;
            out.push(n);
        }
        const box = document.createElement('div');
        box.append(...out);
        return box.innerHTML;
    },
};
