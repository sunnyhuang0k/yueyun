import { describe, expect, it } from 'vitest';

// Chrome 74 is the factory web engine on old phones without Google
// services.  Vite lowers syntax such as optional chaining, but it does
// not translate browser APIs or CSS properties.
const files = import.meta.glob<string>(['../**/*.{vue,css,ts}', '!./**'], { query: '?raw', import: 'default', eager: true });

const TOO_RECENT: Array<[RegExp, string]> = [
  [/(^|[{;])\s*inset:/m, 'inset (Chrome 87): use top / right / bottom / left'],
  [/(^|[{;])\s*(margin|padding)-(inline|block): /m, 'logical spacing (Chrome 87): use physical sides'],
  [/(^|[{;])\s*(translate|rotate|scale): /m, 'individual transforms (Chrome 104): use transform'],
  [/(^|[{;])\s*aspect-ratio:/m, 'aspect-ratio (Chrome 88): set width and height'],
  [/:\s*(min|max|clamp)\(/m, 'CSS min(), max(), clamp() (Chrome 79)'],
  [/\.at\(/, 'at() (Chrome 92): use an index'],
  [/\bfile\.text\(/i, 'File.text() (Chrome 76): use FileReader'],
  [/structuredClone\(|\.replaceAll\(|Object\.hasOwn\(|\.findLast(Index)?\(|\.to(Sorted|Reversed|Spliced)\(/, 'recent JavaScript library calls'],
  [/:has\(/, ':has() (Chrome 105): use :focus-within or state classes'],
];

describe('old web engines', () => {
  it('finds the sources', () => {
    expect(Object.keys(files).length).toBeGreaterThan(30);
  });

  it.each(TOO_RECENT)('has no %s: %s', (pattern) => {
    const css = pattern.flags === 'm';
    const offenders = Object.keys(files).filter((name) => !(css && name.endsWith('.ts')) && pattern.test(files[name].replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')));
    expect(offenders).toEqual([]);
  });

  it('gives a vh value before each dvh, svh or lvh one (Chrome 108)', () => {
    const offenders = Object.entries(files)
      .filter(([name]) => name.endsWith('.css') || name.endsWith('.vue'))
      .flatMap(([name, source]) =>
        Array.from(source.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)).flatMap(([, selector, body]) =>
          Array.from(body.matchAll(/(?:^|;)\s*([a-z-]+):[^;]*\d[dsl]vh/g))
            .filter((found) => !new RegExp(`(?:^|;)\\s*${found[1]}:[^;]*\\dvh`).test(body.slice(0, found.index)))
            .map((found) => `${name}: ${selector.trim()} ${found[1]}`),
        ),
      );
    expect(offenders).toEqual([]);
  });

  it('does not use gap in flex layouts (Chrome 84 and earlier)', () => {
    const offenders = Object.entries(files)
      .filter(([name]) => name.endsWith('.css') || name.endsWith('.vue'))
      .flatMap(([name, source]) =>
        Array.from(source.matchAll(/([^{}]+)\{([^{}]*)\}/g))
          .filter(([, , body]) => /display:\s*(inline-)?flex/.test(body) && /(?:^|;)\s*(?:row-|column-)?gap:/.test(body))
          .map(([, selector]) => `${name}: ${selector.trim()}`),
      );
    expect(offenders).toEqual([]);
  });
});
