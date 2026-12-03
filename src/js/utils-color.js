/**
 * utils-color.js
 * Theme colours for views that compute a colour per data point: read a
 * theme variable, and mix between two of them (Issue #404)
 */

const ColorUtils = {
    /**
     * A theme variable's value, e.g. '--yo-night-best'
     */
    themeColor(name) {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    },

    /**
     * Parse '#rgb', '#rrggbb', '#rrggbbaa', 'rgb(r,g,b)' or 'rgba(r,g,b,a)'
     * into {r, g, b, a}; null for anything else
     */
    parse(color) {
        const s = String(color ?? '').trim();
        let m = s.match(/^#([0-9a-f]{3})$/i);
        if (m) {
            const [r, g, b] = [...m[1]].map(c => parseInt(c + c, 16));
            return { r, g, b, a: 1 };
        }
        m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
        if (m) {
            const n = parseInt(m[1], 16);
            const a = m[2] ? parseInt(m[2], 16) / 255 : 1;
            return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a };
        }
        m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
        if (m) {
            return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
        }
        return null;
    },

    /**
     * The colour a fraction t (0–1) of the way from one colour to another,
     * each channel rounded, as 'rgb(...)', or 'rgba(...)' when not opaque
     */
    mix(from, to, t) {
        const a = this.parse(from);
        const b = this.parse(to);
        if (!a || !b) return from;
        const f = Math.max(0, Math.min(1, t));
        const lerp = (x, y) => x + (y - x) * f;
        const r = Math.round(lerp(a.r, b.r));
        const g = Math.round(lerp(a.g, b.g));
        const bl = Math.round(lerp(a.b, b.b));
        const alpha = lerp(a.a, b.a);
        return alpha === 1 ? `rgb(${r},${g},${bl})` : `rgba(${r},${g},${bl},${alpha})`; // conventions: allow (builds the CSS colour)
    }
};
