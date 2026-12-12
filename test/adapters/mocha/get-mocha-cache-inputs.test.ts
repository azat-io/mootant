import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { MochaInspectRecord } from '../../../adapters/mocha/types/mocha-inspect-record'

import { TRANSFORM_CONFIG_NAMES } from '../../../adapters/shared/transform-config-names'
import { getMochaCacheInputs } from '../../../adapters/mocha/get-mocha-cache-inputs'
import { hashEnvironment } from '../../../adapters/shared/hash-environment'

/* Cspell:words mocharc */

/**
 * Names of the rc files Mocha looks for in the directory it runs in.
 */
const RC_NAMES = [
  '.mocharc.cjs',
  '.mocharc.js',
  '.mocharc.mjs',
  '.mocharc.yaml',
  '.mocharc.yml',
  '.mocharc.jsonc',
  '.mocharc.json',
]

/**
 * Temporary project of the current test, if any.
 */
let temporary = ''

/**
 * Builds the input of a session in `/p/app` without flags, variables, tsx or
 * Babel.
 *
 * @returns The input, whose fields a test may replace.
 */
function createInput(): Parameters<typeof getMochaCacheInputs>[0] {
  return {
    root: path.resolve('/p/app'),
    inspect: createInspect(),
    version: 'v26.14.0',
    mocha: '12.0.3',
    shellFiles: [],
    nodeFlags: [],
    babel: false,
    tsx: false,
    args: [],
    env: {},
    set: {},
  }
}

/**
 * Builds the record of an inspect.
 *
 * @param fields - Fields that differ from the defaults.
 * @returns The record.
 */
function createInspect(
  fields: Partial<MochaInspectRecord> = {},
): MochaInspectRecord {
  return {
    options: { _: [] },
    kind: 'inspect',
    timeouts: true,
    config: null,
    plugins: [],
    child: null,
    setup: [],
    files: [],
    node: [],
    ...fields,
  }
}

describe('getMochaCacheInputs', () => {
  afterEach(async () => {
    await rm(temporary, { recursive: true, force: true })
  })

  it("lists the rc files, the files the flags name, the paths a --require may take, the Node configuration file and Babel's files up from the root, and the settings with the root replaced", () => {
    let root = path.resolve('/p/app')
    let config = path.join(root, 'rc', '.mocharc.cjs')
    let environment = {
      MOCHA_OPTIONS: `--config ${path.join(root, '.mocharc.yml')}`,
      NODE_OPTIONS: `--import ${path.join(root, 'hooks.mjs')}`,
      MOCHA_COLORS: '1',
      BABEL_ENV: 'test',
      FORCE_COLOR: '3',
      NODE_ENV: 'test',
      A: '1',
    }
    let inspect = createInspect({
      options: {
        require: ['@babel/register', './setup'],
        'reporter-option': ['a=b'],
        reporterOption: ['a=b'],
        'watch-files': ['src'],
        _: ['test/a.test.js'],
        'watch-ignore': ['x'],
        watchFiles: ['src'],
        parallel: false,
        reporter: 'dot',
        timeout: 2000,
        watch: false,
        bail: true,
        ui: 'bdd',
        jobs: 2,
        config,
      },
      setup: [path.join(root, 'test', 'setup.js')],
      node: ['--enable-source-maps'],
      config,
    })
    let hashes = hashEnvironment(environment)
    let above = [root, path.dirname(root), path.dirname(path.dirname(root))]

    expect(
      getMochaCacheInputs({
        args: [
          '--config',
          'rc/.mocharc.cjs',
          '--package=pkg/package.json',
          'test',
        ],
        nodeFlags: ['--no-warnings', '--enable-source-maps'],
        set: { TEST_ROOT: path.join(root, 'fixtures') },
        version: 'v26.14.0',
        env: environment,
        mocha: '11.8.0',
        shellFiles: [],
        babel: true,
        tsx: false,
        inspect,
        root,
      }),
    ).toStrictEqual({
      settings: {
        options: {
          config: path.join('<root>', 'rc', '.mocharc.cjs'),
          require: ['@babel/register', './setup'],
          _: ['test/a.test.js'],
          timeout: 2000,
          ui: 'bdd',
        },
        mochaOptions: `--config ${path.join('<root>', '.mocharc.yml')}`,
        nodeOptions: `--import ${path.join('<root>', 'hooks.mjs')}`,
        nodeFlags: ['--no-warnings', '--enable-source-maps'],
        env: { TEST_ROOT: path.join('<root>', 'fixtures') },
        variables: [['NODE_ENV', hashes['NODE_ENV']]],
        mochaColors: hashes['MOCHA_COLORS'],
        forceColor: hashes['FORCE_COLOR'],
        babelEnv: hashes['BABEL_ENV'],
        version: 'v26.14.0',
        mocha: '11.8.0',
        childEnv: [],
      },
      files: [
        ...new Set([
          ...[
            ...RC_NAMES,
            'node.config.json',
            'package.json',
            'test/setup.js',
            'rc/.mocharc.cjs',
            'pkg/package.json',
            'hooks.mjs',
            '@babel/register',
            '@babel/register.js',
            'setup',
            'setup.js',
          ].map(name => path.join(root, name)),
          ...above.flatMap(directory =>
            [...TRANSFORM_CONFIG_NAMES, 'package.json'].map(name =>
              path.join(directory, name),
            ),
          ),
        ]),
      ].toSorted(),
      environment: { '': hashes },
    })
  })

  it.each([
    {
      flags: ['--env-file=test/.env'],
      name: 'the file of --env-file',
      listed: ['test/.env'],
      nodeOptions: '',
    },
    {
      flags: ['--env-file-if-exists', 'config/test.env'],
      name: 'the file of --env-file-if-exists',
      listed: ['config/test.env'],
      nodeOptions: '',
    },
    {
      flags: ['--experimental-config-file=config/node.json'],
      name: 'the file of --experimental-config-file',
      listed: ['config/node.json'],
      nodeOptions: '',
    },
    {
      name: 'the file of --config-file, as Node 26 spells that flag',
      flags: ['--config-file', 'config/node.json'],
      listed: ['config/node.json'],
      nodeOptions: '',
    },
    {
      flags: [
        '--loader',
        './loaders/hooks.mjs',
        '--experimental-loader=ts-node/esm',
      ],
      name: 'the module a --loader names by path, and not one a package name gives',
      listed: ['loaders/hooks.mjs'],
      nodeOptions: '',
    },
    {
      name: 'the module a loader of NODE_OPTIONS names by path, and not one a package name gives',
      nodeOptions:
        '--experimental-loader ./loaders/hooks.mjs --loader ts-node/esm',
      listed: ['loaders/hooks.mjs'],
      flags: [],
    },
  ])(
    'lists $name, which Node reads for the units where no unit records it, beside node.config.json',
    ({ nodeOptions, listed, flags }) => {
      let input = createInput()
      let plain = getMochaCacheInputs(input)
      let flagged = getMochaCacheInputs({
        ...input,
        env: nodeOptions === '' ? {} : { NODE_OPTIONS: nodeOptions },
        nodeFlags: flags,
      })

      expect(plain.files).toContain(path.join(input.root, 'node.config.json'))
      expect(flagged.files).toStrictEqual(
        [
          ...plain.files,
          ...listed.map(name => path.join(input.root, name)),
        ].toSorted(),
      )
    },
  )

  it('lists the files that name the shell of the scripts, above the root and missing ones too, since that shell decides how globs read', () => {
    let input = createInput()
    let shellFiles = [
      path.join(input.root, '.npmrc'),
      path.join(path.dirname(input.root), 'pnpm-workspace.yaml'),
    ]

    expect(getMochaCacheInputs({ ...input, shellFiles }).files).toStrictEqual(
      [...getMochaCacheInputs(input).files, ...shellFiles].toSorted(),
    )
  })

  it('lists the rc file the inspect found, above the root too, and not the file of a --config that Mocha does not read', () => {
    let input = createInput()
    let above = path.join(path.dirname(input.root), '.mocharc.json')
    let config = path.join(input.root, 'rc', '.mocharc.cjs')
    let found = getMochaCacheInputs({
      ...input,
      inspect: createInspect({ config: above }),
    })
    let named = getMochaCacheInputs({
      ...input,
      args: ['--config', 'first.yml', '--config', 'rc/.mocharc.cjs'],
      inspect: createInspect({ config }),
    })

    expect(found.files).toContain(above)
    expect(named.files).toContain(config)
    expect(named.files).not.toContain(path.join(input.root, 'first.yml'))
  })

  it("adds the tsconfig files of the root and those they extend when tsx loads, leaves Babel's files and BABEL_ENV out when no unit loaded @babel/register, holds no BABEL_ENV when Babel loads without it, and no hash of unset colors", async () => {
    temporary = await mkdtemp(path.join(tmpdir(), 'mootant-inputs-'))
    await writeFile(
      path.join(temporary, 'tsconfig.json'),
      '{ "extends": "./config/base.json" }',
    )
    await mkdir(path.join(temporary, 'config'))
    await writeFile(path.join(temporary, 'config', 'base.json'), '{}')
    let input = {
      ...createInput(),
      env: { BABEL_ENV: 'test' },
      root: temporary,
      tsx: true,
    }
    let inputs = getMochaCacheInputs(input)

    expect(inputs.files).toStrictEqual(
      [
        ...RC_NAMES,
        'config/base.json',
        'node.config.json',
        'package.json',
        'tsconfig.json',
      ]
        .map(name => path.join(temporary, name))
        .toSorted(),
    )
    expect(inputs.settings).toMatchObject({
      mochaOptions: null,
      nodeOptions: null,
      mochaColors: null,
      forceColor: null,
      babelEnv: null,
    })
    expect(
      getMochaCacheInputs({ ...input, babel: true, env: {} }).settings,
    ).toMatchObject({ babelEnv: null })
  })

  it("puts the variables the rc file set or removed for bin/mocha.js's child into the settings, sorted by name, each with the hash of its value in the units or null when removed", () => {
    let environment = { SUITE: 'spawned', A: '1' }
    let hashes = hashEnvironment(environment)

    expect(
      getMochaCacheInputs({
        ...createInput(),
        inspect: createInspect({
          child: { env: { SUITE: 'spawned', GONE: null }, args: [] },
        }),
        env: environment,
      }).settings,
    ).toMatchObject({
      childEnv: [
        ['GONE', null],
        ['SUITE', hashes['SUITE']],
      ],
    })
  })

  it('keeps NODE_ICU_DATA, NODE_PATH and NODE_PRESERVE_SYMLINKS among the variables, as Node reads them before any module', () => {
    let environment = {
      NODE_PRESERVE_SYMLINKS: '1',
      NODE_ICU_DATA: '/p/icu',
      NODE_PATH: '/p/lib',
    }
    let hashes = hashEnvironment(environment)
    let settings = getMochaCacheInputs({ ...createInput(), env: environment })
      .settings as {
      variables: [string, string][]
    }

    expect(settings.variables).toStrictEqual([
      ['NODE_ICU_DATA', hashes['NODE_ICU_DATA']],
      ['NODE_PATH', hashes['NODE_PATH']],
      ['NODE_PRESERVE_SYMLINKS', hashes['NODE_PRESERVE_SYMLINKS']],
    ])
  })
})
