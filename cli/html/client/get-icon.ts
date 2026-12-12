import externalLink from '../icons/external-link.svg?raw'
import chevronRight from '../icons/chevron-right.svg?raw'
import arrowRight from '../icons/arrow-right.svg?raw'
import volumeOff from '../icons/volume-off.svg?raw'
import arrowLeft from '../icons/arrow-left.svg?raw'
import copyCheck from '../icons/copy-check.svg?raw'
import hourglass from '../icons/hourglass.svg?raw'
import download from '../icons/download.svg?raw'
import stack from '../icons/stack-2.svg?raw'
import filter from '../icons/filter.svg?raw'
import search from '../icons/search.svg?raw'
import crown from '../icons/crown.svg?raw'
import equal from '../icons/equal.svg?raw'
import cross from '../icons/cross.svg?raw'
import copy from '../icons/copy.svg?raw'
import moon from '../icons/moon.svg?raw'
import ban from '../icons/ban.svg?raw'
import sun from '../icons/sun.svg?raw'

/**
 * Icons of the docs the report uses, by name.
 */
const ICONS = {
  'external-link': externalLink,
  'chevron-right': chevronRight,
  'arrow-right': arrowRight,
  'volume-off': volumeOff,
  'copy-check': copyCheck,
  'arrow-left': arrowLeft,
  'stack-2': stack,
  hourglass,
  download,
  search,
  filter,
  crown,
  equal,
  cross,
  copy,
  moon,
  ban,
  sun,
}

/**
 * Name of an icon of the report.
 */
type IconName = keyof typeof ICONS

/**
 * Returns the markup of an icon of the docs, hidden from assistive technology
 * and with a class to size it.
 *
 * @param name - Name of the icon file in `cli/html/icons`.
 * @returns SVG markup with the classes `icon` and `icon-<name>`.
 */
export function getIcon(name: IconName): string {
  return ICONS[name]
    .trim()
    .replaceAll(/\s+(?:height|width)="\d+"/gu, '')
    .replace('<svg', `<svg class="icon icon-${name}" aria-hidden="true"`)
}
