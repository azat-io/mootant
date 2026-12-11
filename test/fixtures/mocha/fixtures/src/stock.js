'use strict'

// The stock that global setup fills before the tests run and global teardown
// empties after them.
module.exports.stock = { items: [] }

module.exports.fill = function fill(stock, items) {
  if (stock.items.length > 0) {
    throw new Error('The stock is filled already.')
  }
  stock.items.push(...items)
}

module.exports.empty = function empty(stock) {
  if (stock.items.length < 1) {
    throw new Error('The stock is empty already.')
  }
  stock.items.length = 0
}

module.exports.count = function count(stock, name) {
  return stock.items.filter(item => item === name).length
}
