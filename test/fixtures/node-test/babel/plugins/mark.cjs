'use strict'

// Marks every module that Babel compiles, so a test tells that the text it
// loaded went through Babel.
module.exports = function mark({ template }) {
  return {
    visitor: {
      Program: {
        exit(path) {
          path.pushContainer(
            'body',
            template.statement.ast('module.exports.compiled = true'),
          )
        },
      },
    },
  }
}
