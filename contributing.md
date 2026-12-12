# Contributing

You can help by reporting bugs, suggesting mutators or submitting a pull
request.

## How to Contribute

### Reporting Issues

Search [existing issues](https://github.com/mootantjs/mootant/issues) before
opening a new one. For a bug report, name the failing command or behavior in the
title and include:

- Your Mootant, Node.js and test runner versions
- The command and configuration you used
- The smallest code example and steps that reproduce the problem
- The expected result and the actual result, including error output

For a missing, wrong or useless mutant, include the smallest snippet that shows
it, the output of `mootant list <file>` and the mutant you expected.

### Suggesting Features

Search existing issues for the feature first. In a new request, describe the
task you want to complete, what prevents it today and how the feature would
help. Include a code example when it helps explain the task.

For a new mutator, show a bug in real code that its mutants would catch and the
existing mutators miss.

## Pull Requests

### Prerequisites

- Node.js 24, matching the version used in CI
- pnpm 12
- Git

### Submit a Pull Request

1. **Fork & Clone**

   ```bash
   git clone https://github.com/your-username/mootant.git
   cd mootant
   ```

2. **Install Dependencies**

   ```bash
   pnpm install
   ```

3. **Create Feature Branch**

   ```bash
   git checkout -b feature/your-feature-name
   ```

4. **Make Changes**
   - Follow existing code style
   - Add/update tests as needed
   - Update the documentation in
     [mootantjs/website](https://github.com/mootantjs/website) if required

5. **Run Tests & Checks**

   ```bash
   pnpm test          # Full suite: lint, types, unit (with coverage), etc.
   # Or target specific checks during iteration:
   pnpm test:unit     # Unit tests with coverage (Vitest)
   pnpm test:js       # ESLint
   pnpm test:types    # TypeScript type check
   pnpm test:format   # Prettier formatting check
   pnpm test:spelling # Spell check (cspell)
   ```

6. **Commit Changes**

   ```bash
   git commit -m "feat: add date-setter mutator"
   ```

   Follow [Conventional Commits](https://www.conventionalcommits.org/):
   - `feat:` New feature
   - `fix:` Bug fix
   - `docs:` Documentation changes
   - `style:` Code style changes (formatting, etc)
   - `refactor:` Code refactoring
   - `test:` Test changes
   - `chore:` Build process or auxiliary tool changes
   - `perf:` Performance improvements

7. **Push & Create PR**
   ```bash
   git push origin feature/your-feature-name
   ```

## Development Setup

### Project Structure

```
mootant/
├── adapters/          # Test runner adapters
│   ├── jest/          # Jest: session, host runner, worker pool, workers
│   ├── mocha/         # Mocha: session, test processes, preload
│   ├── node-test/     # Node Test: session, test processes, preload
│   ├── shared/        # Helpers shared by adapters
│   └── vitest/        # Vitest: session, Vite plugin, worker runner
│       ├── types/     # Types used only by the Vitest adapter
│       └── worker/    # Code that runs inside Vitest workers
├── bin/               # CLI launcher pointing to dist
├── cli/               # CLI entry point (TypeScript)
├── core/              # Core logic
│   ├── config/        # Configuration file loading and run setup
│   ├── files/         # Expansion of paths into source files
│   ├── generate/      # Mutant generation: candidates, filters, deduplication
│   ├── hints/         # Scope analysis and syntactic type hints
│   ├── identity/      # Stable mutant ids
│   ├── ignore/        # mootant-ignore comments
│   ├── instrument/    # Switched files that hold every mutant of a file
│   ├── mutators/      # Built-in mutators, one per file
│   │   └── shared/    # Helpers shared by mutators
│   ├── parser/        # Parsing with oxc-parser, Svelte and Vue templates
│   ├── plugins/       # Mutator registry, core plugin, preset resolution
│   ├── presets/       # recommended and strict presets
│   ├── regex/         # Regular expression parsing, checks and pattern changes
│   ├── run/           # Runner-agnostic run: dry run, batch, isolated rounds
│   ├── runtime/       # Runtime the switched files call inside test workers
│   ├── skips/         # Rules that skip redundant or noisy mutants
│   ├── syntax/        # Questions about the syntactic position of a node
│   ├── text/          # Source text helpers: positions, operators, edits
│   └── tree/          # Runtime tree: parents, slots, parentheses
├── test/              # Tests (Vitest), at the path of the file under test
│   ├── fixtures/      # Acceptance fixtures of the list and run commands
│   └── helpers/       # Test helpers
└── types/             # Shared TypeScript types, grouped by area
    ├── adapter/       # Contract between the run and a test runner adapter
    ├── config/        # Configuration, plugins and presets
    ├── hints/         # Type hints
    ├── mutant/        # Mutants, skips, ignore comments and diagnostics
    ├── mutator/       # Mutator API
    ├── regex/         # Regular expression literals, calls and pattern changes
    ├── report/        # List and run reports
    ├── run/           # Run state, verdicts and results
    ├── source/        # Source files, positions and edits
    └── syntax/        # Syntax tree helpers and scope analysis
```

### Available Scripts

```bash
# Build
pnpm build          # Build the project (Vite)

# Full test suite
pnpm test           # Runs all test:* scripts

# Focused checks
pnpm test:unit      # Unit tests with coverage (Vitest)
pnpm test:js        # ESLint
pnpm test:types     # TypeScript type check (no emit)
pnpm test:format    # Prettier formatting check
pnpm test:spelling  # Spell check (cspell)
pnpm test:usage     # Unused files/exports/deps (knip)
pnpm test:packages  # Dependency dedupe check

# Local CLI run (after build)
node bin/mootant.js --help
node bin/mootant.js list core
```

For local CLI testing, build first, then run `node bin/mootant.js`.

## Adding a Mutator

1. Create `core/mutators/<name>.ts`. A mutator has `meta` with a description and
   a `create(context)` function that returns visitors by AST node type. Each
   visitor returns replacements: the node and its new source text.
2. Register it in `core/plugins/core-plugin.ts`.
3. Enable it in `core/presets/recommended.ts`. Options that add noisier mutants
   belong to `core/presets/strict.ts`.
4. Add `test/core/mutators/<name>.test.ts`.
5. If the mutator changes the mutants of the acceptance fixture, update the
   fixture (see below).
6. Add a row for the mutator to `skills/mootant/references/mutators.md`.
7. After the release, add its page `content/mutators/<id>.md` to
   [mootantjs/website](https://github.com/mootantjs/website).

## Testing Guidelines

- Write tests for new features
- Keep coverage at 100%: statements, branches, functions and lines
- Test edge cases and error scenarios
- Use descriptive test names
- Put the test at the path of the file under test: `core/text/edit-text.ts` is
  tested in `test/core/text/edit-text.test.ts`

Example test:

```typescript
import { describe, expect, it } from 'vitest'

import { runMutator } from '../../helpers/run-mutator'

describe('updateOperator', () => {
  it('swaps ++ and --', () => {
    expect(runMutator('update-operator', 'count++')).toMatchObject([
      { replacement: 'count--', original: 'count++' },
    ])
  })
})
```

### Acceptance Fixture

`test/fixtures/list/` checks the whole `list` command:

- `source/` holds the input files. They are written for the test, not to run:
  Prettier, ESLint and TypeScript skip them.
- `expectations.json` lists every expected mutant by hand.
- `derive-expected-mutants.mjs` turns the expectations into the expected JSON
  reports of both presets. It never imports the implementation.

After changing the sources or the expectations, regenerate the reports:

```bash
node test/fixtures/list/derive-expected-mutants.mjs
```

`expected-skipped.json` and `expected-skipped-strict.json` hold the skipped
candidates of `--skipped` with their summary counts. These files come from the
CLI rather than the handwritten expectations. To regenerate them:

1. Build the CLI with `pnpm build`.
2. Run
   `node bin/mootant.js list test/fixtures/list/source --json --verbose --skipped`.
   Add `--preset strict` for the strict file.
3. Keep only `skipped`, `summary.totalSkipped` and `summary.skippedByCategory`
   from the output in the corresponding file.
4. Review the diff by hand before committing it: these files reflect the CLI's
   current behavior, which may include the bug you are fixing.

## Code Style

### TypeScript

- Use `let` for variables; `const` only for true constants such as
  `KEBAB_CASE_PATTERN`
- One exported function per file, named after the file
- Put shared types in a subfolder of `types/`, one per file; types used by one
  adapter only go in its own `types/` folder
- Prefer early returns
- Use meaningful variable names
- Add JSDoc comments to functions, types and their fields

### Formatting

- 2 spaces for indentation
- No semicolons
- Single quotes for strings
- Trailing commas in multiline structures
- Max line length: 80 characters

### File Naming

- Kebab case for files: `get-comparison-plan.ts`

## Security

Report vulnerabilities through a
[private vulnerability report](https://github.com/mootantjs/mootant/security).
Do not publish the details in a public issue. Allow time for a patch before
disclosure.

## Tips

- Commit messages follow Conventional Commits. A commit-msg hook is configured
  via `simple-git-hooks`. To enable hooks locally after install, run:
  `pnpm exec simple-git-hooks`.
- Use `pnpm` v12 to ensure script features like regex runs (e.g.
  `pnpm run /^test:/`).
