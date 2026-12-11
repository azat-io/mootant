'use strict'

module.exports.first = function first(items) {
  return items[0]
}

module.exports.last = function last(items) {
  return items[items.length - 1]
}

module.exports.isEmpty = function isEmpty(items) {
  return items.length === 0
}
