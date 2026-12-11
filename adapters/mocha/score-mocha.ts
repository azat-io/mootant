/* Cspell:words mocharc */

import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

import type { DetectionScore } from '../../types/adapter/built-in-adapters'

import { readTestChains } from '../shared/read-test-scripts'
import { readMochaCall } from './read-mocha-call'

/**
 * Names of the rc files Mocha 10, 11 or 12 looks for by itself in the root,
 * `.mocharc.mjs` only from 12 on.
 */
const MOCHA_RC_NAME = /^\.mocharc\.(?:[cm]?js|jsonc?|ya?ml)$/u

/**
 * Tells how surely a project runs its tests with Mocha: a command of a script
 * it runs its tests with calls Mocha as the start reads it, or ts-mocha, so
 * that the start names what to run in its place (2); Mocha is a dependency or a
 * development dependency, `package.json` has a `mocha` key, or the root has an
 * rc file that Mocha looks for by itself (1); or none of these (0). A file or a
 * flag value named like Mocha, as in `node --test test/mocha.js`, gives no 2,
 * but for an option value that the readers take for the command: a coverage
 * tool's in a form that `findWrapped` does not know, or one of `env`'s or npx's
 * options (`readCommandPrefix`). Starting the session reports a version mootant
 * does not support, a Mocha that is missing, and ts-mocha.
 *
 * @param root - Project root.
 * @returns Score of the detection.
 */
export async function scoreMocha(root: string): Promise<DetectionScore> {
  let scripts = await readTestChains(root)
  if (scripts.some(({ chain }) => chain.some(callsMocha))) {
    return 2
  }
  if (await namesMocha(root)) {
    return 1
  }
  let names = await readdir(root)
  return names.some(name => MOCHA_RC_NAME.test(name)) ? 1 : 0
}

/**
 * Checks whether the `package.json` of the root names Mocha: in its
 * dependencies or development dependencies, or as the `mocha` key, which holds
 * Mocha's options.
 *
 * @param root - Project root.
 * @returns True when it does; false otherwise or without a readable
 *   `package.json`.
 */
async function namesMocha(root: string): Promise<boolean> {
  try {
    let manifest = JSON.parse(
      await readFile(path.join(root, 'package.json'), 'utf8'),
    ) as { devDependencies?: object; dependencies?: object }
    return (
      Object.hasOwn(manifest, 'mocha') ||
      Object.hasOwn(
        { ...manifest.dependencies, ...manifest.devDependencies },
        'mocha',
      )
    )
  } catch {
    return false
  }
}

/**
 * Checks whether one simple command of a test script calls Mocha or ts-mocha as
 * the start reads it (`readMochaCall`), which throws on ts-mocha to name what
 * to run in its place. The exports before the command give a call only its
 * variables, so none are passed.
 *
 * @param words - Words of the command, with what they keep marked.
 * @returns True when it calls either.
 */
function callsMocha(words: readonly string[]): boolean {
  try {
    return readMochaCall(words, []) !== null
  } catch {
    return true
  }
}
