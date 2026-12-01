import type { Vite } from 'vitest/node'

/**
 * Adds a plugin to the Vite configuration of every Vitest project with a Vite
 * server of its own, such as a project of `projects: ['packages/*']` or one
 * with its own `root` or plugins: Vitest creates such a server from this
 * configuration after the root server, without the plugins passed to
 * `createVitest`. The plugin goes right after the last `enforce: 'pre'` plugin,
 * where the root server has it, both in the configuration and in the plugin
 * list of each of its environments. Vite 7 and later make these lists as they
 * resolve a configuration; Vite 6 makes them from the configuration's own list
 * as a server starts.
 *
 * @param root - Resolved Vite configuration of Vitest's root server.
 * @param plugin - Mootant's plugin, without its server hook.
 */
export function addPluginToProjects(
  root: Vite.ResolvedConfig,
  plugin: Vite.Plugin,
): void {
  let { resolvedProjects } = root.test
  let configs = new Set(resolvedProjects.map(({ viteConfig }) => viteConfig))
  configs.delete(root)
  for (let config of configs) {
    insertPlugin(config.plugins, plugin)
    for (let environment of Object.values(config.environments)) {
      let plugins = environment.plugins as readonly Vite.Plugin[] | undefined
      if (plugins !== undefined) {
        insertPlugin(plugins, plugin)
      }
    }
  }
}

/**
 * Puts a plugin right after the last plugin with `enforce: 'pre'` of a list.
 *
 * @param plugins - Resolved plugins, changed in place.
 * @param plugin - Plugin to add.
 */
function insertPlugin(
  plugins: readonly Vite.Plugin[],
  plugin: Vite.Plugin,
): void {
  let index = plugins.findLastIndex(({ enforce }) => enforce === 'pre') + 1
  ;(plugins as Vite.Plugin[]).splice(index, 0, plugin)
}
