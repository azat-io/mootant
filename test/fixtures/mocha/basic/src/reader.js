'use strict'

module.exports.readLater = function readLater(text, callback) {
  setImmediate(() => {
    if (text.length === 0) {
      throw new Error('Nothing to read')
    }
    callback(text.toUpperCase())
  })
}
