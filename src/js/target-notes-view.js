/**
 * target-notes-view.js
 * Imaging notes on a target (Issue #530): the Imaging Notes section of
 * Target Details, and the marker beside the names of targets that have one
 */

const TargetNotesView = {
    // The marker, a page with a cut corner on a square MARKER_SIZE a side:
    // outlined with two lines of text for Astryx's note, solid for the user's
    MARKER_SIZE: 12,
    MARKER_LINE_WIDTH: 1.1,
    MARKER_PATHS: {
        astryx: 'M2.5 1 H7 L9.5 3.5 V11 H2.5 Z M4.5 5.5 H7.5 M4.5 8 H7.5',
        mine: 'M2.5 1 H7 L9.5 3.5 V11 H2.5 Z'
    },

    /**
     * A click on a marker opens its target's details, whatever a click on
     * the name beside it does
     */
    init() {
        document.addEventListener('click', (e) => {
            const marker = e.target.closest?.('.target-note-marker');
            if (!marker) return;
            e.preventDefault();
            e.stopPropagation();
            const target = DataManager.getTarget(marker.parentElement.dataset.noteTarget);
            if (target) UIManager.openObjectDetailModal(target);
        }, true);
    },

    /** Which note a target's marker stands for: 'mine', 'astryx' or null */
    markerKind(target) {
        if (DataManager.getMyNotes(target).length > 0) return 'mine';
        return DataManager.getAstryxNote(target) ? 'astryx' : null;
    },

    /** The place for a target's marker, empty when it has no note */
    markerHtml(target) {
        return `<span class="target-note-place" data-note-target="${HtmlUtils.escapeHtml(target.object)}">${this._markerIconHtml(target)}</span>`;
    },

    _markerIconHtml(target) {
        const kind = this.markerKind(target);
        if (!kind) return '';
        const title = kind === 'astryx' ? "Astryx's note"
            : DataManager.getAstryxNote(target) ? "Your note and Astryx's" : 'Your note';
        const icon = `<svg viewBox="0 0 ${this.MARKER_SIZE} ${this.MARKER_SIZE}" aria-hidden="true"><path d="${this.MARKER_PATHS[kind]}" fill="${kind === 'mine' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${this.MARKER_LINE_WIDTH}" stroke-linejoin="round"/></svg>`;
        return `<span class="target-note-marker" role="img" aria-label="${title}" title="${title}">${icon}</span>`;
    },

    /**
     * Draw a target's marker on a chart, over the band its label has, when
     * it has a note. x and y are its top left corner
     */
    drawMarker(ctx, target, x, y, { text, labelBand }) {
        const kind = this.markerKind(target);
        if (!kind) return;
        const size = SettingsManager.scaledPx(this.MARKER_SIZE);
        const path = new Path2D(this.MARKER_PATHS[kind]);
        ctx.save();
        ctx.fillStyle = labelBand;
        ctx.fillRect(x, y, size, size);
        ctx.translate(x, y);
        ctx.scale(size / this.MARKER_SIZE, size / this.MARKER_SIZE);
        ctx.fillStyle = text;
        ctx.strokeStyle = text;
        ctx.lineWidth = this.MARKER_LINE_WIDTH;
        ctx.stroke(path);
        if (kind === 'mine') ctx.fill(path);
        ctx.restore();
    },

    /** Redraw the markers on the page in place, after a note changes */
    refreshMarkers() {
        document.querySelectorAll('[data-note-target]').forEach(place => {
            const target = DataManager.getTarget(place.dataset.noteTarget);
            if (target) place.innerHTML = this._markerIconHtml(target);
        });
    },

    /**
     * Fill the Imaging Notes section of Target Details: Astryx's note, then
     * the user's own
     * @param {Object} target
     * @param {Element} section - the section's content
     * @param {string|null} editing - designation of the note being written
     */
    render(target, section, editing = null) {
        section.innerHTML = '';
        const astryxNote = DataManager.getAstryxNote(target);
        if (astryxNote) {
            section.appendChild(this._noteCard({
                target, designation: astryxNote.designation, heading: 'Astryx',
                className: 'target-note-astryx', bodyHtml: this.astryxNoteHtml(astryxNote.text)
            }));
        }

        const myNotes = DataManager.getMyNotes(target);
        for (const note of myNotes) {
            if (note.designation === editing) {
                section.appendChild(this._editor(target, section, note));
                continue;
            }
            const card = this._noteCard({
                target, designation: note.designation, heading: 'My Note',
                className: 'target-note-mine', bodyHtml: HtmlUtils.escapeHtml(note.text),
                alwaysNamed: myNotes.length > 1
            });
            card.querySelector('.target-note-header').appendChild(
                this._button('Edit', 'btn-secondary target-note-edit', () => this.render(target, section, note.designation)));
            section.appendChild(card);
        }

        if (myNotes.length === 0) {
            section.appendChild(editing !== null
                ? this._editor(target, section, { designation: editing, text: '' })
                : this._button('Add My Note', 'btn-secondary target-note-add', () => this.render(target, section, target.object)));
        }
        section.querySelector('textarea')?.focus();
        this._offerShowMore(section);
    },

    /** Astryx's note as HTML: a paragraph a line, and a list of its "- " lines */
    astryxNoteHtml(text) {
        const BULLET = '- ';
        let html = '';
        let inList = false;
        for (const line of text.split('\n')) {
            const isBullet = line.startsWith(BULLET);
            if (isBullet !== inList) html += isBullet ? '<ul>' : '</ul>';
            inList = isBullet;
            if (isBullet) html += `<li>${HtmlUtils.escapeHtml(line.slice(BULLET.length))}</li>`;
            else if (line.trim() !== '') html += `<p>${HtmlUtils.escapeHtml(line)}</p>`;
        }
        return inList ? `${html}</ul>` : html;
    },

    _button(label, className, onClick) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `${className} btn-sm`;
        button.textContent = label;
        button.addEventListener('click', onClick);
        return button;
    },

    /**
     * One note to read. A note written for a twin says so, and so does each
     * of several, alwaysNamed
     */
    _noteCard({ target, designation, heading, className, bodyHtml, alwaysNamed = false }) {
        const card = document.createElement('div');
        card.className = `target-note ${className}`;
        card.innerHTML = `
            <div class="target-note-header"><span class="target-note-heading">${heading}</span></div>
            <div class="target-note-text">${bodyHtml}</div>`;
        if (alwaysNamed || DataManager.currentTargetName(designation) !== target.object) {
            const writtenFor = document.createElement('p');
            writtenFor.className = 'detail-note';
            writtenFor.textContent = `Written for ${designation}`;
            card.appendChild(writtenFor);
        }
        return card;
    },

    /** Cut each long note to its first lines, with Show more under it */
    _offerShowMore(section) {
        section.querySelectorAll('.target-note-text').forEach(text => {
            text.classList.add('target-note-short');
            if (text.scrollHeight <= text.clientHeight) {
                text.classList.remove('target-note-short');
                return;
            }
            const button = this._button('Show more', 'btn-secondary target-note-more', () => {
                const short = text.classList.toggle('target-note-short');
                button.textContent = short ? 'Show more' : 'Show less';
            });
            text.after(button);
        });
    },

    _editor(target, section, { designation, text }) {
        const editor = document.createElement('div');
        editor.className = 'target-note target-note-mine';
        editor.innerHTML = `
            <div class="target-note-header"><label class="target-note-heading" for="target-note-textarea">My Note</label></div>
            <textarea id="target-note-textarea" rows="6"></textarea>
            <div class="target-note-actions"></div>`;
        const textarea = editor.querySelector('textarea');
        textarea.value = text;

        const save = this._button('Save', 'btn-primary target-note-save', async () => {
            save.disabled = true;
            try {
                await DataManager.saveMyNote(designation, textarea.value);
            } catch (error) {
                // What was typed stays in the box, to save again
                console.error('Failed to save the note:', error);
                UIManager.showToast('The note could not be saved', 'error');
                save.disabled = false;
                return;
            }
            UIManager.markDataChanged();
            this.render(target, section);
            this.refreshMarkers();
            document.dispatchEvent(new CustomEvent('target-notes-updated'));
        });
        editor.querySelector('.target-note-actions').append(
            save, this._button('Cancel', 'btn-secondary target-note-cancel', () => this.render(target, section)));
        return editor;
    }
};
