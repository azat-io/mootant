import {
  transformerNotationHighlight,
  transformerNotationDiff,
} from '@shikijs/transformers'
import { rehypeHeadingIds, unified } from '@astrojs/markdown-remark'
import { svgoOptimizer, defineConfig } from 'astro/config'
import rehypeExternalLinks from 'rehype-external-links'
import { browserslistToTargets } from 'lightningcss'
import remarkSectionize from 'remark-sectionize'
import browserslist from 'browserslist'
import sitemap from '@astrojs/sitemap'
import mdx from '@astrojs/mdx'

import { getInlineScriptHashes } from './docs/plugins/get-inline-script-hashes'
import { rehypeSearchSections } from './docs/plugins/rehype-search-sections'
import { rehypeHeadingAnchors } from './docs/plugins/rehype-heading-anchors'
import { rehypeMutantChanges } from './docs/plugins/rehype-mutant-changes'
import { rehypeCopyButtons } from './docs/plugins/rehype-copy-buttons'
import { remarkKillSection } from './docs/plugins/remark-kill-section'
import { rehypeChangelog } from './docs/plugins/rehype-changelog'
import { remarkChangelog } from './docs/plugins/remark-changelog'
import { remarkPageLead } from './docs/plugins/remark-page-lead'
import { watchMarkdown } from './docs/plugins/watch-markdown'
import { rehypeTables } from './docs/plugins/rehype-tables'
import { reportDemo } from './docs/plugins/report-demo'
import { shikiTheme } from './docs/utils/shiki-theme'

let site = 'https://mootant.org'

export default defineConfig({
  markdown: {
    processor: unified({
      rehypePlugins: [
        [
          rehypeExternalLinks,
          {
            rel: ['noopener', 'noreferrer'],
            target: '_blank',
          },
        ],
        rehypeChangelog,
        rehypeHeadingIds,
        rehypeSearchSections,
        rehypeHeadingAnchors,
        rehypeCopyButtons,
        rehypeMutantChanges,
        rehypeTables,
      ],
      remarkPlugins: [
        remarkChangelog,
        remarkPageLead,
        remarkKillSection,
        remarkSectionize,
      ],
    }),
    shikiConfig: {
      transformers: [
        transformerNotationDiff({
          matchAlgorithm: 'v3',
        }),
        transformerNotationHighlight({
          matchAlgorithm: 'v3',
        }),
      ],
      theme: shikiTheme,
    },
  },
  security: {
    csp: {
      scriptDirective: {
        hashes: getInlineScriptHashes(
          new URL('docs/inline-scripts/', import.meta.url),
        ),
        resources: ["'self'", 'cdn.usefathom.com'],
      },
      styleDirective: {
        resources: ["'self'", "'unsafe-inline'"],
      },
    },
  },
  vite: {
    css: {
      lightningcss: {
        targets: browserslistToTargets(
          browserslist(
            browserslist.loadConfig({ path: '.' }) ?? browserslist.defaults,
          ),
        ),
      },
      transformer: 'lightningcss',
    },
  },
  experimental: {
    svgOptimizer: svgoOptimizer(),
    clientPrerender: true,
  },
  prefetch: {
    defaultStrategy: 'hover',
    prefetchAll: true,
  },
  build: {
    inlineStylesheets: 'always',
    format: 'file',
  },
  integrations: [sitemap(), reportDemo(), watchMarkdown(), mdx()],
  server: {
    port: 3000,
    host: true,
  },
  publicDir: './docs/public',
  compressHTML: true,
  srcDir: './docs',
  root: './docs',
  site,
})
