import { peerDependencies, engines } from '../../package.json'
import IconHexagon from '../icons/hexagon.svg'
import IconNodejs from '../icons/nodejs.svg'
import IconVitest from '../icons/vitest.svg'
import IconMocha from '../icons/mocha.svg'
import IconJest from '../icons/jest.svg'

/**
 * Node.js, which Mootant runs on. It takes its versions from `engines` in
 * `package.json`.
 */
export const NODE_JS = {
  href: 'https://nodejs.org',
  text: engines.node,
  icon: IconHexagon,
  title: 'Node.js',
}

/**
 * Test runners that Mootant works with. Each takes its versions from
 * `package.json`: the peer range of its package, and for Node Test the versions
 * of Node.js.
 */
export const RUNNERS = [
  {
    text: peerDependencies.vitest,
    href: 'https://vitest.dev',
    icon: IconVitest,
    title: 'Vitest',
  },
  {
    text: peerDependencies.jest,
    href: 'https://jestjs.io',
    icon: IconJest,
    title: 'Jest',
  },
  {
    text: peerDependencies.mocha,
    href: 'https://mochajs.org',
    icon: IconMocha,
    title: 'Mocha',
  },
  {
    href: 'https://nodejs.org/api/test.html',
    text: engines.node,
    title: 'Node Test',
    icon: IconNodejs,
  },
]
