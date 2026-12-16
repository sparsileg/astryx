/**
 * help-popup.js
 * F1, or ? → Help for this screen: the User Guide's section for where you
 * are, over whatever is open, a dialog too (Issue #496, after Kansha's).
 * Closing it leaves everything as it was. Links move within it, with
 * its own Back; Open in the User Guide goes to the guide's view, except
 * over a dialog, so nothing typed there is lost.
 */

const HelpPopup = {
    /** The sections shown, the last now; empty when closed */
    _trail: [],
    _overDialog: false,
    /** What had the focus, given back on closing */
    _from: null,

    el(id) {
        return document.getElementById(id);
    },

    isOpen() {
        return this._trail.length > 0;
    },

    init() {
        this.el('help-popup-back').addEventListener('click', () => this.back());
        this.el('help-popup-close').addEventListener('click', () => this.close());
        this.el('help-popup-open').addEventListener('click', () => this.openInGuide());
        this.el('help-popup').addEventListener('click', e => {
            if (e.target === e.currentTarget) this.close();
        });
        this.el('help-popup-body').addEventListener('click', e => this.onClick(e));
        // Capturing, so the popup has the keys before the dialog under it:
        // Escape closes the popup alone, and Tab stays inside it
        window.addEventListener('keydown', e => {
            if (e.key === 'F1') {
                e.preventDefault();
                this.openForHere();
                return;
            }
            if (!this.isOpen()) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                this.close();
            } else if (e.key === 'Tab') {
                this.keepTabInside(e);
            }
        }, true);
    },

    /** Help for the view showing, or for the dialog open */
    openForHere() {
        const dialogOpen = document.getElementById('modal')?.classList.contains('active') ?? false;
        this.open(GuideManager.helpSection(App.currentViewName, dialogOpen ? UIManager.currentModal : null), dialogOpen);
    },

    open(section, overDialog) {
        if (!this.isOpen()) this._from = document.activeElement;
        this._trail = [section];
        this._overDialog = overDialog;
        this.el('help-popup').hidden = false;
        this.el('help-popup-content').focus();
        this.draw();
    },

    /** A link in the popup: the section it names, in the popup */
    go(section) {
        if (section !== this._trail.at(-1)) this._trail.push(section);
        this.draw();
    },

    back() {
        if (this._trail.length > 1) this._trail.pop();
        this.draw();
    },

    close() {
        if (!this.isOpen()) return;
        this._trail = [];
        this.el('help-popup').hidden = true;
        this._from?.focus();
        this._from = null;
    },

    openInGuide() {
        const section = this._trail.at(-1);
        this.close();
        window.location.hash = GuideView.hashFor(section);
    },

    async draw() {
        const id = this._trail.at(-1);
        const title = this.el('help-popup-title');
        const body = this.el('help-popup-body');
        this.el('help-popup-back').hidden = this._trail.length < 2;
        this.el('help-popup-open').hidden = this._overDialog;
        const guide = await GuideManager.load();
        // Closed, or moved on, while the guide was read
        if (id !== this._trail.at(-1)) return;
        const at = guide ? GuideSearch.findSection(guide, id) : null;
        const html = at ? GuideView.sectionHtml(at.chapter.html, id) : null;
        title.textContent = at?.section.title ?? 'User Guide';
        if (guide === null) {
            body.textContent = `The User Guide could not be read: ${GuideManager.error}`;
        } else if (html === null) {
            body.textContent = 'This part of the User Guide was not found.';
        } else {
            body.innerHTML = html;
        }
        body.scrollTop = 0;
    },

    onClick(e) {
        const a = e.target.closest('a');
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute('href') ?? '';
        if (href.startsWith('#')) this.go(href.slice(1));
        else if (/^https?:/.test(href)) UIManager.openExternal(href, href);
    },

    keepTabInside(e) {
        const content = this.el('help-popup-content');
        const focusable = [...content.querySelectorAll('button, a[href]')].filter(el => !el.hidden && el.offsetParent !== null);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable.at(-1);
        const inside = content.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) {
            e.preventDefault();
            e.stopPropagation();
            last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
            e.preventDefault();
            e.stopPropagation();
            first.focus();
        } else {
            // Inside and not at an end: the browser moves it; the dialog under mustn't
            e.stopPropagation();
        }
    },
};
