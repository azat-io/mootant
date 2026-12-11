import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { build } from 'vite'
import path from 'node:path'

/**
 * Root of the repository.
 */
let root = path.resolve(import.meta.dirname, '../..')

/**
 * Builds the preload of an adapter whose tests run in processes of their own,
 * with the shared module hooks and, for node:test, its reporter, from the
 * sources into a new temporary directory, since Node cannot load the sources
 * with their imports without extensions in a test process.
 *
 * @param adapter - Directory of the adapter under `adapters`.
 * @returns Absolute path of the built preload, and a function that removes the
 *   directory.
 */
export async function buildPreload(adapter: 'node-test' | 'mocha'): Promise<{
  remove(): Promise<void>
  path: string
}> {
  let output = await mkdtemp(path.join(tmpdir(), 'mootant-preload-'))
  await build({
    build: {
      lib: {
        entry: [
          ...(adapter === 'node-test' ?
            ['adapters/node-test/preload/reporter.ts']
          : []),
          `adapters/${adapter}/preload/preload.ts`,
          'adapters/shared/preload/hooks.ts',
        ],
        formats: ['es'],
      },
      rolldownOptions: {
        output: { entryFileNames: '[name].js', preserveModules: true },
        external: id => !id.startsWith('.') && !path.isAbsolute(id),
      },
      emptyOutDir: false,
      outDir: output,
      minify: false,
    },
    logLevel: 'silent',
    configFile: false,
    root,
  })
  return {
    path: path.join(output, `adapters/${adapter}/preload/preload.js`),
    remove: () => rm(output, { recursive: true, force: true }),
  }
}
