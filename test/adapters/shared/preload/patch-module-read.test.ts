import { syncBuiltinESMExports, createRequire, Module } from 'node:module'
import { writeFile, realpath, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

import type { SourceSwitcher } from '../../../../adapters/shared/types/source-switcher'

import { patchModuleRead } from '../../../../adapters/shared/preload/patch-module-read'

/**
 * `fs.readFileSync` as Node made it, which the read switch replaces.
 */
let read = fs.readFileSync

/**
 * `Module.prototype.load` as Node made it, which the read switch replaces.
 */
let load: unknown = Reflect.get(Module.prototype, 'load')

/**
 * Byte order mark as it appears at the start of a text read as UTF-8.
 */
let mark = String.fromCodePoint(0xfe_ff)

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Writes files into a new temporary directory, which has its real path, as the
 * files Node loads have.
 *
 * @param files - Text of each file, by its name.
 * @returns Absolute path of each file, by its name.
 */
async function writeFiles(
  files: Record<string, string>,
): Promise<Record<string, string>> {
  directory = await realpath(
    await mkdtemp(path.join(tmpdir(), 'mootant-read-')),
  )
  let entries = Object.entries(files)
  await Promise.all(
    entries.map(([name, text]) => writeFile(path.join(directory, name), text)),
  )
  return Object.fromEntries(
    entries.map(([name]) => [name, path.join(directory, name)]),
  )
}

/**
 * Creates a switcher that appends `!` to the text of the files it plans.
 *
 * @param planned - Files the switch plan names, by absolute path.
 * @returns What the read switch asks.
 */
function createSwitcher(planned: string[]): SourceSwitcher {
  return {
    planned: file => planned.includes(file),
    has: file => planned.includes(file),
    switch: (_, code) => `${code}!`,
  }
}

describe('patchModuleRead', () => {
  afterEach(async () => {
    fs.readFileSync = read
    syncBuiltinESMExports()
    Reflect.set(Module.prototype, 'load', load)
    await rm(directory, { recursive: true, force: true })
  })

  it('switches the first string read of a planned file while it loads, after a Buffer read, and gives later reads the file as it is', async () => {
    let { 'a.js': a } = await writeFiles({ 'a.js': 'code' })
    let prototype = {
      load: (file: string) => [
        fs.readFileSync(file),
        fs.readFileSync(file, 'utf8'),
        fs.readFileSync(file, 'utf8'),
        fs.readFileSync(file, { encoding: 'utf8' }),
      ],
    }
    patchModuleRead(prototype, createSwitcher([a!]))

    expect(prototype.load(a!)).toStrictEqual([
      Buffer.from('code'),
      'code!',
      'code',
      'code',
    ])
    expect(fs.readFileSync(a!, 'utf8')).toBe('code')
  })

  it('switches only a read of exactly the innermost file that loads', async () => {
    let { 'a.js': a, 'b.js': b } = await writeFiles({
      'a.js': 'a',
      'b.js': 'b',
    })
    let reads: unknown[] = []
    let prototype = {
      load: (file: string): void => {
        if (file === b) {
          reads.push(fs.readFileSync(a!, 'utf8'), fs.readFileSync(b, 'utf8'))
          return
        }
        reads.push(fs.readFileSync(b!, 'utf8'))
        prototype.load(b!)
        reads.push(
          fs.readFileSync(pathToFileURL(file), 'utf8'),
          fs.readFileSync(file, 'utf8'),
        )
      },
    }
    patchModuleRead(prototype, createSwitcher([a!, b!]))
    prototype.load(a!)

    expect(reads).toStrictEqual(['b', 'a', 'b!', 'a', 'a!'])
  })

  it('leaves a read of a file the plan does not name as it is, the test file too', async () => {
    let { 'a.js': a } = await writeFiles({ 'a.js': 'a' })
    let prototype = { load: (file: string) => fs.readFileSync(file, 'utf8') }
    patchModuleRead(prototype, {
      switch: (_, code) => `${code}!`,
      planned: () => false,
      has: () => true,
    })

    expect(prototype.load(a!)).toBe('a')
  })

  it('gives the text as read when the switcher keeps it, and asks once per load', async () => {
    let { 'a.js': a } = await writeFiles({ 'a.js': 'a' })
    let asked: string[] = []
    let prototype = {
      load: (file: string) => [
        fs.readFileSync(file, 'utf8'),
        fs.readFileSync(file, 'utf8'),
      ],
    }
    patchModuleRead(prototype, {
      switch: (_, code) => {
        asked.push(code)
        return null
      },
      planned: () => true,
      has: () => true,
    })

    expect(prototype.load(a!)).toStrictEqual(['a', 'a'])
    expect(prototype.load(a!)).toStrictEqual(['a', 'a'])
    expect(asked).toStrictEqual(['a', 'a'])
  })

  it("calls Node's load with the module, gives its result, and forgets a load that threw", async () => {
    let { 'a.js': a } = await writeFiles({ 'a.js': 'a' })
    let prototype = {
      load(this: unknown, file: string): unknown {
        if (file === a) {
          throw new Error('broken')
        }
        return this
      },
    }
    patchModuleRead(prototype, createSwitcher([a!]))
    let module = Object.create(prototype) as typeof prototype

    expect(module.load('/b.js')).toBe(module)
    expect(() => module.load(a!)).toThrow('broken')
    expect(fs.readFileSync(a!, 'utf8')).toBe('a')
  })

  it('starts a served TypeScript text with a // @ts-nocheck line, after its byte order mark and its shebang line', async () => {
    let files = await writeFiles({
      'f.ts': `${mark}#!/usr/bin/env node\r\nlet f = 1\n`,
      'd.ts': '#!/usr/bin/env node\nlet d = 1\n',
      'e.ts': `${mark}let e = 1\n`,
      'a.ts': 'let a = 1\n',
      'g.js': 'let g = 1\n',
      'b.mts': 'let b\n',
      'c.cts': 'let c\n',
      'h.tsx': 'let h\n',
    })
    let prototype = { load: (file: string) => fs.readFileSync(file, 'utf8') }
    patchModuleRead(prototype, createSwitcher(Object.values(files)))

    expect(
      Object.fromEntries(
        Object.entries(files).map(([name, file]) => [
          name,
          prototype.load(file),
        ]),
      ),
    ).toStrictEqual({
      'f.ts': `${mark}#!/usr/bin/env node\r\n// @ts-nocheck\nlet f = 1\n!`,
      'd.ts': '#!/usr/bin/env node\n// @ts-nocheck\nlet d = 1\n!',
      'e.ts': `${mark}// @ts-nocheck\nlet e = 1\n!`,
      'a.ts': '// @ts-nocheck\nlet a = 1\n!',
      'b.mts': '// @ts-nocheck\nlet b\n!',
      'c.cts': '// @ts-nocheck\nlet c\n!',
      'h.tsx': '// @ts-nocheck\nlet h\n!',
      'g.js': 'let g = 1\n!',
    })
  })

  it("switches what Node's own CommonJS loader reads, and what ES modules read with readFileSync by name", async () => {
    let { 'a.js': a } = await writeFiles({
      'a.js': "module.exports = 'disk'\n",
    })
    patchModuleRead(Module.prototype, {
      switch: (_, code) => code.replace('disk', 'switched'),
      planned: file => file === a,
      has: file => file === a,
    })
    let require = createRequire(import.meta.url)
    let { readFileSync } = await import('node:fs')

    expect(require(a!)).toBe('switched')
    expect(readFileSync).toBe(fs.readFileSync)
  })
})
