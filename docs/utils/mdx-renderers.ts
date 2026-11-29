import { stripVTControlCharacters } from 'node:util'
import { getCollection } from 'astro:content'

import type { MdxRenderer } from './mdx-to-markdown'

import {
  MUTATION_SELECTION,
  TEST_SELECTION,
  RESULT_CACHE,
} from '../data/introduction'
import { REPORT_PREVIEW, PRESET_STATS } from '../data/guide'
import { SKILL_REPORT, AGENTS } from '../data/agent-skill'
import { BRAND_TYPEFACES } from '../data/brand-typefaces'
import { getProbeResult } from './get-probe-result'
import { BRAND_COLORS } from '../data/brand-colors'
import { PLUGIN_IDS } from '../data/plugin-ids'
import { toInlineCode } from './to-inline-code'
import { getNodeTree } from './get-node-tree'
import { toCodeBlock } from './to-code-block'
import { toTable } from './to-table'

/**
 * Totals that the Markdown of the discount probe shows: the boundary of the
 * mutant and a total on each side of it.
 */
const PROBE_TOTALS = [99, 100, 101]

/**
 * Markdown of the components and HTML tags that the MDX pages of the docs use.
 * A decorative component, such as the intro of the branding page, gives no
 * Markdown.
 */
export let mdxRenderers: Record<string, MdxRenderer | undefined> = {
  TestSelection: () =>
    [
      TEST_SELECTION.caption,
      `Test files in the example: ${TEST_SELECTION.files.map(toInlineCode).join(', ')}.`,
      toTable(
        ['Mutated file', 'Original', 'Mutant', 'Files that reach the mutant'],
        TEST_SELECTION.mutants.map(({ before, after, tests, file }) => [
          toInlineCode(file),
          toInlineCode(before),
          toInlineCode(after),
          tests.map(toInlineCode).join(', '),
        ]),
      ),
    ].join('\n\n'),
  SkillReport: () =>
    [
      `${SKILL_REPORT.label} of ${toInlineCode(SKILL_REPORT.scope)}: ${SKILL_REPORT.score.after}%, from ${SKILL_REPORT.score.before}%. ${SKILL_REPORT.tests}.`,
      SKILL_REPORT.counts
        .map(({ label, value, note }) => `- ${label}: ${value}, ${note}`)
        .join('\n'),
      `${SKILL_REPORT.decisionsLabel}:`,
      SKILL_REPORT.decisions
        .map(({ title, kind, text }) => `- ${kind}: ${title}. ${text}`)
        .join('\n'),
    ].join('\n\n'),
  PluginIds: () =>
    toTable(
      [
        'Part',
        'Name in the plugin',
        `Id under ${toInlineCode(PLUGIN_IDS.namespace)}`,
        'Where you use the id',
      ],
      PLUGIN_IDS.parts.map(({ links, name, part }) => [
        part,
        toInlineCode(name),
        toInlineCode(`${PLUGIN_IDS.namespace}/${name}`),
        links
          .map(({ href, text }) => `[${toInlineCode(text)}](${href})`)
          .join(', '),
      ]),
    ),
  MutatorCards: async () => {
    let mutators = (await getCollection('mutators')).toSorted(
      ({ data: { title: a } }, { data: { title: b } }) => a.localeCompare(b),
    )
    return mutators
      .map(
        ({ data: { shortDescription, example, title }, id }) =>
          `- [${title}](/mutators/${id}): ${shortDescription} ${toInlineCode(example.before)} → ${toInlineCode(example.after)}`,
      )
      .join('\n')
  },
  DiscountProbe: () =>
    `Results of ${toInlineCode('getDiscount(total, false)')}:\n\n${toTable(
      [
        'Total',
        toInlineCode('total >= 100'),
        toInlineCode('total > 100'),
        'Mutant',
      ],
      PROBE_TOTALS.map(total => {
        let { original, mutant, killed } = getProbeResult(total)
        return [String(total), original, mutant, killed ? 'killed' : 'survived']
      }),
    )}`,
  ResultCache: () =>
    [
      RESULT_CACHE.caption,
      toTable(
        ['Run', 'Dry run', ...RESULT_CACHE.files.map(toInlineCode)],
        RESULT_CACHE.states.map(({ statuses, baseline, label }) => [
          label,
          baseline,
          ...statuses,
        ]),
      ),
      ...RESULT_CACHE.states.map(
        ({ summary, label }) => `- ${label}: ${summary}`,
      ),
    ].join('\n\n'),
  MutationSelection: () =>
    [
      MUTATION_SELECTION.caption,
      toTable(
        ['Original', 'Candidate', 'Decision', 'Reason'],
        MUTATION_SELECTION.candidates.map(
          ({ before, reason, after, label }) => [
            toInlineCode(before),
            toInlineCode(after),
            label,
            reason,
          ],
        ),
      ),
    ].join('\n\n'),
  NodeExplorer: ({ props }) =>
    `Nodes of ${toInlineCode(props['code'] ?? '')}:\n\n${toTable(
      ['Node', 'Condition'],
      getNodeTree(props['code'] ?? '').nodes.map(
        ({ condition, depth, type }) => [
          `${'→ '.repeat(depth)}${type}`,
          toInlineCode(condition),
        ],
      ),
    )}`,
  PresetStats: () =>
    toTable(
      [
        'Preset',
        'Mutants of the [sample shop](/reports/html/demo#/)',
        'Command',
      ],
      PRESET_STATS.map(({ command, mutants, name }) => [
        toInlineCode(name),
        String(mutants),
        toInlineCode(command),
      ]),
    ),
  BrandPalette: () =>
    toTable(
      ['Color', 'Role', 'HEX', 'OKLCH'],
      BRAND_COLORS.map(({ description, oklch, name, hex }) => [
        name,
        description,
        toInlineCode(hex),
        toInlineCode(oklch),
      ]),
    ),
  BrandLogos: ({ props: { kind } }) =>
    ['light', 'dark']
      .map(
        theme =>
          `- [Mootant ${kind} for ${theme} backgrounds](/branding/${kind}-${theme}.svg)`,
      )
      .join('\n'),
  Card: ({ children, props }) =>
    `- ${props['href'] ? `[${props['title']}](${props['href']})` : `**${props['title']}**`}: ${children.join(' ').replaceAll(/\s+/gu, ' ')}`,
  BrandTypography: () =>
    BRAND_TYPEFACES.map(
      ({ weights, role, name, url }) =>
        `- ${role}: [${name}](${url}), ${weights}`,
    ).join('\n'),
  AgentBadges: () =>
    `${AGENTS.label}: ${AGENTS.list.map(({ title }) => title).join(', ')} [${AGENTS.more.text}](${AGENTS.more.url}).`,
  div: ({ children }) =>
    children.join(
      children.every(child => child.startsWith('- ')) ? '\n' : '\n\n',
    ),
  Step: ({ children, props }) =>
    `**${props['title']}**: ${children.join(' ').replaceAll(/\s+/gu, ' ')}`,
  ReportPreview: () =>
    `[${REPORT_PREVIEW.action}](/reports/html/demo): ${REPORT_PREVIEW.description}`,
  DemoLink: ({ children, props }) =>
    `[${children.join('')}](/reports/html/demo${props['route']})`,
  Terminal: ({ props }) =>
    toCodeBlock(stripVTControlCharacters(props['output'] ?? ''), 'text'),
  Steps: ({ children }) =>
    children.map((child, index) => `${index + 1}. ${child}`).join('\n'),
  MutantDiff: ({ props }) =>
    toCodeBlock(`- ${props['before']}\n+ ${props['after']}`, 'diff'),
  Badge: ({ props }) => `- **${props['title']}**: ${props['text']}`,
  kbd: ({ children }) => toInlineCode(children.join('')),
  summary: ({ children }) => `**${children.join('')}**`,
  details: ({ children }) => children.join('\n\n'),
  Cards: ({ children }) => children.join('\n'),
  BrandIntro: () => '',
}
