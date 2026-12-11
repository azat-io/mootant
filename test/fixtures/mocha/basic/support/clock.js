'use strict'

// Counts the timers of the process and keeps the lines it logs, as a test helper
// of a project might, by replacing setTimeout and console.log for the whole
// process. A module that Node requires runs before Mocha loads and keeps its own
// copies of both, and one that Mocha requires runs after.
let schedule = globalThis.setTimeout
let log = console.log

globalThis.clock = { lines: [], timers: 0 }

globalThis.setTimeout = function setTimeout(...args) {
  globalThis.clock.timers += 1
  return schedule(...args)
}

console.log = function (...args) {
  globalThis.clock.lines.push(args.join(' '))
  log(...args)
}
