import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdir, rm } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

import type { MochaInspectUnit } from '../../../../adapters/mocha/types/mocha-inspect-unit'

import { inspectOptions } from '../../../../adapters/mocha/preload/inspect-options'
import { createMochaProject } from '../../../helpers/create-mocha-project'
import { resolveMocha } from '../../../../adapters/mocha/resolve-mocha'

/* Cspell:words mocharc */

/**
 * Line of Mocha's debug output that gives the command of the child it forks.
 */
const FORK_COMMAND = /forking child process via command: (?<command>.*)\n/u

/**
 * Working directory of the test process, which each test moves to its project.
 */
let cwd = process.cwd()

/**
 * Roots of the projects of the current test.
 */
let roots: string[] = []

/**
 * Copies the inspect fixture with the given Mocha and makes its root the
 * working directory, as it is in the inspect's process.
 *
 * @param major - Major version of Mocha.
 * @param files - Files to write into the copy, by path from its root.
 * @returns Root of the copy, and a unit of the inspect with its Mocha.
 */
async function createProject(
  major: 10 | 11 | 12,
  files: Record<string, string> = {},
): Promise<{ unit: MochaInspectUnit; root: string }> {
  let root = await createMochaProject('inspect', major)
  roots.push(root)
  await Promise.all(
    Object.entries(files).map(async ([file, text]) => {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true })
      await writeFile(path.join(root, file), text)
    }),
  )
  process.chdir(root)
  let { modules } = await resolveMocha(root)
  return {
    unit: {
      out: path.join(root, 'out.jsonl'),
      mode: 'inspect',
      moves: true,
      modules,
    },
    root,
  }
}

describe('inspectOptions', () => {
  beforeEach(() => {
    vi.stubEnv('MOCHA_OPTIONS', undefined)
  })

  afterEach(async () => {
    process.chdir(cwd)
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await Promise.all(
      roots.map(root => rm(root, { recursive: true, force: true })),
    )
    roots = []
  })

  describe.each([10, 11, 12] as const)('on Mocha %i', major => {
    it('lists the files of the default spec with the defaults of the run', async () => {
      let { unit, root } = await createProject(major)

      expect(inspectOptions(unit, [])).toStrictEqual({
        options: expect.objectContaining({
          extension: ['js', 'cjs', 'mjs'],
          _: [],
        }) as unknown,
        files: [path.join(root, 'test/a.test.js')],
        kind: 'inspect',
        timeouts: true,
        config: null,
        plugins: [],
        child: null,
        setup: [],
        node: [],
      })
    })

    it('lists the --file files as the setup and leaves them out of the files', async () => {
      let { unit, root } = await createProject(major)

      expect(
        inspectOptions(unit, [
          '--recursive',
          '--file',
          'test/a.test.js',
          '--file',
          'setup.js',
        ]),
      ).toMatchObject({
        setup: [path.join(root, 'test/a.test.js'), path.join(root, 'setup.js')],
        files: [path.join(root, 'test/nested/c.test.js')],
      })
    })

    it('sorts and ignores files as the options say', async () => {
      let { unit, root } = await createProject(major)

      expect(
        inspectOptions(unit, [
          '--recursive',
          '--sort',
          '--ignore',
          'spec/**',
          'test',
          'spec',
        ]).files,
      ).toStrictEqual([
        path.join(root, 'test/a.test.js'),
        path.join(root, 'test/nested/c.test.js'),
      ])
    })

    it('reads the rc file Mocha finds', async () => {
      let { unit, root } = await createProject(major, {
        '.mocharc.json': '{ "spec": "spec" }',
      })

      expect(inspectOptions(unit, [])).toMatchObject({
        files: [path.join(root, 'spec/d.spec.js')],
        config: path.join(root, '.mocharc.json'),
      })
    })

    it('reads the rc file the last --config names, and none after a later --no-config', async () => {
      let { unit, root } = await createProject(major, {
        '.mocharc.json': '{ "spec": "test/nested" }',
        'ci.json': '{ "spec": "spec" }',
      })
      let ci = {
        files: [path.join(root, 'spec/d.spec.js')],
        config: path.join(root, 'ci.json'),
      }

      expect(inspectOptions(unit, ['--config', 'ci.json'])).toMatchObject(ci)
      expect(inspectOptions(unit, ['--config=ci.json'])).toMatchObject(ci)
      expect(
        inspectOptions(unit, ['--no-config', '--config', 'ci.json']),
      ).toMatchObject(ci)
      expect(
        inspectOptions(unit, ['--config', 'ci.json', '--no-config']),
      ).toMatchObject({
        files: [path.join(root, 'test/a.test.js')],
        config: null,
      })
    })

    it('reads MOCHA_OPTIONS', async () => {
      vi.stubEnv('MOCHA_OPTIONS', '--file setup.js')
      let { unit, root } = await createProject(major)

      expect(inspectOptions(unit, [])).toMatchObject({
        files: [path.join(root, 'test/a.test.js')],
        setup: [path.join(root, 'setup.js')],
      })
    })

    it('moves Node flags as bin/mocha.js does, by their names without v8-', async () => {
      let { unit } = await createProject(major)
      let argv = ['--expose-gc', '--v8-stack-trace-limit=50']

      expect(inspectOptions(unit, argv).node).toStrictEqual([
        '--expose-gc',
        '--stack-trace-limit=50',
      ])
      expect(
        inspectOptions({ ...unit, moves: false }, argv).node,
      ).toStrictEqual([])
    })

    it('turns timeouts off for an inspect or inspect-brk key that the binary moves, as bin/mocha.js does', async () => {
      let { unit } = await createProject(major)

      expect(
        [
          [],
          ['--inspect'],
          ['--inspect=0', '--timeout', '50'],
          ['--inspect-brk'],
          ['--v8-inspect'],
          ['--inspect-port=0'],
          ['--node-option', 'inspect'],
          ['--node-option', 'inspect=0'],
          ['--node-option', 'inspect-brk', '--node-option', 'no-warnings'],
          ['--inspect', '--node-option', 'no-warnings'],
        ].map(argv => inspectOptions(unit, argv).timeouts),
      ).toStrictEqual([
        true,
        false,
        false,
        false,
        false,
        true,
        false,
        true,
        false,
        false,
      ])
      expect(
        inspectOptions({ ...unit, moves: false }, ['--inspect']),
      ).toMatchObject({ timeouts: true, node: [] })
    })

    it('moves only the node-option values when the options have them', async () => {
      let { unit } = await createProject(major, {
        '.mocharc.json': '{ "node-option": ["no-warnings"] }',
      })

      expect(inspectOptions(unit, ['--expose-gc']).node).toStrictEqual([
        '--no-warnings',
      ])
    })

    it('reads node-option by its dashed name only, as bin/mocha.js does', async () => {
      let { unit } = await createProject(major, {
        '.mocharc.json': '{ "nodeOption": ["no-warnings"] }',
      })

      expect(inspectOptions(unit, ['--expose-gc']).node).toStrictEqual([
        '--expose-gc',
      ])
    })

    it("records the arguments of the child that bin/mocha.js spawns for a Node flag or a node-option among the options as that Mocha's own bin/mocha.js spawns it, which it prints under DEBUG", async () => {
      let { unit, root } = await createProject(major, {
        '.mocharc.json': '{ "spec": "spec", "grep": "d" }',
        'empty.json': '{ "node-option": [] }',
      })
      let { directory } = await resolveMocha(root)
      let runs = [
        ['--expose-gc', '--inspect=0', '--timeout', '50'],
        ['--node-option', 'expose-gc', '--recursive', '--file', 'setup.js'],
        ['--config', 'empty.json'],
      ]
      let spawned = runs.map(
        argv =>
          FORK_COMMAND.exec(
            spawnSync(
              process.execPath,
              [path.join(root, 'node_modules/mocha/bin/mocha.js'), ...argv],
              {
                env: {
                  ...process.env,
                  DEBUG: 'mocha:cli:mocha',
                  DEBUG_COLORS: 'no',
                },
                encoding: 'utf8',
                timeout: 30_000,
                cwd: root,
              },
            ).stderr,
          )?.groups?.['command'],
      )

      expect(
        runs.map(argv => {
          let { child, node } = inspectOptions(unit, argv)
          return [
            process.execPath,
            ...node,
            path.join(directory, 'lib/cli/cli.js'),
            ...(child?.args ?? []),
          ].join(' ')
        }),
      ).toStrictEqual(spawned)
    })

    it('records the environment as loading the options left it, which the child that bin/mocha.js spawns inherits', async () => {
      vi.stubEnv('SUITE', undefined)
      vi.stubEnv('GONE', 'here')
      vi.stubEnv('KEPT', 'same')
      let { unit } = await createProject(major, {
        '.mocharc.cjs':
          "process.env.SUITE = 'spawned'\nprocess.env.KEPT = 'same'\ndelete process.env.GONE\nmodule.exports = { 'node-option': ['no-warnings'] }\n",
      })

      let environment = inspectOptions(unit, []).child?.env ?? {}

      expect(new Set(Object.keys(environment))).toStrictEqual(
        new Set(Object.keys(process.env)),
      )
      expect(
        Object.keys(environment).filter(
          name => environment[name] !== process.env[name],
        ),
      ).toStrictEqual([])
      expect([
        environment['SUITE'],
        environment['KEPT'],
        Object.hasOwn(environment, 'GONE'),
      ]).toStrictEqual(['spawned', 'same', false])
    })

    it('records no child when bin/mocha.js runs Mocha in its own process, and none under _mocha', async () => {
      let { unit } = await createProject(major)

      expect([
        inspectOptions(unit, ['--grep', 'a']).child,
        inspectOptions({ ...unit, moves: false }, ['--expose-gc']).child,
        inspectOptions({ ...unit, moves: false }, [
          '--node-option',
          'no-warnings',
        ]).child,
      ]).toStrictEqual([null, null, null])
    })

    it('records the files that Mocha requires for a ui and a reporter given by a path from the working directory: bare, from ./ or absolute', async () => {
      let { unit, root } = await createProject(major, {
        'reporters/custom.js': '',
        'src/ui.cjs': '',
      })
      let files = [
        path.join(root, 'src/ui.cjs'),
        path.join(root, 'reporters/custom.js'),
      ]

      expect(
        [
          ['--ui', 'src/ui.cjs', '--reporter', 'reporters/custom'],
          ['--ui', './src/ui.cjs', '--reporter', './reporters/custom.js'],
          [
            '--ui',
            files[0]!,
            '--reporter',
            path.join(root, 'reporters/custom'),
          ],
        ].map(argv => inspectOptions(unit, argv).plugins),
      ).toStrictEqual([files, files, files])
    })

    it("records no file for Mocha's own names, though a file of the root has that name, none for a list or a value that names no file, and a package's file over one of the root", async () => {
      let { unit, root } = await createProject(major, {
        'github-actions.js': '',
        'spec/index.js': '',
        'debug.js': '',
        'bdd.js': '',
      })

      expect(
        [
          ['--ui', 'bdd', '--reporter', 'spec'],
          ['--ui', 'a', '--ui', 'b', '--reporter', 'missing'],
          ['--reporter', 'github-actions'],
          ['--reporter', 'debug'],
        ].map(argv => inspectOptions(unit, argv).plugins),
      ).toStrictEqual([
        [],
        [],
        major === 12 ? [] : [path.join(root, 'github-actions.js')],
        [expect.stringMatching(/[/\\]node_modules[/\\]debug[/\\]/u)],
      ])
    })

    it('keeps the defaults of the run when a one-and-done flag skips the configuration', async () => {
      let { unit, root } = await createProject(major, {
        '.mocharc.json': '{ "spec": "spec" }',
      })

      expect(
        inspectOptions(unit, ['--list-interfaces', 'test/a.test.js']),
      ).toMatchObject({
        options: { 'list-interfaces': true, _: ['test/a.test.js'] },
        files: [path.join(root, 'test/a.test.js')],
      })
    })
  })

  it('reads the files of a Mocha that lists them as an array', async () => {
    let { unit, root } = await createProject(12, {
      'collect-files.js':
        "let path = require('node:path')\nmodule.exports = ({ file, spec }) => [...file, ...spec].map(item => path.resolve(item))\n",
    })

    expect(
      inspectOptions(
        {
          ...unit,
          modules: {
            ...unit.modules,
            collectFiles: path.join(root, 'collect-files.js'),
          },
        },
        ['--file', 'setup.js', 'test/a.test.js'],
      ),
    ).toMatchObject({
      files: [path.join(root, 'test/a.test.js')],
      setup: [path.join(root, 'setup.js')],
    })
  })
})
