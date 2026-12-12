import { describe, expect, it } from 'vitest'

import { getProcessCacheInputs } from '../../../adapters/shared/get-process-cache-inputs'
import { hashEnvironment } from '../../../adapters/shared/hash-environment'

describe('getProcessCacheInputs', () => {
  it('lists the variables that change verdicts, NODE_OPTIONS, the version and the hashes', () => {
    let environment = {
      NODE_OPTIONS: '--conditions=dev',
      NODE_PRESERVE_SYMLINKS: '1',
      NODE_ICU_DATA: '/p/icu',
      NODE_PATH: '/p/lib',
      LC_ALL: 'C',
      TZ: 'UTC',
      A: '1',
    }
    let hashes = hashEnvironment(environment)

    expect(getProcessCacheInputs(environment, 'v26.0.0')).toStrictEqual({
      settings: {
        variables: [
          ['LC_ALL', hashes['LC_ALL']],
          ['NODE_ICU_DATA', hashes['NODE_ICU_DATA']],
          ['NODE_PATH', hashes['NODE_PATH']],
          ['NODE_PRESERVE_SYMLINKS', hashes['NODE_PRESERVE_SYMLINKS']],
          ['TZ', hashes['TZ']],
        ],
        nodeOptions: '--conditions=dev',
        version: 'v26.0.0',
      },
      environment: { '': hashes },
    })
    expect(getProcessCacheInputs({}, 'v22.12.0')).toStrictEqual({
      settings: { version: 'v22.12.0', nodeOptions: null, variables: [] },
      environment: { '': hashEnvironment({}) },
    })
  })
})
