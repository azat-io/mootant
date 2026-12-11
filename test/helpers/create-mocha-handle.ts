import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { MochaHandle } from '../../adapters/mocha/types/mocha-handle'
import type { SwitchedFile } from '../../types/adapter/switched-file'

/* Cspell:words unparse */

/**
 * Creates the handle of a Mocha 12 session in `/p` whose inspect found the
 * given test files and the setup file `/p/setup.js`, for tests that fake the
 * test processes.
 *
 * @param input - Test files and switched files of the session.
 * @param input.switched - Switched files of the context.
 * @param input.files - Absolute paths of the test files the inspect found, in
 *   order.
 * @returns Handle whose test processes run in a fresh work directory, which the
 *   caller removes.
 */
export async function createMochaHandle(input: {
  switched: SwitchedFile[]
  files: string[]
}): Promise<MochaHandle> {
  return {
    mocha: {
      modules: {
        collectFiles: '/m/lib/cli/collect-files.cjs',
        nodeFlags: '/m/lib/cli/node-flags.cjs',
        unparse: '/m/lib/cli/unparse-args.js',
        options: '/m/lib/cli/options.cjs',
        config: '/m/lib/cli/config.cjs',
        mocha: '/m/lib/mocha.cjs',
      },
      version: '12.0.3',
      directory: '/m',
    },
    inspect: {
      options: { file: ['setup.js'], _: [] },
      setup: ['/p/setup.js'],
      files: input.files,
      kind: 'inspect',
      timeouts: true,
      config: null,
      plugins: [],
      child: null,
      node: [],
    },
    context: {
      workDirectory: await mkdtemp(path.join(tmpdir(), 'mootant-mocha-')),
      files: input.switched,
      concurrency: null,
      root: '/p',
    },
    state: {
      teardownErrors: new Map(),
      instrumented: new Map(),
      modules: new Map(),
      plan: null,
      count: 0,
    },
    reporter: '/w/mocha/reporter.cjs',
    preload: '/w/preload/preload.js',
    args: ['/m/lib/cli/cli.js'],
    groups: new Set(),
    commonjs: false,
    node: 'node',
    pipe: false,
    workers: 2,
    tsx: false,
    spares: 0,
    env: {},
  }
}
