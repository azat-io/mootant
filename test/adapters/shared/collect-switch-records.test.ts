import { describe, expect, it } from 'vitest'

import type { UnitEndRecord } from '../../../adapters/shared/types/unit-end-record'
import type { UnitRecord } from '../../../adapters/shared/types/unit-record'

import { collectSwitchRecords } from '../../../adapters/shared/collect-switch-records'

/**
 * Switched files of the fake project.
 */
const SWITCHED = new Set(['/p/src/b.mjs', '/p/src/a.js', '/p/src/c.js'])

/**
 * Collects the switched files that the records of test processes name, one
 * process after another, into one set of each kind.
 *
 * @param processes - Records of each process.
 * @returns The sets.
 */
function collect(
  ...processes: ({ kind: string } | UnitEndRecord | UnitRecord)[][]
): { mismatched: Set<string>; required: Set<string>; served: Set<string> } {
  let found = {
    mismatched: new Set<string>(),
    required: new Set<string>(),
    served: new Set<string>(),
  }
  for (let records of processes) {
    collectSwitchRecords(records, SWITCHED, found)
  }
  return found
}

/**
 * Builds the end record of a test process that read nothing.
 *
 * @param required - Absolute paths in Node's `require` cache at the exit.
 * @returns The record.
 */
function createEnd(required: string[]): UnitEndRecord {
  return { environment: [], modified: [], kind: 'end', files: [], required }
}

/**
 * Builds the start record of a test process.
 *
 * @param hooks - Which module hooks switch modules.
 * @returns The record.
 */
function createStart(hooks: 'async' | 'sync'): UnitRecord {
  return { node: 'v20.19.0', kind: 'start', time: 0, pid: 1, hooks }
}

describe('collectSwitchRecords', () => {
  it('adds the files that test processes served and found changed to those of the processes before, and passes over their other records', () => {
    expect(
      collect(
        [
          createStart('sync'),
          { file: '/p/src/a.js', kind: 'load' },
          { file: '/p/src/a.js', kind: 'served' },
          { kind: 'try' },
          createEnd(['/p/src/a.js', '/p/src/b.mjs']),
        ],
        [createStart('sync'), { file: '/p/src/c.js', kind: 'mismatched' }],
      ),
    ).toStrictEqual({
      mismatched: new Set(['/p/src/c.js']),
      served: new Set(['/p/src/a.js']),
      required: new Set(),
    })
  })

  it("adds the switched files of a process's require cache only when its module hooks run in a thread of their own", () => {
    let end = createEnd(['/p/src/a.js', '/p/src/b.mjs', '/p/x.js'])

    expect(collect([createStart('async'), end]).required).toStrictEqual(
      new Set(['/p/src/b.mjs', '/p/src/a.js']),
    )
    expect(collect([createStart('sync'), end]).required).toStrictEqual(
      new Set(),
    )
  })
})
