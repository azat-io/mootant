import type { TestProject } from 'vitest/node'

import { getProjectLabel } from './get-project-label'

/**
 * Finds a Vitest project that Vitest did not hand to mootant's plugin to set
 * up, as happens to a project that a plugin adds with `injectTestProjects` as
 * Vitest starts. Its tests would run without mootant's runner, and the dry run
 * would report their files as failing to load. Typecheck-only projects are left
 * out, as mootant leaves them alone (`configureProject`).
 *
 * @param projects - Projects of the Vitest instance.
 * @param reached - Projects Vitest handed to the plugin.
 * @returns Sentence naming the first such project, or null when there is none.
 */
export function checkProjectsReached(
  projects: TestProject[],
  reached: Set<TestProject>,
): string | null {
  let project = projects.find(
    candidate =>
      !reached.has(candidate) &&
      (!candidate.config.typecheck.enabled || !candidate.config.typecheck.only),
  )
  if (project === undefined) {
    return null
  }
  return `Vitest did not hand ${getProjectLabel(project)} to mootant, as happens to projects that plugins add with injectTestProjects; set vitestAdapter({ config }) to a configuration without them.`
}
