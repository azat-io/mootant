'use strict'

module.exports.listCases = function listCases(names) {
  return names.filter(name => !name.startsWith('#'))
}

module.exports.checkClean = function checkClean(open) {
  if (open > 0) {
    throw new Error('A case left something open')
  }
}
