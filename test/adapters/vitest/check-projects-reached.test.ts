import type { TestProject } from 'vitest/node'

import { describe, expect, it } from 'vitest'

import { checkProjectsReached } from '../../../adapters/vitest/check-projects-reached'

/**
 * Creates a project with the given name and type checking.
 *
 * @param name - Name in messages, empty for an unnamed project.
 * @param typecheck - Type checking of the project.
 * @param typecheck.enabled - Whether the project checks types.
 * @param typecheck.only - Whether it only checks types.
 * @returns Fake project.
 */
function createProject(
  name: string,
  typecheck = { enabled: false, only: false },
): TestProject {
  return { config: { typecheck }, name } as never
}

describe('checkProjectsReached', () => {
  it('accepts projects Vitest handed to the plugin and typecheck-only projects', () => {
    let unit = createProject('unit')
    let types = createProject('types', { enabled: true, only: true })

    expect(checkProjectsReached([unit, types], new Set([unit]))).toBeNull()
  })

  it('names the first project Vitest did not hand to the plugin', () => {
    let unit = createProject('unit')
    let types = createProject('types', { enabled: true, only: false })

    expect(
      checkProjectsReached([unit, types, createProject('')], new Set([unit])),
    ).toBe(
      'Vitest did not hand project "types" to mootant, as happens to projects that plugins add with injectTestProjects; set vitestAdapter({ config }) to a configuration without them.',
    )
    expect(checkProjectsReached([createProject('')], new Set())).toContain(
      'Vitest did not hand the Vitest project to mootant',
    )
    /**
     * Without `enabled`, `only` leaves the project's tests to run.
     */
    expect(
      checkProjectsReached(
        [createProject('runtime', { enabled: false, only: true })],
        new Set(),
      ),
    ).toContain('Vitest did not hand project "runtime" to mootant')
  })
})
