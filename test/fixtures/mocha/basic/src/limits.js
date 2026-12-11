'use strict'

// Settings the module checks once, as it loads, so its mutants are static.
let limits = { attempts: 3, delay: 2 * 50 }

if (limits.attempts < 1) {
  throw new RangeError('A task needs at least one attempt')
}

module.exports = limits
