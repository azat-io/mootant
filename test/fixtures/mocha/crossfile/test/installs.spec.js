'use strict'

// Installs a global as the file loads, before any test of the process runs.
globalThis.installed = true

describe('I', function () {
  it('i1', function () {})
})
