module.exports = {
  grep: typeof globalThis.gc === 'function' ? 'gc' : 'base',
}
