import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { UnitRecord } from '../../../../adapters/shared/types/unit-record'

import { createSourceSwitcher } from '../../../../adapters/shared/preload/create-source-switcher'

let directory = ''

/**
 * Writes a switch plan with one switched file.
 *
 * @param original - Original text of the file.
 * @param switched - Its switched text.
 * @param file - Absolute path of the file.
 * @returns Path of the plan.
 */
async function writePlan(
  original: string,
  switched: string,
  file = '/src/a.js',
): Promise<string> {
  directory = await mkdtemp(path.join(tmpdir(), 'mootant-switcher-'))
  let entry = path.join(directory, '0.json')
  await writeFile(entry, JSON.stringify({ original, switched, file }))
  let plan = path.join(directory, 'plan.json')
  await writeFile(plan, JSON.stringify({ [file]: entry }))
  return plan
}

/**
 * Byte order mark as it appears at the start of a text read as UTF-8.
 */
let mark = String.fromCodePoint(0xfe_ff)

let served = '\n;globalThis[Symbol.for("mootant.served")]?.("/src/a.js")'
let loaded = '\n;globalThis[Symbol.for("mootant.loaded")]?.()'

describe('createSourceSwitcher', () => {
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('serves the switched text with a call that reports it', async () => {
    let records: UnitRecord[] = []
    let switcher = createSourceSwitcher({
      write: record => {
        records.push(record)
      },
      plan: await writePlan('a + b', 'a - b'),
      main: '/test/a.test.js',
    })

    expect(switcher.has('/src/a.js')).toBe(true)
    expect(switcher.has('/test/a.test.js')).toBe(true)
    expect(switcher.has('/src/b.js')).toBe(false)
    expect(switcher.planned('/src/a.js')).toBe(true)
    expect(switcher.planned('/test/a.test.js')).toBe(false)
    expect(switcher.planned('/src/b.js')).toBe(false)
    expect(switcher.switch('/src/a.js', 'a + b')).toBe(`a - b${served}`)
    expect(switcher.switch('/src/a.js', `a - b${served}`)).toBeNull()
    expect(switcher.switch('/src/b.js', 'x')).toBeNull()
    expect(records).toStrictEqual([])
  })

  it('serves the switched text without the byte order mark the loader dropped', async () => {
    let switcher = createSourceSwitcher({
      plan: await writePlan(`${mark}a + b`, `${mark}a - b`),
      main: '/test/a.test.js',
      write: () => {},
    })

    expect(switcher.switch('/src/a.js', 'a + b')).toBe(`a - b${served}`)
  })

  it('reports a changed text as mismatched once and keeps it', async () => {
    let records: UnitRecord[] = []
    let switcher = createSourceSwitcher({
      write: record => {
        records.push(record)
      },
      plan: await writePlan('a + b', 'a - b'),
      main: '/test/a.test.js',
    })

    expect(switcher.switch('/src/a.js', 'compiled')).toBeNull()
    expect(switcher.switch('/src/a.js', 'compiled')).toBeNull()
    expect(records).toStrictEqual([{ kind: 'mismatched', file: '/src/a.js' }])
  })

  it('runs a compile that holds a served call as it is, with no mismatched, whichever file the call names, but not one that holds no call', async () => {
    let plan = await writePlan('a + b', 'a - b')
    let compiled = `"use strict";\na - b;\n${served.slice(2)};\n//# sourceMappingURL=a.js.map`
    let found = [
      compiled,
      compiled.replace('/src/a.js', '/src/b.js'),
      compiled.replace('mootant.served', 'mootant.other'),
    ].map(code => {
      let records: UnitRecord[] = []
      let switcher = createSourceSwitcher({
        write: record => {
          records.push(record)
        },
        plan,
      })
      return [switcher.switch('/src/a.js', code), records]
    })
    let mismatched = { kind: 'mismatched', file: '/src/a.js' }

    expect(found).toStrictEqual([
      [null, []],
      [null, []],
      [null, [mismatched]],
    ])
  })

  it("runs a compile that prints the file's call its own way, in single quotes or with the path escaped, with no mismatched", async () => {
    let file = '/src/é.js'
    let plan = await writePlan('a + b', 'a - b', file)
    let found = [
      "'use strict';a - b;globalThis[Symbol.for('mootant.served')]?.('/src/é.js');",
      String.raw`"use strict";a - b;globalThis[Symbol.for("mootant.served")]?.("/src/\xE9.js");`,
    ].map(code => {
      let records: UnitRecord[] = []
      let switcher = createSourceSwitcher({
        write: record => {
          records.push(record)
        },
        plan,
      })
      return [switcher.switch(file, code), records]
    })

    expect(found).toStrictEqual([
      [null, []],
      [null, []],
    ])
  })

  it('appends nothing to any file without a test file', async () => {
    let switcher = createSourceSwitcher({
      plan: await writePlan('a + b', 'a - b'),
      write: () => {},
    })

    expect(switcher.switch('/src/a.js', 'a + b')).toBe(`a - b${served}`)
    expect(switcher.switch('/test/a.test.js', 'other')).toBeNull()
    expect(switcher.has('/test/a.test.js')).toBe(false)
  })

  it('appends the call of the end of evaluation to the test file once', async () => {
    let switcher = createSourceSwitcher({
      plan: await writePlan('a + b', 'a - b'),
      main: '/src/a.js',
      write: () => {},
    })

    expect(switcher.switch('/src/a.js', 'a + b')).toBe(
      `a - b${served}${loaded}`,
    )
    expect(switcher.switch('/src/a.js', 'other')).toBe(`other${loaded}`)
    expect(switcher.switch('/src/a.js', `other${loaded}`)).toBeNull()
  })
})
