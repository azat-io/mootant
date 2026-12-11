'use strict'

module.exports.total = function total(values) {
  let sum = 0
  for (let value of values) {
    sum += value
  }
  return sum
}
