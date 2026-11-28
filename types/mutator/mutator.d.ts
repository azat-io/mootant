import type { MutatorVisitors } from './mutator-visitors'
import type { MutatorContext } from './mutator-context'
import type { MutatorMeta } from './mutator-meta'

/**
 * Module that turns nodes of a file into replacements, shaped like an ESLint
 * rule.
 */
export interface Mutator<Options extends object = object> {
  /**
   * Creates the visitors for one program: a file, or a script block or the
   * template of a Vue or Svelte file. Mootant calls it once per program, so the
   * visitors may keep state for that program in the closure.
   */
  create(context: MutatorContext<Options>): MutatorVisitors

  /**
   * Description, default options and solitary rule participation.
   */
  meta: MutatorMeta<Options>
}
