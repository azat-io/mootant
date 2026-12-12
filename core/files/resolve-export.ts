import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

/**
 * Conditions of a plain import in Node.js, besides `default`, which every
 * object of conditions matches.
 */
const CONDITIONS = new Set(['node-addons', 'module-sync', 'import', 'node'])

/**
 * Finds the file that a plain import of an entry of a package loads in Node.js.
 * The `exports` of its `package.json` pick the file as Node.js does for a plain
 * import, under the conditions `node-addons`, `module-sync`, `node`, `import`
 * and `default`, with subpath patterns and fallback arrays. Conditions added
 * with `--conditions` and module hooks are not followed: with them, Node.js can
 * load another file, such as another build of the same package. A package
 * without `exports` gives its main file for `.`, found as `require` finds it,
 * and the file at the subpath for any other entry.
 *
 * @param directory - Directory of the package.
 * @param subpath - Entry of the package: `.` or a path starting with `./`.
 * @returns Real path of the file.
 * @throws {Error} When the `exports` of the package leave the entry out, or
 *   when its file is missing.
 */
export function resolveExport(directory: string, subpath: string): string {
  let manifest = path.join(directory, 'package.json')
  let { exports } = JSON.parse(readFileSync(manifest, 'utf8')) as {
    exports?: unknown
  }
  let target: undefined | string | null = subpath
  if (exports !== undefined && exports !== null) {
    target = findTarget(exports, subpath)
  } else if (subpath === '.') {
    target = createRequire(manifest).resolve('./')
  }
  if (target === undefined || target === null) {
    throw new Error(`The exports of ${manifest} leave out ${subpath}.`)
  }
  return realpathSync(path.resolve(directory, target))
}

/**
 * Picks the target of an entry from the `exports` of a package, as Node.js
 * does: the target of the entry's own key, else that of the most specific
 * subpath pattern matching it, whose `*` stands for the part it matched. A
 * pattern is more specific with more text before its `*`, then with a longer
 * key. A string, an array, or an object with no key starting with `.` is the
 * target of `.` alone.
 *
 * @param exports - The `exports` field of the package, not null.
 * @param subpath - Entry of the package.
 * @returns Path of the file, relative to the package; null when the target
 *   leaves the entry out or is invalid; undefined when no key or condition
 *   gives one.
 */
function findTarget(
  exports: unknown,
  subpath: string,
): undefined | string | null {
  let sugar =
    typeof exports !== 'object' ||
    Array.isArray(exports) ||
    Object.keys(exports!).every(key => !key.startsWith('.'))
  let entries = (sugar ? { '.': exports } : exports) as Record<string, unknown>
  if (Object.hasOwn(entries, subpath)) {
    return pickTarget(entries[subpath], null)
  }
  let best: { match: string; base: number; key: string } | null = null
  for (let key of Object.keys(entries)) {
    let base = key.indexOf('*')
    let trailer = key.slice(base + 1)
    if (
      base !== -1 &&
      !trailer.includes('*') &&
      subpath.startsWith(key.slice(0, base)) &&
      subpath.endsWith(trailer) &&
      subpath.length >= key.length &&
      (best === null ||
        base > best.base ||
        (base === best.base && key.length > best.key.length))
    ) {
      best = {
        match: subpath.slice(base, subpath.length - trailer.length),
        base,
        key,
      }
    }
  }
  return best === null ? undefined : pickTarget(entries[best.key], best.match)
}

/**
 * Picks the file of an export target, as Node.js does: a path starting with
 * `./`, where every `*` stands for the part a pattern matched; in an object,
 * the first condition an import matches whose target gives a result; in an
 * array, the first item that gives a file.
 *
 * @param target - Target from `exports`.
 * @param match - Part of the entry a pattern matched, or null for an exact key.
 * @returns Path of the file, relative to the package; null when the target
 *   leaves the entry out or is invalid; undefined when no condition matches.
 */
function pickTarget(
  target: unknown,
  match: string | null,
): undefined | string | null {
  if (typeof target === 'string') {
    if (!target.startsWith('./')) {
      return null
    }
    return match === null ? target : target.replaceAll('*', match)
  }
  if (Array.isArray(target)) {
    let result: undefined | null = target.length === 0 ? null : undefined
    for (let item of target) {
      let picked = pickTarget(item, match)
      if (typeof picked === 'string') {
        return picked
      }
      result = picked === null ? null : result
    }
    return result
  }
  if (typeof target === 'object' && target !== null) {
    for (let [condition, value] of Object.entries(target)) {
      if (condition === 'default' || CONDITIONS.has(condition)) {
        let picked = pickTarget(value, match)
        if (picked !== undefined) {
          return picked
        }
      }
    }
    return undefined
  }
  return null
}
