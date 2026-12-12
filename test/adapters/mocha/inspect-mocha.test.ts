import {
  beforeEach,
  afterEach,
  beforeAll,
  describe,
  afterAll,
  expect,
  it,
} from 'vitest'
import { writeFile, mkdtemp } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { MochaCommand } from '../../../adapters/mocha/types/mocha-command'
import type { AdapterContext } from '../../../types/adapter/adapter-context'

import { inspectMocha } from '../../../adapters/mocha/inspect-mocha'
import { resolveMocha } from '../../../adapters/mocha/resolve-mocha'
import { createMochaScope } from '../../helpers/create-mocha-scope'
import { buildPreload } from '../../helpers/build-preload'

/* Cspell:words mocharc */

/**
 * Copies of fixtures of the current test, which `cleanUp` removes.
 */
let {
  createProject: copyProject,
  clearVariables,
  directories,
  cleanUp,
} = createMochaScope()

/**
 * Output the inspect passed on in the current test.
 */
let output: { file: string | null; text: string }[] = []

/**
 * Start of a JS rc file that prints 150,000 characters through a process of its
 * own, which exits only once all of them are written: the inspect's process
 * ends at once after the rc file, which on macOS drops what it still had queued
 * for a pipe.
 */
const PRINTS = `require('node:child_process').execFileSync(
  process.execPath,
  ['-e', "process.stdout.write('a'.repeat(150000))"],
  { stdio: ['ignore', 'inherit', 'inherit'], env: {} },
)
`

/**
 * Copies the inspect fixture with the given Mocha and makes a work directory.
 *
 * @param major - Major version of Mocha.
 * @param files - Files to write into the copy, by path from its root.
 * @returns Root of the copy and the context of a session in it.
 */
async function createProject(
  major: 10 | 11 | 12,
  files: Record<string, string> = {},
): Promise<{ context: AdapterContext; root: string }> {
  let root = await copyProject('inspect', major)
  let work = await mkdtemp(path.join(tmpdir(), 'mootant-work-'))
  directories.push(work)
  await Promise.all(
    Object.entries(files).map(([file, text]) =>
      writeFile(path.join(root, file), text),
    ),
  )
  return {
    context: {
      onOutput: (text, file) => {
        output.push({ file, text })
      },
      workDirectory: work,
      concurrency: null,
      files: [],
      root,
    },
    root,
  }
}

/**
 * Makes a Mocha command with Mocha's arguments.
 *
 * @param words - Mocha's arguments.
 * @param fields - Other fields of the command.
 * @returns A call of `mocha` with no variables and no Node flags, unless the
 *   fields give them.
 */
function createCommand(
  words: string[],
  fields: Partial<MochaCommand> = {},
): MochaCommand {
  return {
    diagnostics: [],
    binary: 'mocha',
    nodeFlags: [],
    args: words,
    env: {},
    ...fields,
  }
}

describe('inspectMocha', { timeout: 60_000 }, () => {
  let preload = { remove: () => Promise.resolve(), path: '' }

  beforeAll(async () => {
    preload = await buildPreload('mocha')
  }, 60_000)

  beforeEach(clearVariables)

  afterEach(async () => {
    await cleanUp()
    output = []
  })

  afterAll(async () => {
    await preload.remove()
  })

  describe.each([10, 11, 12] as const)('on Mocha %i', major => {
    it("reads the run in a process of its own with the units' environment, and loads no module that Mocha's --require names", async () => {
      let { context, root } = await createProject(major, {
        'print.cjs': "console.log('loaded')\n",
      })
      let groups = new Set<number>()
      let record = await inspectMocha({
        command: createCommand(['--require', './print.cjs', '--expose-gc']),
        env: { ...process.env, MOCHA_OPTIONS: '--file setup.js' },
        mocha: await resolveMocha(root),
        preload: preload.path,
        context,
        groups,
      })

      expect(record).toStrictEqual({
        child: {
          args: expect.arrayContaining([
            expect.stringMatching(/print\.cjs$/u),
          ]) as unknown,
          env: {},
        },
        options: expect.objectContaining({
          require: ['./print.cjs'],
          file: ['setup.js'],
          'expose-gc': true,
        }) as unknown,
        files: [path.join(root, 'test/a.test.js')],
        setup: [path.join(root, 'setup.js')],
        node: ['--expose-gc'],
        kind: 'inspect',
        timeouts: true,
        config: null,
        plugins: [],
      })
      expect(output).toStrictEqual([])
      expect(groups).toStrictEqual(new Set())
    })

    it.each<[string, Partial<MochaCommand>, NodeJS.ProcessEnv]>([
      [
        'the --require of NODE_OPTIONS',
        {},
        { NODE_OPTIONS: '--require ./bootstrap.cjs' },
      ],
      [
        'the --import of NODE_OPTIONS',
        {},
        { NODE_OPTIONS: '--import ./bootstrap.mjs' },
      ],
      [
        'the -r of the command',
        { nodeFlags: ['-r', './bootstrap.cjs'], binary: 'mocha.js' },
        {},
      ],
      [
        'the --import of the command',
        { nodeFlags: ['--import', './bootstrap.mjs'], binary: 'mocha.js' },
        {},
      ],
    ])(
      'reads the rc file after the module that %s loads, as bin/mocha.js runs after it',
      async (_, fields, environment) => {
        let { context, root } = await createProject(major, {
          '.mocharc.cjs':
            "module.exports = { spec: process.env.SUITE ?? 'test' }\n",
          'bootstrap.cjs': "process.env.SUITE = 'spec'\n",
          'bootstrap.mjs': "process.env.SUITE = 'spec'\n",
        })

        await expect(
          inspectMocha({
            env: { ...process.env, ...environment },
            command: createCommand([], fields),
            mocha: await resolveMocha(root),
            preload: preload.path,
            groups: new Set(),
            context,
          }),
        ).resolves.toMatchObject({
          files: [path.join(root, 'spec/d.spec.js')],
          config: path.join(root, '.mocharc.cjs'),
        })
      },
    )

    it("records the variables that the modules of NODE_OPTIONS and of the command's Node flags and the rc file set or removed for the child that bin/mocha.js spawns, a removed one as null, and removes the out file that held the whole environment", async () => {
      let { context, root } = await createProject(major, {
        'boot.cjs': "process.env.BOOT = '1'\ndelete process.env.GONE\n",
        '.mocharc.cjs': "process.env.RC = '1'\nmodule.exports = {}\n",
        'own.cjs': "process.env.OWN = '1'\n",
      })

      let record = await inspectMocha({
        command: createCommand(['--expose-gc'], {
          nodeFlags: ['-r', './own.cjs'],
          binary: 'mocha.js',
        }),
        env: {
          ...process.env,
          NODE_OPTIONS: '--require ./boot.cjs',
          GONE: 'here',
        },
        mocha: await resolveMocha(root),
        preload: preload.path,
        groups: new Set(),
        context,
      })

      expect(record.child?.env).toStrictEqual({
        GONE: null,
        BOOT: '1',
        OWN: '1',
        RC: '1',
      })
      expect(
        existsSync(path.join(context.workDirectory, 'inspect.jsonl')),
      ).toBe(false)
    })
  })

  it('moves no Node flags under _mocha', async () => {
    let { context, root } = await createProject(12)

    await expect(
      inspectMocha({
        command: createCommand(['--expose-gc'], { binary: '_mocha' }),
        mocha: await resolveMocha(root),
        preload: preload.path,
        groups: new Set(),
        env: process.env,
        context,
      }),
    ).resolves.toMatchObject({ node: [] })
  })

  it('runs the modules NODE_OPTIONS requires before it reads the run, and passes on what they print', async () => {
    let { context, root } = await createProject(12, {
      'hook.cjs': "console.log('loaded')\n",
    })

    await expect(
      inspectMocha({
        env: { ...process.env, NODE_OPTIONS: '--require ./hook.cjs' },
        mocha: await resolveMocha(root),
        command: createCommand([]),
        preload: preload.path,
        groups: new Set(),
        context,
      }),
    ).resolves.toMatchObject({ files: [path.join(root, 'test/a.test.js')] })
    expect(output).toStrictEqual([{ text: 'loaded\n', file: null }])
  })

  it('reads the run with a legacy loader with no module of its own that requires the preload', async () => {
    let { context, root } = await createProject(12, {
      'loader.mjs': 'export {}\n',
    })

    await expect(
      inspectMocha({
        command: createCommand([], {
          nodeFlags: ['--experimental-loader', './loader.mjs'],
        }),
        mocha: await resolveMocha(root),
        preload: preload.path,
        groups: new Set(),
        env: process.env,
        context,
      }),
    ).resolves.toMatchObject({ files: [path.join(root, 'test/a.test.js')] })
    expect(existsSync(path.join(context.workDirectory, 'preload.cjs'))).toBe(
      false,
    )
  })

  it('passes on what the process printed, such as the warnings of Mocha', async () => {
    let { context, root } = await createProject(12)

    await expect(
      inspectMocha({
        command: createCommand(['test', 'missing']),
        mocha: await resolveMocha(root),
        preload: preload.path,
        groups: new Set(),
        env: process.env,
        context,
      }),
    ).resolves.toMatchObject({ files: [path.join(root, 'test/a.test.js')] })
    expect(output).toStrictEqual([
      {
        text: 'Warning: Cannot find any files matching pattern "missing"\n',
        file: null,
      },
    ])
  })

  it('passes on only the last 100,000 characters of what the process printed', async () => {
    let { context, root } = await createProject(12, {
      '.mocharc.js': `${PRINTS}module.exports = {}\n`,
    })

    await expect(
      inspectMocha({
        mocha: await resolveMocha(root),
        command: createCommand([]),
        preload: preload.path,
        groups: new Set(),
        env: process.env,
        context,
      }),
    ).resolves.toMatchObject({ files: [path.join(root, 'test/a.test.js')] })
    expect(output).toStrictEqual([{ text: 'a'.repeat(100_000), file: null }])
  })

  it('rejects with what Mocha printed when it finds no test file', async () => {
    let { context, root } = await createProject(12)

    await expect(
      inspectMocha({
        command: createCommand(['nothing']),
        mocha: await resolveMocha(root),
        preload: preload.path,
        groups: new Set(),
        env: process.env,
        context,
      }),
    ).rejects.toThrow(
      new Error(
        `Mocha exited with code 1 before it listed the test files of ${root}:\nError: No test files found: "nothing"`,
      ),
    )
    expect(output).toStrictEqual([])
  })

  it('rejects with what Mocha printed when an option is wrong', async () => {
    let { context, root } = await createProject(12)
    let rejected = inspectMocha({
      command: createCommand(['--config', 'missing.json']),
      mocha: await resolveMocha(root),
      preload: preload.path,
      groups: new Set(),
      env: process.env,
      context,
    })

    await expect(rejected).rejects.toThrow(
      `Mocha exited with code 1 before it listed the test files of ${root}:\n`,
    )
    await expect(rejected).rejects.toThrow('Unable to read/parse missing.json')
    expect(output).toStrictEqual([])
  })

  it('rejects when the process is stopped by a signal', async () => {
    let { context, root } = await createProject(12, {
      '.mocharc.js': "process.kill(process.pid, 'SIGKILL')\n",
    })

    await expect(
      inspectMocha({
        mocha: await resolveMocha(root),
        command: createCommand([]),
        preload: preload.path,
        groups: new Set(),
        env: process.env,
        context,
      }),
    ).rejects.toThrow(
      new Error(
        `Mocha was stopped by SIGKILL before it listed the test files of ${root}.`,
      ),
    )
  })

  it('rejects with only the last 100,000 characters of what the process printed', async () => {
    let { context, root } = await createProject(12, {
      '.mocharc.js': `${PRINTS}process.kill(process.pid, 'SIGKILL')\n`,
    })

    await expect(
      inspectMocha({
        mocha: await resolveMocha(root),
        command: createCommand([]),
        preload: preload.path,
        groups: new Set(),
        env: process.env,
        context,
      }),
    ).rejects.toThrow(
      new Error(
        `Mocha was stopped by SIGKILL before it listed the test files of ${root}:\n${'a'.repeat(100_000)}`,
      ),
    )
    expect(output).toStrictEqual([])
  })

  it('starts no process once the run was interrupted', async () => {
    let { context, root } = await createProject(12)
    let reason = new Error('The run was interrupted.')

    await expect(
      inspectMocha({
        context: { ...context, signal: AbortSignal.abort(reason) },
        mocha: await resolveMocha(root),
        command: createCommand([]),
        preload: preload.path,
        groups: new Set(),
        env: process.env,
      }),
    ).rejects.toBe(reason)
    expect(existsSync(path.join(context.workDirectory, 'inspect.jsonl'))).toBe(
      false,
    )
  })
})
