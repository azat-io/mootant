import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findMochaCommand } from '../../../adapters/mocha/find-mocha-command'
import { createMochaScope } from '../../helpers/create-mocha-scope'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Makes a warning of the adapter.
 */
let { warn } = createMochaScope()

/**
 * Gives the project scripts.
 *
 * @param scripts - Scripts of its `package.json`.
 */
async function writeScripts(scripts: Record<string, string>): Promise<void> {
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts }))
}

/**
 * Message of the error for a command option that runs more than one Mocha call,
 * or anything else.
 *
 * @param command - Value of the command option.
 * @returns The message.
 */
function refuseOption(command: string): string {
  return `The command option of the mocha adapter must run Mocha and nothing else: ${command}.`
}

describe('findMochaCommand', () => {
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'mootant-command-'))
  })

  afterEach(async () => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  })

  it('reads the first test script whose chain runs Mocha', async () => {
    await writeScripts({
      'test:unit': 'NODE_ENV=test mocha --recursive',
      'test:e2e': 'mocha --exit e2e',
      test: 'pnpm run test:unit',
    })

    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toStrictEqual({
      env: { NODE_ENV: 'test' },
      args: ['--recursive'],
      diagnostics: [],
      binary: 'mocha',
      nodeFlags: [],
    })
  })

  it('passes over test scripts that do not run Mocha', async () => {
    await writeScripts({
      'test:unit': 'mocha --exit',
      'test:types': 'tsc',
      test: 'eslint .',
    })

    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toMatchObject({
      args: ['--exit'],
    })
  })

  it.each<[string, Record<string, string>]>([
    ['no test script', { unit: 'mocha' }],
    ['no scripts', {}],
  ])(
    'falls back to plain mocha without a warning with %s',
    async (_, scripts) => {
      await writeScripts(scripts)

      await expect(
        findMochaCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        diagnostics: [],
        binary: 'mocha',
        nodeFlags: [],
        args: [],
        env: {},
      })
    },
  )

  it('falls back to plain mocha without a package.json', async () => {
    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toMatchObject({
      binary: 'mocha',
      args: [],
    })
  })

  it.each<[Record<string, string>]>([
    [{ test: '$(npm bin)/mocha test' }],
    [{ test: '$(yarn bin mocha) test' }],
    [{ test: 'node $NODE_FLAGS node_modules/.bin/mocha' }],
    [{ test: 'nyc npm run unit', unit: 'mocha' }],
    [{ test: 'vitest run', unit: 'mocha' }],
  ])(
    'falls back to plain mocha with a warning when no test script runs Mocha in a way it can read: %j',
    async scripts => {
      await writeScripts(scripts)

      await expect(
        findMochaCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        diagnostics: [
          warn(
            "mootant cannot read how the test scripts run Mocha, so it runs plain mocha; set the mocha adapter's command option to the Mocha command.",
          ),
        ],
        binary: 'mocha',
        nodeFlags: [],
        args: [],
        env: {},
      })
    },
  )

  it.each(['node --test test/mocha.js', 'c8 node --test test/mocha.js'])(
    'reads no Mocha call in %s, where Node runs node:test',
    async command => {
      await writeScripts({ test: command })

      await expect(
        findMochaCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        diagnostics: [
          warn(
            "mootant cannot read how the test scripts run Mocha, so it runs plain mocha; set the mocha adapter's command option to the Mocha command.",
          ),
        ],
        binary: 'mocha',
        nodeFlags: [],
        args: [],
        env: {},
      })
      await expect(findMochaCommand(root, command, 'sh')).rejects.toThrow(
        refuseOption(command),
      )
    },
  )

  it.each<[Record<string, string>]>([
    [{ test: 'mocha spec', pretest: 'tsc' }],
    [{ pretest: 'mocha --recursive pre', 'test:unit': 'mocha spec' }],
  ])('reads no pretest script: %j', async scripts => {
    await writeScripts(scripts)

    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toStrictEqual({
      diagnostics: [],
      binary: 'mocha',
      args: ['spec'],
      nodeFlags: [],
      env: {},
    })
  })

  it.each<[Record<string, string>, number]>([
    [{ test: 'mocha test/unit && mocha test/e2e' }, 2],
    [
      { test: 'npm run unit && npm run e2e', e2e: 'mocha e2e', unit: 'mocha' },
      2,
    ],
    [{ test: 'mocha a; _mocha b; node node_modules/.bin/mocha c' }, 3],
  ])(
    'stops on a test script that runs Mocha more than once: %j',
    async (scripts, count) => {
      await writeScripts(scripts)

      await expect(findMochaCommand(root, undefined, 'sh')).rejects.toThrow(
        `The test script test of ${root} runs Mocha ${count} times; set the mocha adapter's command option to the Mocha command to mutate against.`,
      )
    },
  )

  it.each<[Record<string, string>, string]>([
    [{ test: 'tsc && mocha' }, 'tsc'],
    [{ test: 'mocha; echo done' }, 'echo'],
    [{ test: 'npm run build && mocha', build: 'vite build' }, 'vite'],
    [{ test: 'npm run missing && mocha' }, 'npm'],
    [{ test: 'cd test && mocha' }, 'cd'],
    [{ test: 'mocha | tee out.txt' }, 'tee'],
    [{ test: 'NODE_ENV=x ./node_modules/.bin/eslint . && mocha' }, 'eslint'],
    [{ test: 'nyc mocha && nyc report' }, 'nyc'],
    [{ test: 'node build.js && mocha' }, 'node'],
    [{ test: 'mocha $(cat files.txt)' }, '$(cat'],
    [{ test: 'mocha "$(cat files.txt)"' }, '$(cat files.txt)'],
    [{ test: 'mocha `ls test`' }, '`ls'],
    [{ test: 'mocha <(cat test/a.js)' }, '<(cat'],
    [{ test: 'mocha spec > >(tee out.txt)' }, '>(tee'],
    [{ test: "mocha --grep '<(a)'" }, '<(a)'],
    [{ test: 'env && mocha' }, 'env'],
    [{ test: 'export MODE=lax; MODE=strict; mocha' }, 'MODE='],
    [{ test: 'LOCAL=2; D=$LOCAL mocha' }, 'LOCAL='],
    [{ test: 'export CI=1; export -n CI; mocha' }, 'export -n'],
  ])(
    'stops on a test script that runs anything besides Mocha: %j',
    async (scripts, word) => {
      await writeScripts(scripts)

      await expect(findMochaCommand(root, undefined, 'sh')).rejects.toThrow(
        `The test script test of ${root} runs ${word} besides Mocha; set the mocha adapter's command option to the Mocha command alone.`,
      )
    },
  )

  it.each<[string, Record<string, string>]>([
    ['NODE_ENV=test npm run unit', { NODE_ENV: 'test' }],
    ['cross-env NODE_ENV=test npm run unit', { NODE_ENV: 'test' }],
    ['A=1 npm run mid', { A: '1', B: '2' }],
  ])(
    'gives Mocha the variables of %s, which runs the script that calls it',
    async (test, environment) => {
      await writeScripts({
        mid: 'cross-env B=2 pnpm unit',
        unit: 'mocha --recursive',
        test,
      })

      await expect(
        findMochaCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        args: ['--recursive'],
        env: environment,
        diagnostics: [],
        binary: 'mocha',
        nodeFlags: [],
      })
    },
  )

  it.each<[Record<string, string>, Record<string, string>]>([
    [
      { unit: 'cross-env B=$A mocha', test: 'A=1 npm run unit' },
      { A: '1', B: '1' },
    ],
    [
      { unit: 'export B=$A && mocha', test: 'A=1 npm run unit' },
      { A: '1', B: '1' },
    ],
    [
      { test: 'A=1 B=$A npm run unit', unit: 'mocha' },
      { A: '1', B: '1' },
    ],
    [
      { test: 'export X=5 && A=$X npm run unit', unit: 'mocha' },
      { X: '5', A: '5' },
    ],
    [
      { unit: 'export X=5 && mocha', test: 'A=$X npm run unit' },
      { X: '5', A: '' },
    ],
    [
      { test: 'A=1 run-s first second', first: 'export A=2', second: 'mocha' },
      { A: '1' },
    ],
  ])(
    'hands a script the variables of the command that runs it as the shell hands them to its child, whose own variables read them: %j',
    async (scripts, environment) => {
      for (let name of ['A', 'B', 'X']) {
        vi.stubEnv(name, undefined)
      }
      await writeScripts(scripts)

      await expect(
        findMochaCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        env: environment,
        diagnostics: [],
        binary: 'mocha',
        nodeFlags: [],
        args: [],
      })
    },
  )

  it.each<[Record<string, string>]>([
    [{ test: 'npm run env && mocha', env: 'export A=1' }],
    [{ test: 'B=2 npm run env && mocha', env: 'export A=1; C=3' }],
    [{ test: 'A=1 npm run noop && mocha', noop: '' }],
  ])(
    'gives Mocha no variable that a script which only sets variables, or the command that runs it, sets, since the shell keeps them to that script: %j',
    async scripts => {
      await writeScripts(scripts)

      await expect(
        findMochaCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        diagnostics: [],
        binary: 'mocha',
        nodeFlags: [],
        args: [],
        env: {},
      })
    },
  )

  it('gives the script that A=1 cross-env B=$A npm run unit runs B=1, where the shell expands $A before A=1 applies', async () => {
    vi.stubEnv('A', 'outer')
    await writeScripts({
      test: 'A=1 cross-env B=$A npm run unit',
      unit: 'mocha',
    })

    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toStrictEqual({
      env: { A: '1', B: '1' },
      diagnostics: [],
      binary: 'mocha',
      nodeFlags: [],
      args: [],
    })
  })

  it("gives the script that cross-env B='$A' npm run unit runs a literal $A, where the shell leaves $A to cross-env, which expands it", async () => {
    vi.stubEnv('A', 'outer')
    await writeScripts({ test: "cross-env B='$A' npm run unit", unit: 'mocha' })

    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toStrictEqual({
      env: { B: '$A' },
      diagnostics: [],
      binary: 'mocha',
      nodeFlags: [],
      args: [],
    })
  })

  it('takes export in a script that a command with variables runs', async () => {
    await writeScripts({
      test: 'cross-env NODE_ENV=test npm run unit',
      unit: 'export TZ=UTC; mocha',
    })

    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toStrictEqual({
      env: { NODE_ENV: 'test', TZ: 'UTC' },
      diagnostics: [],
      binary: 'mocha',
      nodeFlags: [],
      args: [],
    })
  })

  it.each([
    'npm run unit -- --grep x',
    'npm run unit -- --recursive',
    'npm run unit x',
    'pnpm unit --grep x',
  ])(
    'stops on a test script that passes arguments to the script that runs Mocha: %s',
    async test => {
      await writeScripts({ unit: 'mocha', test })

      await expect(findMochaCommand(root, undefined, 'sh')).rejects.toThrow(
        `The test script test of ${root} passes arguments to the script unit; set the mocha adapter's command option to the Mocha command.`,
      )
    },
  )

  it.each<[Record<string, string>]>([
    [{ test: 'npm run unit --silent', unit: 'mocha' }],
    [{ test: 'npm run unit 2>&1', unit: 'mocha' }],
    [{ 'test:watch': 'npm test -- --watch', test: 'mocha' }],
    [{ test: 'npm run lint -- --fix', 'test:unit': 'mocha', lint: 'eslint .' }],
  ])(
    'reads a test script whose chain passes no arguments to the scripts that run Mocha: %j',
    async scripts => {
      await writeScripts(scripts)

      await expect(
        findMochaCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        diagnostics: [],
        binary: 'mocha',
        nodeFlags: [],
        args: [],
        env: {},
      })
    },
  )

  it('takes export besides Mocha, its variables as variables of Mocha', async () => {
    vi.stubEnv('FROM_SHELL', 'shell')
    await writeScripts({
      test: 'export A=1 B=$FROM_SHELL && export C=$A; D=$C mocha',
    })

    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toStrictEqual({
      env: { B: 'shell', A: '1', C: '1', D: '1' },
      diagnostics: [],
      binary: 'mocha',
      nodeFlags: [],
      args: [],
    })
  })

  it('keeps a command substitution the shell keeps as written, and a <( inside a word', async () => {
    await expect(
      findMochaCommand(
        root,
        String.raw`mocha '$(cat a)' \`b\` --grep='a<(b'`,
        'sh',
      ),
    ).resolves.toMatchObject({
      args: ['$(cat a)', '`b`', '--grep=a<(b'],
      diagnostics: [],
    })
  })

  it.each([
    'ts-mocha test/**/*.ts',
    'nyc --reporter=lcov ts-mocha',
    'tsc && ts-mocha',
    'node node_modules/.bin/ts-mocha',
  ])('refuses ts-mocha in %s', async command => {
    let message =
      "mootant does not run ts-mocha; set the mocha adapter's command option to mocha --require ts-node/register followed by the same arguments."
    await writeScripts({ test: command })

    await expect(findMochaCommand(root, undefined, 'sh')).rejects.toThrow(
      message,
    )
    await expect(findMochaCommand(root, command, 'sh')).rejects.toThrow(message)
  })

  it('reads the given command instead of the scripts', async () => {
    await writeScripts({ test: 'tsc && mocha scripts' })

    await expect(
      findMochaCommand(root, 'export A=1 && mocha --recursive given', 'sh'),
    ).resolves.toStrictEqual({
      args: ['--recursive', 'given'],
      env: { A: '1' },
      diagnostics: [],
      binary: 'mocha',
      nodeFlags: [],
    })
  })

  it.each([
    '',
    'A=1',
    'jest',
    'tsc && mocha',
    'mocha a && mocha b',
    'mocha $(cat files)',
    'mocha <(cat test/a.js)',
    'npm run test',
    'nyc report',
    'nyc --reporter=text npm run mocha',
    'c8 node build.js',
    'electron-mocha',
    'mocha-headless-chrome',
    'node mocha-runner.js',
  ])('refuses %j as the command option', async command => {
    await expect(findMochaCommand(root, command, 'sh')).rejects.toThrow(
      refuseOption(command),
    )
  })

  it('refuses a variable set alone in the command option, whose new value the shell hands Mocha when mootant inherits it', async () => {
    vi.stubEnv('MODE', 'lax')

    await expect(
      findMochaCommand(root, 'MODE=strict && mocha', 'sh'),
    ).rejects.toThrow(refuseOption('MODE=strict && mocha'))
  })

  it.each([
    ['npx mocha -b', 'mocha', ['-b']],
    ['pnpm exec mocha -b', 'mocha', ['-b']],
    ['yarn mocha -b', 'mocha', ['-b']],
    ['npm exec mocha -- -b', 'mocha', ['-b']],
    ['cross-env A=1 mocha -b', 'mocha', ['-b']],
    ['./node_modules/.bin/mocha -b', 'mocha', ['-b']],
    ['node_modules/.bin/_mocha -b', '_mocha', ['-b']],
    [String.raw`"node_modules\.bin\mocha.cmd" -b`, 'mocha', ['-b']],
    ['node node_modules/mocha/bin/mocha.js -b', 'mocha.js', ['-b']],
    ['node node_modules/mocha/bin/_mocha -b', '_mocha', ['-b']],
  ])('reads %s', async (command, binary, arguments_) => {
    await expect(findMochaCommand(root, command, 'sh')).resolves.toMatchObject({
      args: arguments_,
      binary,
    })
  })

  it('reads the Node flags of a command that runs Mocha with node, and leaves out the inspector and debug flags with a warning', async () => {
    await expect(
      findMochaCommand(
        root,
        "A=1 node --inspect-brk --expose-gc --require './setup$.js' --debug-port=1 node_modules/mocha/bin/mocha.js --inspect --recursive",
        'sh',
      ),
    ).resolves.toStrictEqual({
      diagnostics: [
        warn('mootant ignores --inspect-brk of the test command.'),
        warn('mootant ignores --debug-port=1 of the test command.'),
      ],
      nodeFlags: ['--expose-gc', '--require', './setup$.js'],
      args: ['--inspect', '--recursive'],
      binary: 'mocha.js',
      env: { A: '1' },
    })
  })

  it.each([
    ['nyc mocha --async-only', ['--async-only']],
    ['nyc --reporter=lcov --require ts-node/register mocha -r x', ['-r', 'x']],
    ['nyc mocha -- test/a.js', ['--', 'test/a.js']],
  ])(
    'leaves out the nyc of %s with its words and a warning that it loads none of its --require modules',
    async (command, arguments_) => {
      await expect(
        findMochaCommand(root, command, 'sh'),
      ).resolves.toMatchObject({
        diagnostics: [
          warn(
            'mootant runs Mocha without the nyc of the test command, so it collects no coverage and loads none of its --require modules.',
          ),
        ],
        args: arguments_,
      })
    },
  )

  it.each([
    ['c8 -r lcov npx mocha --exit', 'c8', ['--exit']],
    ['istanbul cover _mocha -- -R spec', 'istanbul', ['-R', 'spec']],
    [
      'istanbul cover node_modules/mocha/bin/_mocha test -- --ui exports',
      'istanbul',
      ['test', '--ui', 'exports'],
    ],
  ])(
    'leaves out the coverage tool of %s with its words and a warning',
    async (command, tool, arguments_) => {
      await expect(
        findMochaCommand(root, command, 'sh'),
      ).resolves.toMatchObject({
        diagnostics: [
          warn(
            `mootant runs Mocha without the ${tool} of the test command, so it collects no coverage.`,
          ),
        ],
        args: arguments_,
      })
    },
  )

  it('reads the variables before and after a coverage tool, and the Node flags of what it runs', async () => {
    await expect(
      findMochaCommand(
        root,
        'NODE_ENV=test nyc --silent cross-env TZ=UTC node --expose-gc node_modules/.bin/_mocha x',
        'sh',
      ),
    ).resolves.toMatchObject({
      env: { NODE_ENV: 'test', TZ: 'UTC' },
      nodeFlags: ['--expose-gc'],
      binary: '_mocha',
      args: ['x'],
    })
  })

  it("leaves redirects out of Mocha's words, and a word that is only a variable with a warning", async () => {
    await expect(
      findMochaCommand(
        root,
        'mocha $MOCHA_ARGS --recursive > out.txt 2> err.txt',
        'sh',
      ),
    ).resolves.toStrictEqual({
      diagnostics: [warn('mootant ignores $MOCHA_ARGS of the test command.')],
      args: ['--recursive'],
      binary: 'mocha',
      nodeFlags: [],
      env: {},
    })
  })

  it.each([
    'mocha 2>&1 --recursive',
    'mocha >&2 --recursive <&3',
    'mocha 2>& 1 --recursive',
  ])('leaves the redirect of %s out whole', async command => {
    await writeScripts({ test: command })

    await expect(
      findMochaCommand(root, undefined, 'sh'),
    ).resolves.toMatchObject({
      args: ['--recursive'],
      diagnostics: [],
    })
    await expect(findMochaCommand(root, command, 'sh')).resolves.toMatchObject({
      args: ['--recursive'],
      diagnostics: [],
    })
  })

  it("expands the globs of Mocha's words as /bin/sh does, and keeps those the shell keeps as written", async () => {
    await mkdir(path.join(root, 'test/sub'), { recursive: true })
    await Promise.all(
      ['test/b.test.js', 'test/a.test.js', 'test/sub/c.test.js'].map(file =>
        writeFile(path.join(root, file), ''),
      ),
    )

    await expect(
      findMochaCommand(
        root,
        "mocha test/*.test.js test/**/*.test.js 'test/**/*.js' missing/*.js -- --exit",
        'sh',
      ),
    ).resolves.toMatchObject({
      args: [
        'test/a.test.js',
        'test/b.test.js',
        'test/sub/c.test.js',
        'test/**/*.js',
        'missing/*.js',
        '--',
        '--exit',
      ],
      diagnostics: [],
    })
  })

  it.each<[string, string[]]>([
    ['yarn', ['test/**/*.js', 'test/*.js']],
    ['bun', ['test/**/*.js', 'test/*.js']],
    ['cmd.exe', ['test/**/*.js', 'test/*.js']],
    [String.raw`C:\Windows\System32\CMD.EXE`, ['test/**/*.js', 'test/*.js']],
    ['sh', ['test/sub/b.js', 'test/*.js']],
    ['/bin/bash', ['test/sub/b.js', 'test/*.js']],
    ['pwsh', ['test/sub/b.js', 'test/*.js']],
  ])(
    "reads the globs of Mocha's words under the shell %s as it hands them over: Yarn's shell, Bun Shell and cmd.exe leave them to Mocha, and any other shell expands them as /bin/sh does, in the scripts and in the command option",
    async (shell, expected) => {
      await mkdir(path.join(root, 'test/sub/deep'), { recursive: true })
      await Promise.all(
        ['test/a.js', 'test/sub/b.js', 'test/sub/deep/c.js'].map(file =>
          writeFile(path.join(root, file), ''),
        ),
      )
      await writeScripts({ test: "mocha test/**/*.js 'test/*.js'" })

      await expect(
        findMochaCommand(root, undefined, shell),
      ).resolves.toMatchObject({ args: expected })
      await expect(
        findMochaCommand(root, "mocha test/**/*.js 'test/*.js'", shell),
      ).resolves.toMatchObject({ args: expected })
    },
  )

  it('warns about a variable whose value it cannot expand', async () => {
    await expect(
      findMochaCommand(root, 'FILES=$(ls) mocha', 'sh'),
    ).resolves.toMatchObject({
      diagnostics: [
        warn(
          'mootant cannot expand the value of FILES in the test command, so it keeps it as written; give FILES in the env option of the adapter.',
        ),
      ],
      env: { FILES: '$(ls)' },
    })
  })
})
