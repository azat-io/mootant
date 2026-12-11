import { describe, expect, it } from 'vitest'

import { resolveCommand } from '../../../adapters/node-test/resolve-command'
import { parseCommand } from '../../../adapters/shared/parse-command'

/**
 * Resolves the first simple command of a command line.
 *
 * @param text - Command line.
 * @returns What `resolveCommand` gives.
 */
function resolve(text: string): ReturnType<typeof resolveCommand> {
  return resolveCommand(parseCommand(text)[0] ?? [], [])
}

describe('resolveCommand', () => {
  it('reads node with --test, its flags, files and variables', () => {
    expect(
      resolve(
        `A=1 cross-env --silent B=2 env C=3 node --import tsx --test 'test/**/*.test.ts'`,
      ),
    ).toStrictEqual({
      flags: [['--import', 'tsx'], ['--test']],
      env: { A: '1', B: '2', C: '3' },
      files: ['test/**/*.test.ts'],
      diagnostics: [],
      tool: 'node',
    })
    expect(resolve('/usr/local/bin/node.exe --test')).toMatchObject({
      tool: 'node',
    })
  })

  it('reads a flag of Node spelled with underscores as Node does, with its value', () => {
    expect(resolve('node --experimental_loader ./l.mjs --test')).toStrictEqual({
      flags: [['--experimental_loader', './l.mjs'], ['--test']],
      diagnostics: [],
      tool: 'node',
      files: [],
      env: {},
    })
  })

  it('reads binaries behind package managers', () => {
    for (let text of [
      'pnpm node --test',
      'pnpm exec node --test',
      'npx --yes node --test',
      'npm exec -- node --test',
      'npm x node --test',
      'yarn exec node --test',
      'yarn node --test',
    ]) {
      expect(resolve(text)).toMatchObject({ tool: 'node' })
    }
  })

  it('ignores scripts of the package and other commands', () => {
    for (let text of [
      'pnpm run test:unit',
      'pnpm test',
      'npm run x',
      'npm test',
      'yarn',
      'node test/size.js',
      'vitest run',
      'A=1',
      'bnt --help',
      'better-node-test -h',
      'c8 --reports-dir coverage/node vitest run',
      'nyc npm test',
    ]) {
      expect(resolve(text)).toBeNull()
    }
  })

  it.each<[string, ReturnType<typeof resolveCommand>]>([
    [
      'c8 node --test test/unit/*.test.js',
      {
        files: ['test/unit/*.test.js'],
        flags: [['--test']],
        diagnostics: [],
        tool: 'node',
        env: {},
      },
    ],
    [
      'nyc --reporter=lcov node --import tsx --test',
      {
        flags: [['--import', 'tsx'], ['--test']],
        diagnostics: [],
        tool: 'node',
        files: [],
        env: {},
      },
    ],
    [
      'c8 --reports-dir coverage/node node --test',
      {
        flags: [['--test']],
        diagnostics: [],
        tool: 'node',
        files: [],
        env: {},
      },
    ],
    [
      'A=1 npx c8 --all tsx --test a.ts',
      {
        flags: [['--import', 'tsx'], ['--test']],
        env: { A: '1' },
        diagnostics: [],
        files: ['a.ts'],
        tool: 'tsx',
      },
    ],
  ])(
    'reads the command that the coverage tool of %s runs, past its options and their values, without a warning',
    (text, command) => {
      expect(resolve(text)).toStrictEqual(command)
    },
  )

  it('reads tsx with --test as Node with tsx', () => {
    expect(
      resolve('tsx --tsconfig tsconfig.test.json --test --test-only a.ts'),
    ).toStrictEqual({
      flags: [['--import', 'tsx'], ['--test'], ['--test-only']],
      env: { TSX_TSCONFIG_PATH: 'tsconfig.test.json' },
      diagnostics: [],
      files: ['a.ts'],
      tool: 'tsx',
    })
    expect(resolve('tsx --tsconfig=b.json --test')).toMatchObject({
      env: { TSX_TSCONFIG_PATH: 'b.json' },
    })
    expect(resolve('tsx --tsconfig')).toBeNull()
    expect(resolve('tsx a.ts')).toBeNull()
  })

  it('reads better-node-test with coverage and a name pattern', () => {
    expect(
      resolve(
        "pnpm bnt --coverage 100 --coverage-exclude '**/*.test.ts' --coverage-include src --debug -t 'some name' a.test.ts",
      ),
    ).toStrictEqual({
      flags: [['--test-name-pattern=some name']],
      env: { NODE_ENV: 'test' },
      files: ['a.test.ts'],
      diagnostics: [],
      tool: 'bnt',
    })
    expect(resolve('better-node-test -t')).toMatchObject({
      flags: [['--test-name-pattern=']],
    })
  })

  it('reads borp', () => {
    expect(
      resolve(
        'borp --pattern "test/*.test.js" -p x -t 500 --timeout 600 -o --only --expose-gc -c 2 --reporter spec -C --coverage-exclude y z.test.js',
      ),
    ).toStrictEqual({
      flags: [
        ['--test-timeout', '500'],
        ['--test-timeout', '600'],
        ['--test-only'],
        ['--test-only'],
        ['--expose-gc'],
      ],
      files: ['test/*.test.js', 'x', 'z.test.js'],
      diagnostics: [],
      tool: 'borp',
      env: {},
    })
    expect(resolve('borp -p')).toMatchObject({ files: [''] })
    expect(resolve('borp -t')).toMatchObject({
      flags: [['--test-timeout', '']],
    })
  })
})
