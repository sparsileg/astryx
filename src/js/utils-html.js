/**
 * utils-html.js
 * Shared HTML utility functions
 */

const HtmlUtils = {
    /**
     * Escape a string for HTML text content and for an attribute value in
     * double or single quotes: & < > " ' (Issues #178, #337, #362).
     * No DOM use, so the HTML builders can be tested under Node.
     */
    escapeHtml(text) {
        if (text === null || text === undefined) return '';
        return String(text).replace(/[&<>"']/g, c => HtmlUtils.ENTITIES[c]);
    },

    /**
     * Select a text box's whole contents on entering it, so typing replaces
     * them. The click that focused the box would clear the selection on
     * mouseup, as the desktop app's webview does (Issue #474).
     */
    selectOnEntry(input) {
        let justFocused = false;
        input.addEventListener('focus', () => {
            input.select();
            justFocused = true;
        });
        input.addEventListener('mouseup', (e) => {
            if (justFocused) e.preventDefault();
            justFocused = false;
        });
        input.addEventListener('blur', () => { justFocused = false; });
    },

    ENTITIES: { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
};
