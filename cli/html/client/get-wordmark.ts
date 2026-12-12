import wordmark from '../wordmark.svg?raw'

/**
 * Returns the wordmark of the docs for the header of the report, with the class
 * the report sizes it by and hidden from assistive technology, since its link
 * has a label.
 *
 * @returns SVG markup of the wordmark.
 */
export function getWordmark(): string {
  return wordmark
    .trim()
    .replace('<svg', '<svg class="wordmark" aria-hidden="true"')
}
