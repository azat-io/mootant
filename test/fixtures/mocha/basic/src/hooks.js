'use strict'

module.exports.openLedger = function openLedger() {
  return { entries: [], open: true }
}

module.exports.checkLedger = function checkLedger(ledger) {
  if (!ledger.open || ledger.entries.length > 0) {
    throw new Error('The ledger is closed or holds entries')
  }
}
