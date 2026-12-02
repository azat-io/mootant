// Required by the test command before the tests, as setup files are; it loads
// a module the tests use.
require('./src/label.cjs')
globalThis.setUp = true
