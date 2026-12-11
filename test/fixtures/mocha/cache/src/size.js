'use strict'

module.exports.double = function double(value) {
  return value * 2
}

module.exports.label = function label(value) {
  return value > 10 ? 'big' : 'small'
}
