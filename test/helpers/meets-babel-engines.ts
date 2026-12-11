/**
 * Tells whether a Node version meets the engines of `@babel/register` 8:
 * `^22.18.0 || >=24.11.0`.
 *
 * @param version - Version of the Node of the test processes; by default that
 *   of this process, which runs those of the Mocha adapter.
 * @returns Whether `@babel/register` 8 runs on that Node.
 */
export function meetsBabelEngines(version = process.versions.node): boolean {
  let [major = 0, minor = 0] = version.split('.').map(Number)
  return major === 22 ?
      minor >= 18
    : major > 24 || (major === 24 && minor >= 11)
}
