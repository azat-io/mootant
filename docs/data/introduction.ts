/**
 * Four of the seven mutants of `getDiscount` in the sample shop, as `mootant
 * list src/discount.ts` lists them, and the result of every test on each one:
 * `fail`, `pass`, or null for a test that does not reach the changed line. Each
 * test was run on each mutant. The last test is made up and is not in the
 * shop.
 */
export const MUTANT_MATRIX = {
  mutants: [
    {
      summary:
        'The two versions differ only for an order of exactly 100, and no test uses one. Every test passes, so the mutant survives.',
      after: '  if (total > 100 || isMember) {',
      results: ['pass', 'pass', 'pass', 'pass'],
      mutator: 'comparison-operator',
      id: 'boundary',
      line: 2,
    },
    {
      summary:
        'An order of 99 now gets 10% off, so the test of small orders fails and the mutant is killed.',
      after: '  if (total >= 99 || isMember) {',
      results: ['pass', 'pass', 'fail', 'pass'],
      mutator: 'comparison-operator',
      id: 'limit',
      line: 2,
    },
    {
      summary:
        'Members now get 500 off an order of 50 instead of 5, so both tests that expect a discount fail. The last test still passes: 1500 off is not negative.',
      results: ['fail', 'fail', null, 'pass'],
      after: '    return total / 0.1',
      mutator: 'arithmetic-operator',
      id: 'division',
      line: 3,
    },
    {
      summary:
        'Small orders now get 1 off, so the test of small orders fails. The other tests never reach this line.',
      results: [null, null, 'fail', null],
      mutator: 'number-literal',
      after: '  return 1',
      id: 'return',
      line: 5,
    },
  ],
  tests: [
    {
      call: 'getDiscount(50, true)',
      name: 'gives members 10% off',
      expected: '5',
    },
    {
      name: 'gives large orders 10% off',
      call: 'getDiscount(250, false)',
      expected: '25',
    },
    {
      name: 'keeps the full price of small orders',
      call: 'getDiscount(99, false)',
      expected: '0',
    },
    {
      name: 'never gives a negative discount',
      call: 'getDiscount(150, false)',
      expected: '≥ 0',
    },
  ],
  caption:
    'Four of the seven mutants that Mootant makes in getDiscount, with every test run on every mutant. The last test is made up. Mootant itself stops testing a mutant once a test file catches it, and its report names one test that killed each mutant.',
  code: [
    'export function getDiscount(total: number, isMember: boolean): number {',
    '  if (total >= 100 || isMember) {',
    '    return total * 0.1',
    '  }',
    '  return 0',
    '}',
  ],
  file: 'src/discount.ts',
}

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
