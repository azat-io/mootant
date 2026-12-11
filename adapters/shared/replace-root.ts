/**
 * What stands for the project root in the strings of the settings.
 */
const ROOT = '<root>'

/**
 * Replaces the project root in every string of a value of plain JSON, so that
 * settings that name paths in the project stay the same when it moves.
 *
 * @param value - Settings, or a part of them.
 * @param root - Path of the project root, as the strings name it.
 * @returns A copy with `<root>` in place of the root.
 */
export function replaceRoot(value: unknown, root: string): unknown {
  if (typeof value === 'string') {
    return value.replaceAll(root, ROOT)
  }
  if (Array.isArray(value)) {
    return value.map(item => replaceRoot(item, root))
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        replaceRoot(item, root),
      ]),
    )
  }
  return value
}
