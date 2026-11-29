/**
 * Illustrative candidates, showing why Mootant does not run every change.
 */
export const MUTATION_SELECTION = {
  candidates: [
    {
      reason: 'Changes the result at the boundary: total = 100.',
      before: 'total >= 100',
      after: 'total > 100',
      label: 'Run',
      run: true,
    },
    {
      reason: 'Both expressions evaluate to undefined.',
      label: 'Skip · equivalent',
      before: 'void 0',
      after: 'void 1',
      run: false,
    },
    {
      reason: 'Another candidate already produces this exact change.',
      label: 'Skip · duplicate',
      before: 'total >= 100',
      after: 'total > 100',
      run: false,
    },
  ],
  caption:
    'Illustrative candidates. Some other skip rules use heuristics; a skipped change is not always proven equivalent.',
}

/**
 * A small illustrative coverage map, not a measurement of the demo project.
 */
export const TEST_SELECTION = {
  mutants: [
    {
      tests: ['discount.test.ts', 'checkout.test.ts'],
      before: 'total >= 100',
      after: 'total > 100',
      file: 'discount.ts',
      id: 'discount',
    },
    {
      tests: ['tax.test.ts'],
      before: 'price * rate',
      after: 'price / rate',
      file: 'tax.ts',
      id: 'tax',
    },
    {
      tests: ['shipping.test.ts'],
      before: 'weight <= limit',
      after: 'weight < limit',
      file: 'shipping.ts',
      id: 'shipping',
    },
  ],
  caption:
    'Illustrative coverage map. Mootant selects whole test files and stops testing a mutant once a failure catches it.',
  files: [
    'discount.test.ts',
    'tax.test.ts',
    'shipping.test.ts',
    'checkout.test.ts',
  ],
}

/**
 * Default cache behavior for independent modules with stable tracked inputs.
 * Baseline runs are separate from the cached verdict of each mutant.
 */
export const RESULT_CACHE = {
  states: [
    {
      summary: 'No saved verdicts yet. Run the mutants in every file.',
      statuses: ['Run mutants', 'Run mutants', 'Run mutants'],
      baseline: 'Run tests without mutants',
      label: 'First run',
      id: 'first',
    },
    {
      summary: 'Every verdict is cached. The test runner stays closed.',
      statuses: ['Use cache', 'Use cache', 'Use cache'],
      baseline: 'Reuse the saved dry run',
      label: 'No changes',
      id: 'unchanged',
    },
    {
      summary:
        'Run the tests without mutants, then rerun mutants in discount.ts. Reuse the other verdicts.',
      statuses: ['Run mutants', 'Use cache', 'Use cache'],
      baseline: 'Run tests without mutants again',
      label: 'Edit discount.ts',
      id: 'edited',
    },
  ],
  caption:
    'Illustrative independent modules, with all verdicts saved after the first run. Configuration and other tracked inputs stay unchanged.',
  files: ['discount.ts', 'tax.ts', 'shipping.ts'],
}
