import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// Loads the files of the project as Yarn's Plug'n'Play loader does: it reads
// them itself and ends the chain, leaving CommonJS to Node without a source.
let root = new URL('./', import.meta.url).href

export async function load(url, context, nextLoad) {
  if (!url.startsWith(root) || url.includes('/node_modules/')) {
    return nextLoad(url, context)
  }
  let format = url.endsWith('.cjs') ? 'commonjs' : 'module'
  return {
    source:
      format === 'module' ?
        await readFile(fileURLToPath(url), 'utf8')
      : undefined,
    shortCircuit: true,
    format,
  }
}
