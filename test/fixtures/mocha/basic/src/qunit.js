'use strict'

module.exports.countWords = function countWords(text) {
  return text.split(' ').filter(Boolean).length
}
