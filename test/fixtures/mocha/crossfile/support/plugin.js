'use strict'

// A root hook plugin, which the rc file requires: its hooks run around the tests
// of every file in the process.
module.exports.mochaHooks = {
  beforeEach() {
    globalThis.pluginRan = true
  },
}
