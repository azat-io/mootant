import type { ShownChange } from '../../../types/html/shown-change'

import { getChangedRange } from '../../../docs/utils/get-changed-range'
import { escapeHtml } from './escape-html'
import { html } from './html'

/**
 * Longest text of either side of the change before it is cut.
 */
const MAX_LENGTH = 64

/**
 * Characters of leading context to keep when a change needs shortening.
 */
const LEADING_CONTEXT = 12

/**
 * Renders a change on one line as `before → after`, with runs of whitespace
 * folded: the whole range, or its focus when the mutator names one and the
 * range is long or the change removes it, such as an array element with its
 * comma. A removal shows `removed`.
 *
 * @param source - Text of the file.
 * @param change - Range, replacement and focus of the change.
 * @returns HTML of the change.
 */
export function renderChange(source: string, change: ShownChange): string {
  let before = fold(source.slice(change.start, change.end))
  let after = fold(change.replacement)
  if (
    change.focus &&
    (before.length > MAX_LENGTH || change.replacement === '')
  ) {
    before = fold(source.slice(change.focus.start, change.focus.end))
    after = fold(change.focus.replacement)
  }
  let range = getChangedRange(before, after)
  let { prefix } = range
  if (
    Math.max(before.length, after.length) > MAX_LENGTH &&
    prefix.length > LEADING_CONTEXT
  ) {
    prefix = `…${prefix.slice(1 - LEADING_CONTEXT)}`
  }
  let room = MAX_LENGTH - prefix.length
  let suffix = cut(
    range.suffix,
    Math.max(1, room - Math.max(range.before.length, range.after.length)),
  )
  let changeRoom = room - suffix.length
  let removed = escapeHtml(cut(range.before, changeRoom))
  let added = escapeHtml(cut(range.after, changeRoom))
  prefix = escapeHtml(prefix)
  suffix = escapeHtml(suffix)
  return html`<span class="change"
    ><span class="before">${prefix}<del>${removed}</del>${suffix}</span
    ><span
      class="arrow"
      aria-label="becomes"
      >→</span
    ><span class="after"
      >${after === '' ? '<span class="removed">removed</span>' : `${prefix}<ins>${added}</ins>${suffix}`}</span
    ></span
  >`
}

/**
 * Cuts long text with an ellipsis.
 *
 * @param text - Code on one line.
 * @param length - Available characters.
 * @returns Text that fits in the available space.
 */
function cut(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text
}

/**
 * Folds runs of whitespace into single spaces.
 *
 * @param text - Code.
 * @returns Code on one line.
 */
function fold(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim()
}
