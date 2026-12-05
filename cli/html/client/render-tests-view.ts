import type { TestsFilter } from '../../../types/html/tests-filter'
import type { ReportIndex } from '../../../types/html/report-index'

import { renderTestsTable } from './render-tests-table'
import { getTestGroups } from './get-test-groups'
import { html } from './html'

/**
 * Groups of tests the page can show.
 */
type TestFilter = TestsFilter['group']

/**
 * Groups in the order of the filter.
 */
const ORDER: TestFilter[] = ['all', 'survivors', 'none', 'slowest']

/**
 * Labels of the groups.
 */
const LABELS: Record<TestFilter, string> = {
  survivors: 'Reach survivors',
  none: 'Reach no mutant',
  slowest: 'Slowest',
  all: 'All',
}

/**
 * Renders the page of the tests of the dry run: a filter for every test, the
 * tests that reach survivors, the ones that reach no mutant and the slowest
 * ones, and the table of the group with each test's file, time, how many
 * mutants it reaches, kills first and reaches as survivors. Tests are listed by
 * survivors, then by mutants reached; the slowest by time. The columns take the
 * widths of every test, so a group does not move them. Past the limit a button
 * shows more; the test the search opened is marked.
 *
 * @param index - Index of the report.
 * @param shown - Group, number of rows and the test to mark.
 * @returns HTML of the page.
 */
export function renderTestsView(
  index: ReportIndex,
  shown: TestsFilter,
): string {
  let { group: filter } = shown
  let groups = getTestGroups(index.report.tests)
  let buttons = ORDER.map(
    key =>
      html`<button
        class="segment-button"
        type="button"
        data-tests-filter="${key}"
        aria-pressed="${filter === key}"
      >
        ${LABELS[key]} <span class="count">${groups[key].length}</span>
      </button>`,
  ).join('')
  return html`<div class="page container">
    <div class="section-head">
      <div>
        <h1 class="title">Tests</h1>
        <p class="lead">
          What each test of the dry run reaches. A test that reaches survivors
          runs the changed code and still passes: its assertions are the ones to
          sharpen.
        </p>
      </div>
      <div
        class="segmented"
        role="group"
        aria-label="Show"
      >
        ${buttons}
      </div>
    </div>
    <div
      class="card table-wrap"
      id="tests-table"
    >
      ${renderTestsTable(index, shown)}
    </div>
  </div>`
}
