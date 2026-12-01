export default {
  plugins: [
    {
      configureVitest({ injectTestProjects }) {
        return injectTestProjects({
          test: { include: ['shared/test/**/*.test.ts'], name: 'injected' },
        })
      },
      name: 'inject',
    },
  ],
  test: { include: ['shared/test/**/*.test.ts'], name: 'shared' },
}
