import type { Vite } from 'vitest/node'

import { describe, expect, it } from 'vitest'

import { addPluginToProjects } from '../../../adapters/vitest/add-plugin-to-projects'

/**
 * Plugin the tests add.
 */
const PLUGIN: Vite.Plugin = { name: 'mootant', enforce: 'pre' }

/**
 * Lists the names of the plugins of a configuration and of its environments.
 *
 * @param config - Resolved Vite configuration.
 * @returns Names of the plugins, by the configuration and each environment.
 */
function listPlugins(config: Vite.ResolvedConfig): Record<string, string[]> {
  let lists: Record<string, string[]> = {
    config: config.plugins.map(plugin => plugin.name),
  }
  for (let [name, environment] of Object.entries(config.environments)) {
    lists[name] = environment.plugins.map(plugin => plugin.name)
  }
  return lists
}

/**
 * Creates a resolved Vite configuration with plugin lists of its environments,
 * as Vite 7 and later make them: `__vitest__` has every plugin of the
 * configuration, and `ssr` all but `vite:pre-alias`.
 *
 * @param plugins - Plugins in order.
 * @returns Fake configuration.
 */
function createConfig(plugins: Vite.Plugin[]): Vite.ResolvedConfig {
  return {
    environments: {
      ssr: {
        plugins: plugins.filter(plugin => plugin.name !== 'vite:pre-alias'),
      },
      __vitest__: { plugins: [...plugins] },
    },
    plugins,
  } as never
}

describe('addPluginToProjects', () => {
  it('adds the plugin once per configuration of a project with a server of its own, after the last pre plugin of each list', () => {
    let plugins: Vite.Plugin[] = [
      { name: 'vite:pre-alias' },
      { enforce: 'pre', name: 'user' },
      { name: 'vitest:project-root', enforce: 'pre' },
      { name: 'vite:css' },
      { name: 'vitest:project', enforce: 'post' },
    ]
    let root = createConfig([...plugins])
    let own = createConfig([...plugins])
    let siblings = createConfig([{ name: 'vite:css' }])
    Reflect.set(root, 'test', {
      resolvedProjects: [
        { viteConfig: root },
        { viteConfig: own },
        { viteConfig: siblings },
        { viteConfig: siblings },
      ],
    })
    addPluginToProjects(root, PLUGIN)

    expect(listPlugins(root)).toStrictEqual({
      __vitest__: [
        'vite:pre-alias',
        'user',
        'vitest:project-root',
        'vite:css',
        'vitest:project',
      ],
      config: [
        'vite:pre-alias',
        'user',
        'vitest:project-root',
        'vite:css',
        'vitest:project',
      ],
      ssr: ['user', 'vitest:project-root', 'vite:css', 'vitest:project'],
    })
    expect(listPlugins(own)).toStrictEqual({
      __vitest__: [
        'vite:pre-alias',
        'user',
        'vitest:project-root',
        'mootant',
        'vite:css',
        'vitest:project',
      ],
      config: [
        'vite:pre-alias',
        'user',
        'vitest:project-root',
        'mootant',
        'vite:css',
        'vitest:project',
      ],
      ssr: [
        'user',
        'vitest:project-root',
        'mootant',
        'vite:css',
        'vitest:project',
      ],
    })
    expect(listPlugins(siblings)).toStrictEqual({
      __vitest__: ['mootant', 'vite:css'],
      config: ['mootant', 'vite:css'],
      ssr: ['mootant', 'vite:css'],
    })
    expect(own.plugins[3]).toBe(PLUGIN)
  })

  it('leaves the plugin lists of environments to Vite 6, which makes them as a server starts', () => {
    let root = createConfig([])
    let own: Vite.ResolvedConfig = {
      plugins: [{ name: 'vite:css' }],
      environments: { ssr: {} },
    } as never
    Reflect.set(root, 'test', { resolvedProjects: [{ viteConfig: own }] })
    addPluginToProjects(root, PLUGIN)

    expect(own).toStrictEqual({
      plugins: [PLUGIN, { name: 'vite:css' }],
      environments: { ssr: {} },
    })
  })
})
