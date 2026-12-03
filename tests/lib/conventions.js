/**
 * conventions.js
 * Counts breaks of CLAUDE.md's coding rules in the app's source, by regex
 * over each line (Issue #454). Used by conventions.test.js, which holds the
 * counts of each file to a baseline that only goes down.
 *
 * A line that is a deliberate exception ends with `conventions: allow`
 * (in a `//` or `<!-- -->` comment) and is not counted.
 */

const fs = require('node:fs');
const path = require('node:path');

const SRC_DIR = path.join(__dirname, '..', '..', 'src');
const ALLOW = 'conventions: allow';

/** Each pattern's regex runs over one line of code, comments removed. `files`
 *  limits it to files that match; `skip` exempts files. */
const PATTERNS = {
    // style="..." with no ${...} inside: a style that could be a CSS class
    staticStyleAttr: { regex: /\bstyle=(["'])(?:(?!\1)(?!\$\{).)*\1/g },
    cssText: { regex: /\.style\.cssText\s*(?:\+)?=/g },
    // el.style.color = 'red' (a literal, not computed)
    styleLiteral: { regex: /\.style\.[A-Za-z]+\s*=\s*(?:'[^'$]*'|"[^"$]*"|`[^`$]*`)\s*[;,)]?/g },
    // #rgb, #rrggbb, #rrggbbaa or rgb(/rgba( in a string; not issue numbers (#227)
    colourLiteral: { regex: /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])|\brgba?\(/g, skip: /(^|\/)(config|session-report-pdf)\.js$/ },
    orNumber: { regex: /\|\|\s*-?\d/g },
    // setTimeout/setInterval whose delay is a number other than 0
    literalDelay: { regex: /\b(?:setTimeout|setInterval)\s*\((?:[^()]|\([^()]*\))*,\s*(?!0\s*\))\d[\d_]*\s*\)/g },
    consoleLog: { regex: /\bconsole\.log\s*\(/g, skip: /(^|\/)config\.js$/ },
};
// Files exempt from a pattern, with the reason (a whole file, where a line
// comment on every line would only be noise):
//  - colourLiteral in session-report-pdf.js: the report's PDF palette; a PDF
//    is white paper and has no theme to take colours from.
//  - colourLiteral in seqplan-view.js: the sequence plan PDF's palette, the same.
const FILE_ALLOW = { colourLiteral: [/(^|\/)seqplan-view\.js$/] };
const HTML_PATTERNS = ['staticStyleAttr'];

function listFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
        entry.isDirectory() ? listFiles(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
}

/** Lines of code from a JS file: comments blanked, other text kept, with
 *  the number each came from. Strings are not parsed: a `//` inside a URL
 *  string stays, which only loses the rest of that line's comment. */
function codeLines(text, isJs) {
    const result = [];
    let inBlock = false;
    text.split('\n').forEach((raw, i) => {
        if (raw.includes(ALLOW)) return;
        let line = raw;
        if (isJs) {
            if (inBlock) {
                const end = line.indexOf('*/');
                if (end < 0) return;
                line = line.slice(end + 2);
                inBlock = false;
            }
            line = line.replace(/\/\*.*?\*\//g, '');
            const start = line.indexOf('/*');
            if (start >= 0) { inBlock = true; line = line.slice(0, start); }
            line = line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1');
        } else {
            line = line.replace(/<!--.*?-->/g, '');
        }
        result.push({ number: i + 1, line });
    });
    return result;
}

/** { 'js/file.js': { pattern: [line numbers] } }, only files with hits */
function scan() {
    const files = listFiles(path.join(SRC_DIR, 'js')).filter(f => f.endsWith('.js'));
    files.push(path.join(SRC_DIR, 'index.html'));
    const found = {};
    for (const file of files) {
        const rel = path.relative(SRC_DIR, file).split(path.sep).join('/');
        const isJs = file.endsWith('.js');
        const names = isJs ? Object.keys(PATTERNS) : HTML_PATTERNS;
        const lines = codeLines(fs.readFileSync(file, 'utf8'), isJs);
        for (const name of names) {
            const { regex, skip } = PATTERNS[name];
            if (skip && skip.test(rel)) continue;
            if ((FILE_ALLOW[name] ?? []).some(re => re.test(rel))) continue;
            for (const { number, line } of lines) {
                const hits = line.match(regex);
                if (!hits) continue;
                if (name === 'colourLiteral' && /\bIssue\s*#|\bissue\s*#/.test(line)) continue;
                for (let k = 0; k < hits.length; k++) {
                    ((found[rel] ??= {})[name] ??= []).push(number);
                }
            }
        }
    }
    return found;
}

module.exports = { scan, PATTERNS };
