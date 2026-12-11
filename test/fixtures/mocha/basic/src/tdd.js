'use strict'

module.exports.clamp = function clamp(value, low, high) {
  return Math.min(Math.max(value, low), high)
}
