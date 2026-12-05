import { describe, expect, it } from 'vitest'

import { renderChange } from '../../../../cli/html/client/render-change'
import { squashHtml } from '../../../helpers/squash-html'

describe('renderChange', () => {
  it('shows the range before and after the change on one line', () => {
    let source = 'if (a <\n  b) {}'

    expect(
      squashHtml(
        renderChange(source, { replacement: 'a <= b', start: 4, end: 11 }),
      ),
    ).toBe(
      squashHtml(
        '<span class="change"><span class="before">a <del>&lt;</del> b</span><span class="arrow" aria-label="becomes">→</span><span class="after">a <ins>&lt;=</ins> b</span></span>',
      ),
    )
  })

  it('shows a removal as removed', () => {
    expect(
      squashHtml(renderChange('call()', { replacement: '', start: 0, end: 6 })),
    ).toContain(squashHtml('<span class="removed">removed</span>'))
  })

  it('shows the focus of a removal', () => {
    expect(
      squashHtml(
        renderChange('[a, b]', {
          focus: { replacement: '', start: 4, end: 5 },
          replacement: '',
          start: 2,
          end: 5,
        }),
      ),
    ).toContain(squashHtml('<span class="before"><del>b</del></span>'))
  })

  it('shows the focus of a long range, and cuts long text', () => {
    let pattern = `/${'a'.repeat(70)}b/`
    let focused = renderChange(pattern, {
      focus: { replacement: '', start: 71, end: 72 },
      replacement: `/${'a'.repeat(70)}/`,
      end: pattern.length,
      start: 0,
    })
    let cut = renderChange(pattern, {
      end: pattern.length,
      replacement: 'x',
      start: 0,
    })

    expect(squashHtml(focused)).toContain(
      squashHtml('<span class="before"><del>b</del></span>'),
    )
    expect(squashHtml(cut)).toContain(
      squashHtml(`<span class="before"><del>/${'a'.repeat(62)}…</del></span>`),
    )
  })

  it('keeps the changed operator when both sides have long common context', () => {
    let expression = `${'cart.order.'.repeat(8)}total`
    let tail = 'limit && order.isValid'.repeat(4)
    let source = `${expression} < ${tail}`
    let markup = renderChange(source, {
      replacement: `${expression} <= ${tail}`,
      end: source.length,
      start: 0,
    })

    expect(markup).toContain('total <del>&lt;</del> limit')
    expect(markup).toContain('total <ins>&lt;=</ins> limit')
    expect(markup).not.toContain(expression)
    expect(markup).not.toContain(tail)
  })
})
