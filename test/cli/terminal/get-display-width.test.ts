import { describe, expect, it } from 'vitest'

import {
  getGraphemeWidth,
  getDisplayWidth,
  splitGraphemes,
} from '../../../cli/terminal/get-display-width'
import { stripAnsi } from '../../../cli/terminal/strip-ansi'

/**
 * Every ASCII character, from the controls to DEL.
 */
let ascii = Array.from({ length: 0x80 }, (_, code) =>
  String.fromCodePoint(code),
)

/**
 * Every Latin-1 character beyond ASCII, from the C1 controls to U+00FF.
 */
let latin1 = Array.from({ length: 0x80 }, (_, index) =>
  String.fromCodePoint(0x80 + index),
)

/**
 * Splits text for the reference measure, apart from the module under test, so a
 * later change to `splitGraphemes` cannot change the reference.
 */
let segmenter = new Intl.Segmenter()

/**
 * Measures text the way the grapheme path does: strips color codes, splits the
 * rest into graphemes and adds up their widths.
 *
 * @param text - Text, possibly with colors.
 * @returns Columns of the text.
 */
function measureByGraphemes(text: string): number {
  return Array.from(segmenter.segment(stripAnsi(text)), ({ segment }) =>
    getGraphemeWidth(segment),
  ).reduce((sum, width) => sum + width, 0)
}

describe('getDisplayWidth', () => {
  it('counts plain text, wide characters, emoji and marks by columns', () => {
    expect(getDisplayWidth('abc')).toBe(3)
    expect(getDisplayWidth('大きい')).toBe(6)
    expect(getDisplayWidth('한국어')).toBe(6)
    expect(getDisplayWidth('🎉 x')).toBe(4)
    expect(getDisplayWidth('👍🏽')).toBe(2)
    expect(getDisplayWidth('é')).toBe(1)
    expect(getDisplayWidth('a\u{200B}b')).toBe(2)
    expect(getDisplayWidth('→ ● ✔')).toBe(5)
  })

  it('ignores color codes', () => {
    expect(getDisplayWidth('\u{1B}[31m大\u{1B}[39m')).toBe(2)
  })

  it('counts every ASCII pair and Latin-1 character as the grapheme path does', () => {
    let pairs = ascii.flatMap(first => ascii.map(second => `${first}${second}`))
    let texts = [...ascii, ...latin1, ...pairs]

    expect(
      texts.filter(text => getDisplayWidth(text) !== measureByGraphemes(text)),
    ).toStrictEqual([])
  })

  it('counts space and tilde as one column and controls and DEL as none', () => {
    expect(
      ['', '\u{1F}', ' ', '~', '\u{7F}', 'a\tb'].map(getDisplayWidth),
    ).toStrictEqual([0, 0, 1, 1, 0, 2])
  })

  it('measures colored and mixed text as the grapheme path does', () => {
    let texts = [
      '\u{1B}[2m12:5\u{1B}[22m',
      '\u{1B}[2K12:5',
      'a\u{1B}b',
      'ab\u{1B}[31',
      'x -> y',
      'x → y',
      'e\u{301}',
      'a\u{FE0F}',
      '1\u{FE0F}\u{20E3}',
      '大 abc',
      'abc 大',
    ]

    expect(texts.map(getDisplayWidth)).toStrictEqual(
      texts.map(measureByGraphemes),
    )
  })
})

describe('getGraphemeWidth', () => {
  it('widens a symbol in its picture form', () => {
    expect(getGraphemeWidth('❤')).toBe(1)
    expect(getGraphemeWidth('❤️')).toBe(2)
    expect(getGraphemeWidth('\t')).toBe(0)
  })
})

describe('splitGraphemes', () => {
  it('keeps emoji and joined marks whole', () => {
    expect(splitGraphemes('a👨‍👩‍👧é')).toStrictEqual(['a', '👨‍👩‍👧', 'é'])
  })
})
