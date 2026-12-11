'use strict'

module.exports.release = function release(locks) {
  if (locks.size > 0) {
    throw new Error('A test kept a lock')
  }
}
