'use strict'

module.exports.forEachLater = function forEachLater(items, visit, done) {
  let left = items.length
  for (let item of items) {
    setImmediate(() => {
      visit(item)
      left--
      if (left === 0) {
        done()
      }
    })
  }
}
