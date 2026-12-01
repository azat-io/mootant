export default {
  test: {
    projects: [
      'packages/*',
      { test: { name: 'rooted', root: './rooted' } },
      {
        test: { include: ['plugged/test/**/*.test.ts'], name: 'plugged' },
        plugins: [{ name: 'noop' }],
      },
      { test: { include: ['shared/test/**/*.test.ts'], name: 'shared' } },
    ],
  },
}
