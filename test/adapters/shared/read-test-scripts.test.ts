import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  readTestScripts,
  readTestChains,
} from '../../../adapters/shared/read-test-scripts'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Writes the `package.json` of a fresh temporary project.
 *
 * @param manifest - Text of the file, or an object written as JSON.
 * @returns Absolute path of the project.
 */
async function createProject(manifest: object | string): Promise<string> {
  root = await mkdtemp(path.join(tmpdir(), 'mootant-scripts-'))
  await writeFile(
    path.join(root, 'package.json'),
    typeof manifest === 'string' ? manifest : JSON.stringify(manifest),
  )
  return root
}

describe('readTestScripts', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists the test script first, then other test scripts and what they run', async () => {
    await createProject({
      scripts: Object.fromEntries<unknown>([
        ['test:types', 'check-dts'],
        ['test_e2e', 'playwright test'],
        ['testing', 'not a test script'],
        ['unit', 'vitest run'],
        ['test', 'NODE_ENV=test cross-env CI=1 pnpm run unit && npm t'],
        ['build', 'vite build'],
        ['lint', 'eslint .'],
        ['loop', 'pnpm loop'],
        ['test-lint', 'yarn lint; bun run-script loop | npm run missing'],
        ['other', 42],
      ]),
    })

    await expect(readTestScripts(root)).resolves.toStrictEqual([
      'NODE_ENV=test cross-env CI=1 pnpm run unit && npm t',
      'check-dts',
      'playwright test',
      'yarn lint; bun run-script loop | npm run missing',
      'vitest run',
      'eslint .',
      'pnpm loop',
    ])
  })

  it('follows pnpm patterns and the patterns of npm-run-all', async () => {
    await createProject({
      scripts: Object.fromEntries([
        ['test', 'pnpm run "/^check:/" && pnpm run /(/ && pnpm --silent'],
        ['check:a', 'run-s "spec:*" -- --flag'],
        ['check:b', 'run-p "e2e.*"'],
        ['spec:one', 'node --test'],
        ['spec:one:deep', 'never'],
        ['e2e.x', 'escaped dot'],
        ['e2eYx', 'not matched'],
        ['unused', 'npm-run-all spec:one'],
      ]),
    })

    await expect(readTestScripts(root)).resolves.toStrictEqual([
      'pnpm run "/^check:/" && pnpm run /(/ && pnpm --silent',
      'run-s "spec:*" -- --flag',
      'run-p "e2e.*"',
      'node --test',
      'escaped dot',
    ])
  })

  it('lists nothing without scripts or a readable package.json', async () => {
    await createProject({ name: 'empty' })

    await expect(readTestScripts(root)).resolves.toStrictEqual([])

    await rm(root, { recursive: true })
    await createProject('{ broken')

    await expect(readTestScripts(root)).resolves.toStrictEqual([])
    await expect(
      readTestScripts(path.join(root, 'missing')),
    ).resolves.toStrictEqual([])
  })
})

describe('readTestChains', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists each test script with its commands, the test script first, and the commands of the scripts a command runs in its place, after the variables of that command', async () => {
    await createProject({
      scripts: Object.fromEntries<unknown>([
        ['test:unit', 'mocha --recursive'],
        ['lint', 'eslint . && tsc'],
        ['test', 'npm run lint && NODE_ENV=test pnpm run test:unit; echo done'],
        ['test:e2e', 'run-s "e2e:*" -- --flag'],
        ['e2e:a', 'cypress run'],
        ['e2e:b', 'node e2e.js | tee out.txt'],
        ['build', 'vite build'],
        ['other', 42],
      ]),
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['eslint', '.'],
          ['tsc'],
          ['export', 'NODE_ENV=test'],
          ['mocha', '--recursive'],
          ['echo', 'done'],
        ],
        passed: null,
        name: 'test',
      },
      { chain: [['mocha', '--recursive']], name: 'test:unit', passed: null },
      {
        chain: [
          ['cypress', 'run'],
          ['node', 'e2e.js'],
          ['tee', 'out.txt'],
        ],
        name: 'test:e2e',
        passed: 'e2e:a',
      },
    ])
  })

  it('keeps a command that runs no script of the package', async () => {
    await createProject({
      scripts: {
        test: 'pnpm mocha && npm run missing && pnpm run /(/ && yarn exec mocha',
        unit: 'never',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['pnpm', 'mocha'],
          ['npm', 'run', 'missing'],
          ['pnpm', 'run', '/(/'],
          ['yarn', 'exec', 'mocha'],
        ],
        passed: null,
        name: 'test',
      },
    ])
  })

  it('splits commands and words as the shell does and marks what quotes keep', async () => {
    await createProject({
      scripts: {
        test: `mocha --grep 'a && b' "$NAME" '$KEEP' 'test/*.js' && pnpm run "/^unit/"`,
        unit: 'mocha "spec/**/*.js"',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          [
            'mocha',
            '--grep',
            'a && b',
            '$NAME',
            `${KEPT}$KEEP`,
            `test/${KEPT}*.js`,
          ],
          ['mocha', `spec/${KEPT}*${KEPT}*/${KEPT}*.js`],
        ],
        passed: null,
        name: 'test',
      },
    ])
  })

  it('reads a script once for each command that runs it, and ends chains of scripts that run each other', async () => {
    await createProject({
      scripts: {
        test: 'run-s first second && npm run loop',
        loop: 'npm run back && lint',
        first: 'npm run shared',
        second: 'yarn shared',
        back: 'npm test',
        shared: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      { chain: [['mocha'], ['mocha'], ['lint']], name: 'test', passed: null },
    ])
  })

  it('sets each variable of a command that runs a script with an export of its own before the chain of that script, in order and without cross-env, nested scripts too', async () => {
    await createProject({
      scripts: {
        mid: "export D=2; E=3; F='$G' pnpm unit && tsc",
        test: 'A=1 cross-env B=$C npm run mid',
        unit: 'H=4 mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['export', 'A=1'],
          ['export', 'B=$C'],
          ['export', 'D=2'],
          ['E=3'],
          ['export', `F=${KEPT}$G`],
          ['H=4', 'mocha'],
          ['tsc'],
        ],
        passed: null,
        name: 'test',
      },
    ])
  })

  it('sets the variables of a command again before the chain of each script it runs, but for a script that only exports', async () => {
    await createProject({
      scripts: {
        test: 'A=1 run-s first second third',
        second: 'export A=3 && tsc',
        first: 'export A=2',
        third: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['export', 'A=1'],
          ['export', 'A=3'],
          ['tsc'],
          ['export', 'A=1'],
          ['mocha'],
        ],
        passed: null,
        name: 'test',
      },
    ])
  })

  it('adds nothing for a script that only sets variables, with export or alone, nor for the variables of the command that runs it, since the shell keeps them to that script', async () => {
    await createProject({
      scripts: {
        test: 'A=1 npm run env && B=2 pnpm vars && npm run outer && npm run noop && mocha',
        vars: 'export C=3; D=4',
        outer: 'npm run env',
        env: 'export E=5',
        noop: '',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      { chain: [['mocha']], name: 'test', passed: null },
    ])
  })

  it.each<[string, string | null]>([
    ['npm run unit -- --grep x', 'unit'],
    ['npm run unit -- --watch', 'unit'],
    ['npm run unit x', 'unit'],
    ['npm run-script unit A=1', 'unit'],
    ['npm run unit --silent', null],
    ['npm run unit --', null],
    ['npm run unit 2>&1', null],
    ['npm run unit x 2>&1', 'unit'],
    ['pnpm unit --grep x', 'unit'],
    ['pnpm unit > out.txt', null],
    ['pnpm --silent run unit', null],
    ['yarn unit --', 'unit'],
    ['bun run unit x', 'unit'],
    ['run-s unit -- --grep x', 'unit'],
    ['run-s unit -- 2>/dev/null', null],
    ['run-p unit --print-label', null],
    ['npm-run-all unit --', null],
  ])(
    'notes whether %s passes arguments to the script it runs',
    async (test, passed) => {
      await createProject({ scripts: { unit: 'mocha', test } })

      await expect(readTestChains(root)).resolves.toStrictEqual([
        { chain: [['mocha']], name: 'test', passed },
      ])
    },
  )

  it('notes the first script a command passes arguments to, also through a script it runs', async () => {
    await createProject({
      scripts: {
        test: 'npm run mid && npm run other x',
        mid: 'npm run unit -- --grep x',
        'test:outer': 'npm run mid y',
        other: 'mocha',
        unit: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      { chain: [['mocha'], ['mocha']], passed: 'unit', name: 'test' },
      { chain: [['mocha']], name: 'test:outer', passed: 'mid' },
    ])
  })

  it('lists nothing without test scripts or a readable package.json', async () => {
    await createProject({ scripts: { build: 'vite build' } })

    await expect(readTestChains(root)).resolves.toStrictEqual([])

    await rm(root, { recursive: true })
    await createProject('{ broken')

    await expect(readTestChains(root)).resolves.toStrictEqual([])
    await expect(
      readTestChains(path.join(root, 'missing')),
    ).resolves.toStrictEqual([])
  })
})
