'use strict'

module.exports.add = function add(left, right) {
  return left + right
}

module.exports.isPositive = function isPositive(value) {
  return value > 0
}

// No test calls it.
module.exports.double = function double(value) {
  return value * 2
}
