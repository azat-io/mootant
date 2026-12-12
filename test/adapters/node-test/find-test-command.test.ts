import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findTestCommand } from '../../../adapters/node-test/find-test-command'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Creates a project with the given scripts.
 *
 * @param scripts - Scripts of its `package.json`.
 * @returns Absolute path of the project.
 */
async function createProject(scripts: Record<string, string>): Promise<string> {
  root = await mkdtemp(path.join(tmpdir(), 'mootant-command-'))
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts }))
  return root
}

describe('findTestCommand', () => {
  afterEach(async () => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  })

  it('finds the first command of the test scripts that runs node:test', async () => {
    await createProject({
      'test:coverage':
        "pnpm bnt --coverage 100 --coverage-exclude '**/*.test.ts'",
      'test:synced': 'node test/size-synced.ts',
      test: 'pnpm run /^test:/',
      'test:lint': 'oxlint',
    })

    await expect(findTestCommand(root, undefined)).resolves.toStrictEqual({
      env: { NODE_ENV: 'test' },
      diagnostics: [],
      tool: 'bnt',
      flags: [],
      files: [],
    })
  })

  it('falls back to plain node --test, without a warning when there is no test script', async () => {
    await createProject({ build: 'oxlint && node build.js' })

    await expect(findTestCommand(root, undefined)).resolves.toStrictEqual({
      flags: [['--test']],
      diagnostics: [],
      tool: 'node',
      files: [],
      env: {},
    })
  })

  it.each<[string, Record<string, string>]>([
    ['node $FLAGS --test', {}],
    ['c8 npm run unit', { unit: 'node --test test/unit/' }],
    ['node test/run.js', {}],
    ['oxlint && node build.js', {}],
  ])(
    'warns when it runs plain node --test in place of the test script %s',
    async (test, scripts) => {
      await createProject({ ...scripts, test })

      await expect(findTestCommand(root, undefined)).resolves.toStrictEqual({
        diagnostics: [
          {
            message:
              "mootant cannot read how the test scripts run node:test, so it runs plain node --test; set the node-test adapter's command option to the node:test command.",
            code: 'config-overridden',
            severity: 'warning',
            column: null,
            line: null,
            file: null,
          },
        ],
        flags: [['--test']],
        tool: 'node',
        files: [],
        env: {},
      })
    },
  )

  it('reads the words after 2>&1 as words of the same command', async () => {
    await createProject({ test: 'node --test 2>&1 a.js' })

    await expect(findTestCommand(root, undefined)).resolves.toStrictEqual({
      files: ['2>&1', 'a.js'],
      flags: [['--test']],
      diagnostics: [],
      tool: 'node',
      env: {},
    })
  })

  it.each<[string, Record<string, string>]>([
    ['export A=1 && node --test', { A: '1' }],
    ['A=$B node --test', { A: 'x' }],
    ['export MODE=lax; MODE=strict; node --test', { MODE: 'strict' }],
  ])(
    'gives node:test the variables of %s as the shell hands them on',
    async (test, environment) => {
      vi.stubEnv('MODE', undefined)
      vi.stubEnv('B', 'x')
      await createProject({ test })

      await expect(findTestCommand(root, undefined)).resolves.toStrictEqual({
        flags: [['--test']],
        env: environment,
        diagnostics: [],
        tool: 'node',
        files: [],
      })
    },
  )

  it('warns about a variable whose value it cannot expand', async () => {
    await createProject({ test: 'A=$(pwd) node --test' })

    await expect(findTestCommand(root, undefined)).resolves.toStrictEqual({
      diagnostics: [
        {
          message:
            'mootant cannot expand the value of A in the test command, so it keeps it as written; give A in the env option of the adapter.',
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
      ],
      env: { A: '$(pwd)' },
      flags: [['--test']],
      tool: 'node',
      files: [],
    })
  })

  it('reads a $ and the glob characters that quotes keep as written', async () => {
    await createProject({
      test: "node --test --test-name-pattern='$NAME' 'test/*.test.js'",
    })

    await expect(findTestCommand(root, undefined)).resolves.toStrictEqual({
      flags: [['--test'], ['--test-name-pattern=$NAME']],
      files: ['test/*.test.js'],
      diagnostics: [],
      tool: 'node',
      env: {},
    })
  })

  it('reads the given command instead of the scripts', async () => {
    await createProject({ test: 'bnt' })

    await expect(
      findTestCommand(root, 'echo start && node --test a.js'),
    ).resolves.toMatchObject({ files: ['a.js'], tool: 'node' })
    await expect(findTestCommand(root, 'vitest run')).rejects.toThrow(
      'The command "vitest run" does not run node:test; give one such as "node --test", "tsx --test", "bnt" or "borp".',
    )
  })
})
