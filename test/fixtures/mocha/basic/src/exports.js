'use strict'

module.exports.sum = function sum(values) {
  let total = 0
  for (let value of values) {
    total += value
  }
  return total
}
