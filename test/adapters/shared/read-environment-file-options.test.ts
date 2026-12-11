import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { readEnvironmentFileOptions } from '../../../adapters/shared/read-environment-file-options'

/**
 * Roots of the current test, removed after it.
 */
let roots: string[] = []

/**
 * Makes a project root with files.
 *
 * @param files - Text of each file by its path relative to the root.
 * @returns Path of the root.
 */
async function createRoot(files: Record<string, string>): Promise<string> {
  let root = await mkdtemp(path.join(tmpdir(), 'mootant-env-file-'))
  roots.push(root)
  await Promise.all(
    Object.entries(files).map(([name, text]) =>
      writeFile(path.join(root, name), text),
    ),
  )
  return root
}

describe('readEnvironmentFileOptions', () => {
  afterEach(async () => {
    await Promise.all(
      roots.map(root => rm(root, { recursive: true, force: true })),
    )
    roots = []
  })

  it('reads NODE_OPTIONS from an env file given after = or as the next word, from the root or by an absolute path, and no other variable', async () => {
    let root = await createRoot({
      'units.env': 'NODE_OPTIONS=--require ./hook.cjs\nKEPT=file\n',
    })

    expect([
      readEnvironmentFileOptions(root, ['--env-file=units.env']),
      readEnvironmentFileOptions(root, [
        '--expose-gc',
        '--env-file',
        'units.env',
      ]),
      readEnvironmentFileOptions(root, [
        `--env-file-if-exists=${path.join(root, 'units.env')}`,
      ]),
    ]).toStrictEqual(
      Array.from({ length: 3 }, () => ({
        NODE_OPTIONS: '--require ./hook.cjs',
      })),
    )
  })

  it('takes the value of the last env file that sets it, as Node does', async () => {
    let root = await createRoot({
      'second.env': 'NODE_OPTIONS=--require ./second.cjs\n',
      'first.env': 'NODE_OPTIONS=--require ./first.cjs\n',
      'plain.env': 'KEPT=file\n',
    })

    expect([
      readEnvironmentFileOptions(root, [
        '--env-file=first.env',
        '--env-file=second.env',
        '--env-file=plain.env',
      ]),
      readEnvironmentFileOptions(root, ['--env-file=plain.env']),
    ]).toStrictEqual([{ NODE_OPTIONS: '--require ./second.cjs' }, {}])
  })

  it('parses an env file as Node does, with export, quotes and comments, and keeps an empty value', async () => {
    let root = await createRoot({
      'quoted.env':
        '# NODE_OPTIONS=--commented\nexport NODE_OPTIONS="--import ./a.mjs" # set\n',
      'single.env': "NODE_OPTIONS='--require ./b.cjs'\n",
      'empty.env': 'NODE_OPTIONS=\n',
    })

    expect(
      ['quoted', 'single', 'empty'].map(name =>
        readEnvironmentFileOptions(root, [`--env-file=${name}.env`]),
      ),
    ).toStrictEqual([
      { NODE_OPTIONS: '--import ./a.mjs' },
      { NODE_OPTIONS: '--require ./b.cjs' },
      { NODE_OPTIONS: '' },
    ])
  })

  it('reads nothing from a missing file, a flag without its file, or a flag that Node does not read as an env file', async () => {
    let root = await createRoot({
      'units.env': 'NODE_OPTIONS=--require ./hook.cjs\n',
    })

    expect([
      readEnvironmentFileOptions(root, ['--env-file-if-exists=missing.env']),
      readEnvironmentFileOptions(root, ['--env-file']),
      readEnvironmentFileOptions(root, ['--env_file=units.env']),
      readEnvironmentFileOptions(root, []),
    ]).toStrictEqual([{}, {}, {}, {}])
  })

  it('reads nothing beside a config file, whose nodeOptions NODE_OPTIONS in the environment would drop', async () => {
    let root = await createRoot({
      'units.env': 'NODE_OPTIONS=--require ./hook.cjs\n',
    })

    expect([
      readEnvironmentFileOptions(root, [
        '--env-file=units.env',
        '--experimental-config-file=node.config.json',
      ]),
      readEnvironmentFileOptions(root, [
        '--config-file',
        'node.config.json',
        '--env-file=units.env',
      ]),
      readEnvironmentFileOptions(root, [
        '--experimental-default-config-file',
        '--env-file=units.env',
      ]),
    ]).toStrictEqual([{}, {}, {}])
  })
})
