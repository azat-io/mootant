/* Cspell:words mocharc mochawesome */

import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { scoreMocha } from '../../../adapters/mocha/score-mocha'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Creates a temporary project.
 *
 * @param manifest - Content of its `package.json`, or null for none.
 * @param file - Name of an empty file in its root, if any.
 * @returns Absolute path of the project.
 */
async function createProject(
  manifest: object | null,
  file?: string,
): Promise<string> {
  root = await mkdtemp(path.join(tmpdir(), 'mootant-score-mocha-'))
  if (manifest !== null) {
    await writeFile(path.join(root, 'package.json'), JSON.stringify(manifest))
  }
  if (file !== undefined) {
    await writeFile(path.join(root, file), '')
  }
  return root
}

describe('scoreMocha', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it.each([
    'mocha',
    'mocha --recursive',
    'npx mocha',
    'pnpm exec mocha',
    'node_modules/.bin/mocha',
    'node_modules/.bin/_mocha',
    'cross-env NODE_ENV=test mocha',
    'nyc --reporter=lcov mocha',
    'istanbul cover _mocha -- -R spec',
    'node --require ts-node/register node_modules/mocha/bin/mocha.js',
    'node node_modules/.pnpm/mocha@12.0.3/node_modules/mocha/bin/mocha.js',
    'tsc && mocha "test/**/*.js"',
    'ts-mocha test/**/*.ts',
    'node node_modules/.bin/ts-mocha',
  ])('gives 2 when a test script calls Mocha or ts-mocha: %s', async test => {
    let project = await createProject({
      devDependencies: { mocha: '^12.0.0' },
      scripts: { test },
    })

    await expect(scoreMocha(project)).resolves.toBe(2)
  })

  it('follows the scripts a test script runs', async () => {
    let project = await createProject({
      scripts: { test: 'pnpm run unit', unit: 'mocha' },
    })

    await expect(scoreMocha(project)).resolves.toBe(2)
  })

  it.each([
    '.mocharc.yml',
    'test/.mocharc.json',
    'mochawesome',
    'mocha-junit-reporter',
    '@types/mocha',
    'node_modules/@types/mocha',
    'electron-mocha',
    'karma-mocha',
  ])(
    'gives 0 when a test script names %s and nothing else names Mocha',
    async word => {
      let project = await createProject({ scripts: { test: `echo ${word}` } })

      await expect(scoreMocha(project)).resolves.toBe(0)
    },
  )

  it.each([
    'node --test test/mocha.js',
    'node --test --test-name-pattern mocha',
    'node --test --test-name-pattern "mocha"',
    'c8 node --test test/mocha.js',
    'c8 --reports-dir coverage/mocha node --test',
  ])(
    'gives 0 when a test script runs node:test with node --test, whatever its files and flag values are called: %s',
    async test => {
      let project = await createProject({ scripts: { test } })

      await expect(scoreMocha(project)).resolves.toBe(0)
    },
  )

  it.each([
    { dependencies: { mocha: '^10.0.0' } },
    { devDependencies: { mocha: '^12.0.0' } },
    { mocha: { spec: 'test' } },
  ])(
    'gives 1 when package.json names Mocha and no test script calls it: %j',
    async fields => {
      let project = await createProject({
        scripts: { test: 'node --test' },
        ...fields,
      })

      await expect(scoreMocha(project)).resolves.toBe(1)
    },
  )

  it.each([
    '.mocharc.js',
    '.mocharc.cjs',
    '.mocharc.mjs',
    '.mocharc.yaml',
    '.mocharc.yml',
    '.mocharc.jsonc',
    '.mocharc.json',
  ])('gives 1 when the root has %s', async name => {
    let project = await createProject(
      { scripts: { test: 'node --test' } },
      name,
    )

    await expect(scoreMocha(project)).resolves.toBe(1)
  })

  it.each([
    '.mocharc.toml',
    'old.mocharc.yml',
    '.mocharc.json.bak',
    '.mocharc.xjs',
  ])(
    'gives 0 without a package.json or an rc file of Mocha, with %s in the root',
    async name => {
      let project = await createProject(null, name)

      await expect(scoreMocha(project)).resolves.toBe(0)
    },
  )
})
