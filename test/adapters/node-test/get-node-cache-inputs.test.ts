import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { getNodeCacheInputs } from '../../../adapters/node-test/get-node-cache-inputs'
import { hashEnvironment } from '../../../adapters/shared/hash-environment'

describe('getNodeCacheInputs', () => {
  it('lists files, settings and environment hashes', async () => {
    let root = await mkdtemp(path.join(tmpdir(), 'mootant-inputs-'))
    await writeFile(path.join(root, 'tsconfig.json'), '{}')
    let environment = {
      NODE_OPTIONS: '--conditions=dev',
      FORCE_COLOR: '1',
      NODE_ENV: 'test',
      A: '1',
    }
    let execArgv = [
      '--env-file=.env',
      '--env-file-if-exists',
      '.env.local',
      '--experimental-config-file',
      'cfg.json',
      '--env-file',
    ]
    let input = {
      setup: [path.join(root, 'setup.js')],
      set: { NODE_ENV: 'test' },
      version: 'v26.0.0',
      env: environment,
      tsx: false,
      execArgv,
      root,
    }
    let hashes = hashEnvironment(environment)

    expect(getNodeCacheInputs(input)).toStrictEqual({
      files: [
        path.join(root, 'node.config.json'),
        path.join(root, 'package.json'),
        path.join(root, 'setup.js'),
        path.join(root, '.env'),
        path.join(root, '.env.local'),
        path.join(root, 'cfg.json'),
      ],
      settings: {
        variables: [['NODE_ENV', hashes['NODE_ENV']]],
        forceColor: hashes['FORCE_COLOR'],
        nodeOptions: '--conditions=dev',
        env: { NODE_ENV: 'test' },
        version: 'v26.0.0',
        execArgv,
      },
      environment: { '': hashes },
    })

    let withTsx = getNodeCacheInputs({ ...input, tsx: true, env: {} })

    expect(withTsx.files).toContain(path.join(root, 'tsconfig.json'))
    expect(withTsx.settings).toMatchObject({
      nodeOptions: null,
      forceColor: null,
    })

    await rm(root, { recursive: true })
  })

  it('keeps the JSON text of the inputs, key order included, that the cache digests', () => {
    let input = {
      env: {
        NODE_OPTIONS: '--conditions=dev',
        NODE_ENV: 'test',
        LC_ALL: 'C',
        PWD: '/p',
        TZ: 'UTC',
        A: '1',
      },
      execArgv: [
        '--env-file=.env',
        '--import',
        'tsx',
        '--experimental-config-file',
        'cfg.json',
      ],
      set: { NODE_ENV: 'test' },
      setup: ['/p/setup.js'],
      version: 'v24.11.0',
      root: '/p',
      tsx: false,
    }
    let empty = {
      version: 'v26.14.0',
      execArgv: [],
      root: '/p',
      tsx: false,
      setup: [],
      env: {},
      set: {},
    }

    expect(JSON.stringify(getNodeCacheInputs(input))).toBe(
      [
        '{"settings":{"variables":[',
        '["LC_ALL","6b23c0d5f35d1b11f9b683f0b0a617355deb11277d91ae091d399c655b87940d"],',
        '["NODE_ENV","9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"],',
        '["TZ","7e5f76c94a635c217e282f79db4fc7ee4bfd9b64044166714067602cc4be620c"]],',
        '"nodeOptions":"--conditions=dev","version":"v24.11.0",',
        '"forceColor":null,"env":{"NODE_ENV":"test"},',
        '"execArgv":["--env-file=.env","--import","tsx","--experimental-config-file","cfg.json"]},',
        '"environment":{"":{',
        '"A":"6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b",',
        '"LC_ALL":"6b23c0d5f35d1b11f9b683f0b0a617355deb11277d91ae091d399c655b87940d",',
        '"NODE_ENV":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",',
        '"NODE_OPTIONS":"473e455fee27dda9d1c1a96f120c53db21b005be657ee3e2530fa0f9556a70a5",',
        '"PWD":"00d74baf14ea415c6164614838c91f834c38c3e564444dfa5bc3aa0d2809e265",',
        '"TZ":"7e5f76c94a635c217e282f79db4fc7ee4bfd9b64044166714067602cc4be620c",',
        '"*":"bd5499450af23a24f5b045b3462a518b9d459dd676ffa7e05c07865b536592d9"}},',
        '"files":["/p/node.config.json","/p/package.json","/p/setup.js","/p/.env","/p/cfg.json"]}',
      ].join(''),
    )
    expect(JSON.stringify(getNodeCacheInputs(empty))).toBe(
      [
        '{"settings":{"variables":[],"nodeOptions":null,"version":"v26.14.0",',
        '"forceColor":null,"env":{},"execArgv":[]},',
        '"environment":{"":{',
        '"*":"4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"}},',
        '"files":["/p/node.config.json","/p/package.json"]}',
      ].join(''),
    )
  })

  it('keeps NODE_ICU_DATA, NODE_PATH and NODE_PRESERVE_SYMLINKS among the variables, as Node reads them before any module', () => {
    let environment = {
      NODE_PRESERVE_SYMLINKS: '1',
      NODE_ICU_DATA: '/p/icu',
      NODE_PATH: '/p/lib',
    }
    let hashes = hashEnvironment(environment)
    let settings = getNodeCacheInputs({
      version: 'v26.14.0',
      env: environment,
      execArgv: [],
      root: '/p',
      tsx: false,
      setup: [],
      set: {},
    }).settings as { variables: [string, string][] }

    expect(settings.variables).toStrictEqual([
      ['NODE_ICU_DATA', hashes['NODE_ICU_DATA']],
      ['NODE_PATH', hashes['NODE_PATH']],
      ['NODE_PRESERVE_SYMLINKS', hashes['NODE_PRESERVE_SYMLINKS']],
    ])
  })
})
