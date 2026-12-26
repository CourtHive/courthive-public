import { describe, expect, it } from 'vitest';

/**
 * Guards for Mentat's design standards (`standards/design-standards.md`), as TMX has them:
 *   - no raw colour outside the token files (section 1),
 *   - every theme token this app reads is defined (section 1: a missing token paints its fallback, or nothing),
 *   - text sizes in rem, not px (section 6).
 */

/**
 * The files are listed by Vite's glob (keys only: nothing is imported) and read with Node's `fs`. Not `?raw`:
 * Vitest hands a stylesheet to `?raw` as an empty string unless it is set to process CSS, and a guard reading
 * empty stylesheets passes for the wrong reason. `fs` is loaded at run time because the app's type check has
 * no Node types, and adding them would change the types of the whole app (`setTimeout`, for one).
 */
const { readFileSync } = (await import(/* @vite-ignore */ `node:${'fs'}`)) as {
  readFileSync: (path: URL, encoding: 'utf8') => string;
};
const ROOT = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), 'utf8');
const SOURCE_PATHS = Object.keys(
  import.meta.glob(['/src/**/*.{css,ts,svelte}', '!/src/**/*.test.ts', '!/src/**/__tests__/**']),
).map((path) => path.replace(/^\//, ''));
const COMPONENTS_CSS = read('node_modules/courthive-components/dist/courthive-components.css');

/** The only files that may hold a colour value: they define the tokens everything else reads. */
const TOKEN_FILES = new Set(['src/styles/default.css', 'src/styles/darkMode.css']);

/**
 * Tokens read in CSS but set from code through a constant, so no `--name:` or literal `setProperty('--name'`
 * is there to find. Each entry says where it is set; the test fails when an entry is no longer read.
 */
const SET_FROM_CODE: Record<string, string> = {
  '--chp-bracket-rounds': 'services/bracketWidth.ts, BRACKET_ROUNDS_PROPERTY',
  '--chp-bracket-overflow': 'services/bracketWidth.ts, BRACKET_OVERFLOW_PROPERTY',
};

const FILES = SOURCE_PATHS.map((path) => ({
  path,
  // Comments may talk about colours; blank them, keeping line numbers.
  text: read(path).replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' ')),
}));

const RAW_COLOUR = /#[0-9a-fA-F]{3,8}(?![\w-])|\b(?:rgba?|hsla?)\(|(?<![\w-])(?:white|black)(?![\w-])/;
/** In code, only a line that sets a style can paint a colour: `#id` selectors and words elsewhere are not colours. */
const STYLE_LINE = /(?:color|background|border|shadow|outline|fill|stroke)[\w-]*\s*[:=]/i;

function lines(file: { path: string; text: string }) {
  return file.text.split('\n').map((line, index) => ({
    line: file.path.endsWith('.css') ? line : line.replace(/\/\/.*$/, ''),
    at: `${file.path}:${index + 1}`,
  }));
}

describe('design standards', () => {
  it('reads a real source tree', () => {
    // A guard that scans nothing passes for the wrong reason.
    // Names alone are not enough: a stylesheet that reads as empty would pass every check below.
    expect(FILES.length).toBeGreaterThan(100);
    const schedule = FILES.find((file) => file.path === 'src/styles/tournamentSchedule.css');
    expect(schedule?.text).toContain('.chp-schedule-grid');
    expect(FILES.find((file) => file.path === 'src/styles/default.css')?.text).toContain('--chp-shade:');
    expect(COMPONENTS_CSS).toContain('--chc-text-primary:');
  });

  it('keeps raw colours in the token files', () => {
    const found = FILES.filter((file) => !TOKEN_FILES.has(file.path)).flatMap((file) =>
      lines(file)
        .filter(({ line }) => RAW_COLOUR.test(line) && (file.path.endsWith('.css') || STYLE_LINE.test(line)))
        .map(({ line, at }) => `${at}  ${line.trim()}`),
    );
    expect(found).toEqual([]);
  });

  it('finds a raw colour when there is one (the detector works)', () => {
    expect(RAW_COLOUR.test('  color: #fff;')).toBe(true);
    expect(RAW_COLOUR.test('  box-shadow: 0 1px rgba(0, 0, 0, 0.1);')).toBe(true);
    expect(RAW_COLOUR.test('  background: var(--chc-bg-primary, white);')).toBe(true);
    expect(RAW_COLOUR.test('  color: var(--chc-text-primary);')).toBe(false);
  });

  it('defines every theme token it reads', () => {
    const defined = new Set<string>();
    const define = (text: string) => {
      for (const match of text.matchAll(/(--[\w-]+)\s*:/g)) defined.add(match[1]);
      for (const match of text.matchAll(/setProperty\(\s*['"`](--[\w-]+)/g)) defined.add(match[1]);
    };
    define(COMPONENTS_CSS);
    FILES.forEach((file) => define(file.text));

    const read = new Map<string, string>();
    for (const file of FILES) {
      for (const match of file.text.matchAll(/var\(\s*(--[\w-]+)/g)) {
        if (!read.has(match[1])) read.set(match[1], file.path);
      }
    }

    const undefinedTokens = [...read]
      .filter(([token]) => !defined.has(token) && !(token in SET_FROM_CODE))
      .map(([token, path]) => `${token} (read in ${path})`);
    expect(undefinedTokens).toEqual([]);

    const stale = Object.keys(SET_FROM_CODE).filter((token) => !read.has(token));
    expect(stale, 'SET_FROM_CODE entries no longer read anywhere').toEqual([]);
  });

  it('sizes text in rem', () => {
    const found = FILES.flatMap((file) =>
      lines(file)
        .filter(({ line }) => /font-size\s*:\s*[\d.]+px/.test(line) || /fontSize\s*=\s*['"`][\d.]+px/.test(line))
        .map(({ line, at }) => `${at}  ${line.trim()}`),
    );
    expect(found).toEqual([]);
  });
});
