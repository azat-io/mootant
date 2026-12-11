import { userInfo, tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import path from 'node:path'

/**
 * Separator of path segments as this module loads.
 */
let { sep } = path

/**
 * Makes the filter that tells which paths test code reads count as inputs of
 * its verdicts. A path counts wherever it is, outside the project root, in the
 * temporary directory and in `node_modules` too, a `node_modules` directory
 * itself included, but not when it is that of the root or of a directory that
 * holds it, whose names an install changes as the files that tell what was
 * installed there show and where mootant makes its cache in a root that has
 * none, when it lies in a `node_modules/.cache` directory, where tools keep the
 * caches they write as they run, mootant's own among them, when it lies in
 * mootant's work directory, when it is a directory that holds the root, as
 * tools look through those on their way up to their configuration while their
 * names change with whatever lies beside the project, or when it lies in the
 * cache tsx keeps in the temporary directory, `tsx-<user id>` and the `tsx` of
 * older versions, which follows the sources and the `tsconfig` files that count
 * while any process that compiles something new changes it, or in the one
 * v8-compile-cache keeps there for ts-node, which loads TypeScript through it,
 * `v8-compile-cache-<user id>` and the `v8-compile-cache` of a process without
 * one, whose compiled code holds only for the text it was made from while any
 * process that compiles something new rewrites it. What the code wrote or made
 * itself is left to `trackFileInputs`. The directories are taken now, before
 * test code runs, as given and by their real paths, and those that hold the
 * root also in the other form of the temporary directory when the root lies in
 * it, so a test that changes `TMPDIR` or replaces a function of `node:path`
 * changes nothing; a call of the filter compares strings only.
 *
 * @param places - Where the run is.
 * @param places.directory - Work directory of the run.
 * @param places.root - Project root.
 * @returns Whether an absolute path that was read counts.
 */
export function createInputFilter(places: {
  directory: string
  root: string
}): (file: string) => boolean {
  let { root } = places
  let temporary = listForms(path.resolve(tmpdir()))
  let inWork = createMatcher(listForms(places.directory))
  let { geteuid } = process
  let user = geteuid === undefined ? userInfo().username : geteuid()
  let inCaches = createMatcher(
    temporary.flatMap(directory => [
      path.join(directory, `tsx-${user}`),
      path.join(directory, 'tsx'),
      path.join(directory, `v8-compile-cache-${user}`),
      path.join(directory, 'v8-compile-cache'),
    ]),
  )
  let forms = listRootForms(root, temporary)
  let above = new Set(forms.flatMap(form => [...listAbove(form)]))
  let installed = new Set(
    [...forms, ...above].map(directory => path.join(directory, 'node_modules')),
  )
  let caches = `${sep}node_modules${sep}.cache`
  return file =>
    !installed.has(file) &&
    !file.endsWith(caches) &&
    !file.includes(`${caches}${sep}`) &&
    !above.has(file) &&
    !inWork(file) &&
    !inCaches(file)
}

/**
 * Lists the forms of the root: as given, by its real path, and each of those in
 * the other form of the temporary directory when it lies in one, such as
 * `/var/folders/…` for `/private/var/folders/…` on macOS.
 *
 * @param root - Project root.
 * @param temporary - Forms of the temporary directory.
 * @returns The forms, each once.
 */
function listRootForms(root: string, temporary: readonly string[]): string[] {
  let forms = listForms(root)
  let translated = forms.flatMap(form => {
    // eslint-disable-next-line azat-io/no-repeated-array-search -- Both lists hold at most two forms.
    let holder = temporary.find(directory => createMatcher([directory])(form))
    return holder === undefined ?
        []
      : temporary.map(other => `${other}${form.slice(holder.length)}`)
  })
  return [...new Set([...forms, ...translated])]
}

/**
 * Lists the directories that hold a path, up to the root of the file system.
 *
 * @param file - Absolute path.
 * @returns The directories, not the path itself.
 */
function listAbove(file: string): Set<string> {
  let above = new Set<string>()
  let current = file
  let parent = path.dirname(current)
  while (parent !== current) {
    above.add(parent)
    current = parent
    parent = path.dirname(current)
  }
  return above
}

/**
 * Makes a test of whether a path is one of some directories or lies in one.
 *
 * @param directories - Absolute directories.
 * @returns The test.
 */
function createMatcher(
  directories: readonly string[],
): (file: string) => boolean {
  let prefixes = directories.map(directory => `${directory}${sep}`)
  return file =>
    directories.includes(file) ||
    prefixes.some(prefix => file.startsWith(prefix))
}

/**
 * Lists a directory as given and by its real path, which differ for
 * `/var/folders/…` and `/private/var/folders/…` on macOS.
 *
 * @param directory - Absolute path.
 * @returns Both forms, the same path twice when they do not differ, or only the
 *   given one when the directory is missing.
 */
function listForms(directory: string): string[] {
  try {
    return [directory, realpathSync(directory)]
  } catch {
    return [directory]
  }
}
