import { readdir, lstat } from 'node:fs/promises'
import path from 'node:path'

import { createGlobPattern } from '../shared/create-glob-pattern'
import { compareCodeUnits } from '../../core/compare-code-units'
import { KEPT } from '../shared/kept'

/**
 * A `*`, `?` or `[` that matches file names, unless `KEPT` comes before it.
 */
const GLOB = /(?<!\0)[*?[]/u

/**
 * A character `createGlobPattern` must match as itself: one the shell keeps as
 * written, after `KEPT`, or a brace, which a POSIX shell does not expand.
 */
const LITERAL = /\0(?<kept>.)|(?<brace>[{}])/gu

/**
 * Expands a word of a command as `/bin/sh` does when it holds a `*`, `?` or `[`
 * that matches file names. Each part of the path between slashes that holds one
 * matches the names in its directory (`createGlobPattern`), with `**` as `*`
 * and braces as text, and names that start with a dot only when the part starts
 * with one; the other parts stay as written, and a path whose last part holds
 * none must exist. A relative word starts at the root.
 *
 * @param word - Word with `KEPT` before what the shell keeps as written.
 * @param root - Directory the command runs in.
 * @returns The paths it matches, sorted (`compareCodeUnits`), or the word
 *   itself when it matches none or holds nothing to match.
 */
export async function expandGlob(
  word: string,
  root: string,
): Promise<string[]> {
  if (!GLOB.test(word)) {
    return [word]
  }
  let parts = word.split('/')
  let found = await parts.reduce(
    async (previous, part) => matchPart(root, await previous, part),
    Promise.resolve(['']),
  )
  let paths = found.map(directory => directory.slice(0, -1))
  if (!GLOB.test(parts.at(-1)!)) {
    let exist = await Promise.all(
      paths.map(async file => {
        try {
          await lstat(locate(root, file))
          return true
        } catch {
          return false
        }
      }),
    )
    paths = paths.filter((_, index) => exist[index])
  }
  return paths.length === 0 ? [word] : paths.toSorted(compareCodeUnits)
}

/**
 * Matches one part of a path after each path the parts before it gave: as
 * written when it holds nothing to match, else against the names there.
 *
 * @param root - Directory the command runs in.
 * @param found - Paths the parts before gave, each with a slash at its end.
 * @param part - Part of the path between slashes, with `KEPT` before what the
 *   shell keeps as written.
 * @returns The paths with the part, each with a slash at its end.
 */
async function matchPart(
  root: string,
  found: readonly string[],
  part: string,
): Promise<string[]> {
  if (!GLOB.test(part)) {
    return found.map(directory => `${directory}${part.replaceAll(KEPT, '')}/`)
  }
  let pattern = createGlobPattern(part.replaceAll(LITERAL, '[$<kept>$<brace>]'))
  let lists = await Promise.all(
    found.map(async directory => {
      let names: string[] = []
      try {
        names = await readdir(locate(root, directory))
      } catch {}
      return names
        .filter(
          name =>
            (part.startsWith('.') || !name.startsWith('.')) &&
            pattern.test(name),
        )
        .map(name => `${directory}${name}/`)
    }),
  )
  return lists.flat()
}

/**
 * Turns a path of the command into one the file system reads, keeping a slash
 * at its end.
 *
 * @param root - Directory the command runs in.
 * @param file - Path as the command has it, relative to the root or absolute.
 * @returns Absolute path.
 */
function locate(root: string, file: string): string {
  return path.isAbsolute(file) ? file : path.join(root, file)
}
