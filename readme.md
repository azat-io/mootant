# Mootant

<a href="https://raw.githubusercontent.com/azat-io/mootant/main/assets/logo-light.svg#gh-light-mode-only">
  <img
    src="https://raw.githubusercontent.com/azat-io/mootant/main/assets/logo-light.svg"
    alt="Mootant Logo"
    align="right"
    width="160"
  />
</a>

<!-- npm:exclude:start -->

<a href="https://raw.githubusercontent.com/azat-io/mootant/main/assets/logo-dark.svg#gh-dark-mode-only">
  <img
    src="https://raw.githubusercontent.com/azat-io/mootant/main/assets/logo-dark.svg"
    alt="Mootant Logo"
    align="right"
    width="160"
  />
</a>

<!-- npm:exclude:end -->

[![Version](https://img.shields.io/npm/v/mootant.svg?color=b8f12a&labelColor=f4f2ec)](https://npmjs.com/package/mootant)
[![Code Coverage](https://img.shields.io/codecov/c/github/azat-io/mootant.svg?color=b8f12a&labelColor=f4f2ec)](https://codecov.io/gh/azat-io/mootant)
[![GitHub License](https://img.shields.io/badge/license-MIT-232428.svg?color=b8f12a&labelColor=f4f2ec)](https://github.com/azat-io/mootant/blob/main/license.md)

Find the gaps in your tests.

Mutation testing for JavaScript and TypeScript. Mootant makes small changes to
your code and shows which ones your tests miss. Use the findings to strengthen
your tests, or let your coding agent add missing cases and verify them with
Mootant's agent skill.

## See what your tests miss

Tests can miss a bug even with full coverage. In the
[sample shop](https://github.com/azat-io/mootant/tree/main/docs/demo), the tests
run every line and branch of `src/discount.ts`, yet all of them still pass after
Mootant makes this change:

```diff
- if (total >= 100 || isMember) {
+ if (total > 100 || isMember) {
```

No test checks a non-member's order of exactly 100, where this change removes
the discount. The change, called a mutant, survives because the tests miss it.

Mootant shows the diff and suggests `test/discount.test.ts` as the file to
extend. Add the missing boundary case:

```ts
it('gives orders of exactly 100 a discount', () => {
  expect(getDiscount(100, false)).toBe(10)
})
```

Then re-check the mutant to confirm that your test catches it. Use the id from
your report; in this example, it is `q31p`:

```sh
npx mootant run src --mutant q31p
```

## Why Mootant

- **Find hidden gaps.** Check edge cases in existing or AI-written tests.
- **Simulate common mistakes.** [Mutate](https://mootant.org/mutators) `await`s,
  calls, return values and regular expressions.
- **Keep your setup.** Use your existing tests and configuration.
- **Less noise, faster reruns.** Skip duplicate and likely equivalent mutants,
  and reuse cached verdicts.
- **Ready for CI.** Check changed lines with `--since` and enforce a minimum
  score with `--threshold`.

## Getting started

> **Early development.** Expect breaking changes.

You need passing tests with one of these runners:

- **Vitest** 5, including Vue and Svelte components.
- **Jest** 29.7 or 30.
- **Node Test**, the test runner built into Node.js.

See [compatibility](https://mootant.org/guide/compatibility) for supported
Node.js versions and other limits.

Install Mootant and point it at your source code:

```sh
npm install -D mootant
npx mootant run src
```

Mootant applies mutations in memory, leaving your source files untouched. The
terminal report shows the changes your tests missed and suggests test files to
extend.

## Improve tests with your AI agent

Mootant ships with an [agent skill](https://mootant.org/agent-skill) for Claude
Code, Codex, Cursor and other coding agents. It guides your agent to read the
report, add missing tests and rerun Mootant to verify that they catch the
changes. You review the new tests.

With Mootant installed in your project, install the skill (Node.js 22.20+):

```sh
npx skills add azat-io/mootant
```

Then ask your agent:

```text
Fix the surviving mutants in src.
```

## Check changes in CI

Check the lines changed in a pull request and fail CI if their mutation score
falls below a threshold:

```sh
npx mootant run src --since origin/main --threshold 80
```

This requires a score of at least 80%. Replace `origin/main` with your target
branch and fetch it with enough history to find the merge base. See the
[CLI reference](https://mootant.org/guide/cli#shared-options) for details.

## Explore the HTML report

Find the files with the weakest scores, inspect each mutant in its code and see
which tests reach it. Generate the report with:

```sh
npx mootant run src --html
```

Mootant writes `.mootant/report.html`, a single file you can open offline or
keep as a CI artifact. Add `.mootant` to `.gitignore`: the report includes your
source code.

<a href="https://mootant.org/reports/html/demo#gh-light-mode-only">
  <img
    src="https://raw.githubusercontent.com/azat-io/mootant/main/docs/public/report-overview-light.webp"
    alt="Mootant HTML report showing mutation scores and surviving mutants in a sample shop."
    width="900"
  />
</a>

<!-- npm:exclude:start -->

<a href="https://mootant.org/reports/html/demo#gh-dark-mode-only">
  <img
    src="https://raw.githubusercontent.com/azat-io/mootant/main/docs/public/report-overview-dark.webp"
    alt="Mootant HTML report showing mutation scores and surviving mutants in a sample shop."
    width="900"
  />
</a>

<!-- npm:exclude:end -->

## Contributing

See
[Contributing Guide](https://github.com/azat-io/mootant/blob/main/contributing.md).

## License

MIT &copy; [Azat S.](https://azat.io)
