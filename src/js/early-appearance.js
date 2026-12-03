/**
 * early-appearance.js
 * Applies the saved theme and font size before first paint, so a Night
 * start never shows the Dark theme first (Issue #411). Loaded in <head>,
 * right after config.js and the theme's <link>: the CSP allows no inline
 * script.
 *
 * Settings stay the source of truth. This reads only a copy SettingsManager
 * keeps in localStorage, written at every start-up and whenever the theme or
 * font size changes. Without a usable copy (the very first start, cleared
 * site data) the page starts as index.html has it, Dark at the default size,
 * until App.init applies the stored settings.
 */

const EarlyAppearance = {
    STORAGE_KEY: 'appearance',

    themeHref(theme) {
        return `css/themes/${theme}.css`;
    },

    /** Keep the copy in step with the settings */
    write(theme, fontSizePx) {
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify({ theme, fontSizePx }));
    },

    /** The copy, or {} when there is none or it isn't JSON */
    read() {
        try {
            return JSON.parse(localStorage.getItem(this.STORAGE_KEY)) ?? {};
        } catch {
            return {};
        }
    },

    /** Apply each part of the copy that names a known theme or an offered size */
    apply() {
        const { theme, fontSizePx } = this.read();
        if (APP_CONFIG.THEMES.includes(theme)) {
            document.getElementById('theme-css').href = this.themeHref(theme);
        }
        if (Number.isInteger(fontSizePx) && fontSizePx >= APP_CONFIG.FONT_SIZE_MIN_PX && fontSizePx <= APP_CONFIG.FONT_SIZE_MAX_PX) {
            document.documentElement.style.fontSize = `${fontSizePx}px`;
        }
    }
};

EarlyAppearance.apply();
