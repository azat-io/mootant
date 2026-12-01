import { INSTALL_COMMAND, SKILL_COMMAND } from '../data/commands'

/**
 * Names the event that a copy of a text sends. The install commands send their
 * own events wherever they are copied, on the home page or in a code block of
 * the docs.
 *
 * @param text - Copied text.
 * @returns Event name.
 */
export function getCopyEvent(text: string): string {
  if (text === INSTALL_COMMAND) {
    return 'install command: copied'
  }
  if (text === SKILL_COMMAND) {
    return 'skill command: copied'
  }
  return 'code block: copied'
}
