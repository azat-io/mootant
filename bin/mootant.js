#!/usr/bin/env node

import { ensureExit, run } from '../dist/cli/index.js'

await run()
ensureExit()
