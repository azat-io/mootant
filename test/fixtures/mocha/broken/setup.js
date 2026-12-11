'use strict'

// Throws before Mocha loads the test file, so the test process ends before it
// loads a source, and a dry run must still report the file.
throw new Error('Missing setup data')
