import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

let root = path.join(import.meta.dirname, '..')
let project = path.join(root, 'docs', 'demo')

/**
 * Build the CLI from the current code, so the report shows its look and
 * version, and run it on the sample project.
 */
execFileSync(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'],
  { cwd: root },
)
execFileSync(
  process.execPath,
  [path.join(root, 'bin', 'mootant.js'), 'run', '--html'],
  { cwd: project },
)

let report = pathToFileURL(path.join(project, '.mootant', 'report.html'))
let browser = await chromium.launch({ channel: 'chrome' })

try {
  await Promise.all(
    (['dark', 'light'] as const).map(async colorScheme => {
      let page = await browser.newPage({
        viewport: { height: 760, width: 1200 },
        deviceScaleFactor: 2,
        colorScheme,
      })
      await page.goto(report.href)
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      await page.screenshot({
        path: path.join(
          root,
          'docs',
          'public',
          `report-overview-${colorScheme}.webp`,
        ),
        animations: 'disabled',
        type: 'webp',
        quality: 82,
      })
    }),
  )
} finally {
  await browser.close()
}
