import { describe, expect, it } from 'vitest'

import type { UnitEndRecord } from '../../../adapters/shared/types/unit-end-record'
import type { LateRecord } from '../../../adapters/shared/types/late-record'

import { foldLateRecords } from '../../../adapters/shared/fold-late-records'

/**
 * End record of a unit with the fields the fold changes.
 */
interface End extends UnitEndRecord {
  /**
   * Ids of the sites evaluated outside tries, or null in an isolated unit.
   */
  covers: string[] | null

  /**
   * Site evaluations of the whole process.
   */
  total: number

  /**
   * Site evaluations outside tries.
   */
  hits: number
}

/**
 * Creates the end record of a unit that read nothing and evaluated no site.
 *
 * @param fields - Fields that differ.
 * @returns The record.
 */
function createEnd(fields: Partial<End> = {}): End {
  return {
    environment: [],
    modified: [],
    required: [],
    kind: 'end',
    covers: [],
    files: [],
    total: 0,
    hits: 0,
    ...fields,
  }
}

/**
 * Creates a record that a process wrote after the end record.
 *
 * @param fields - Fields that differ from those of a record of nothing new.
 * @returns The record.
 */
function createLate(fields: Partial<LateRecord>): LateRecord {
  return {
    environment: [],
    kind: 'late',
    covers: [],
    files: [],
    hits: 0,
    ...fields,
  }
}

/**
 * Creates the record of a try that evaluated sites.
 *
 * @param covers - Ids of the sites, or null in an isolated unit.
 * @returns The record.
 */
function createTry(covers: string[] | null): {
  covers: string[] | null
  kind: 'try'
} {
  return { kind: 'try', covers }
}

describe('foldLateRecords', () => {
  it('folds late variables, files and the largest count into the end record, and late sites that no try covers into its covers, and drops the late records', () => {
    let tried = createTry(['t'])
    let load = { file: '/p/src/late.js', kind: 'load' }
    let end = createEnd({
      environment: ['B', 'HOME'],
      modified: ['/p/b.json'],
      files: ['/p/b.json'],
      covers: ['m'],
      total: 10,
      hits: 4,
    })

    let records = foldLateRecords([
      tried,
      end,
      createLate({ environment: ['A'], hits: 2 }),
      createLate({ covers: ['t'], hits: 4 }),
      load,
      createLate({ files: ['/p/a.json'], hits: 4 }),
      createLate({ covers: ['n'], hits: 5 }),
      createLate({ hits: 8 }),
    ])

    expect(records).toStrictEqual([
      tried,
      {
        ...end,
        files: ['/p/a.json', '/p/b.json'],
        environment: ['A', 'B', 'HOME'],
        modified: ['/p/b.json'],
        covers: ['m', 'n'],
        total: 18,
        hits: 12,
      },
      load,
    ])
  })

  it('keeps the covers of an isolated unit null', () => {
    let end = createEnd({ covers: null, total: 3, hits: 3 })

    let records = foldLateRecords([
      createTry(null),
      end,
      createLate({ environment: ['LATE'] }),
    ])

    expect(records).toStrictEqual([
      createTry(null),
      { ...end, environment: ['LATE'] },
    ])
  })

  it('leaves records without an end record as they are', () => {
    let records = [createTry(['t'])]

    expect(foldLateRecords(records)).toBe(records)
  })
})
