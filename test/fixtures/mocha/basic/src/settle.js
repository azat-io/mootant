'use strict'

module.exports.settle = async function settle(pending) {
  while (pending.done === false) {
    await pending.promise
  }
}
