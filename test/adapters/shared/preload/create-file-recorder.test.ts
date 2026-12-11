import { describe, expect, it } from 'vitest'

import type { UnitRecord } from '../../../../adapters/shared/types/unit-record'

import { createFileRecorder } from '../../../../adapters/shared/preload/create-file-recorder'

describe('createFileRecorder', () => {
  it('writes a record of the kind for each file once', () => {
    let records: UnitRecord[] = []
    let record = createFileRecorder(entry => {
      records.push(entry)
    }, 'served')
    record('/a.js')
    record('/b.js')
    record('/a.js')

    expect(records).toStrictEqual([
      { kind: 'served', file: '/a.js' },
      { kind: 'served', file: '/b.js' },
    ])
  })
})
