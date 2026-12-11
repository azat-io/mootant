import type { AddressInfo } from 'node:net'

import { createServer } from 'node:net'
import { onTestFinished } from 'vitest'

/**
 * Holds a free port on every interface until the current test ends, as another
 * process would.
 *
 * @returns The port, and a function that frees it before the test ends.
 */
export async function holdPort(): Promise<{
  release(): Promise<void>
  port: number
}> {
  let server = createServer()
  await new Promise<void>(resolve => {
    server.listen(0, resolve)
  })
  let { port } = server.address() as AddressInfo

  /**
   * Frees the port, once.
   */
  async function release(): Promise<void> {
    if (server.listening) {
      await new Promise<void>(resolve => {
        server.close(() => {
          resolve()
        })
      })
    }
  }

  onTestFinished(release)
  return { release, port }
}
