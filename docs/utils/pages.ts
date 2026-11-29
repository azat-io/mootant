import { getCollection } from 'astro:content'

import { communityPages } from './community-pages'

interface Section {
  links: Page[]
  title: string
  url?: string
}

interface Page {
  title: string
  url: string
}

let mutators = await getCollection('mutators')

/**
 * Sections of the docs sidebar in reading order. A section with a URL has a
 * page of its own, which comes before its links, or opens its first link when
 * the URL is that link's. Previous and next page links follow the same order.
 */
export let pages: Section[] = [
  {
    links: [
      {
        url: '/guide/introduction',
        title: 'Introduction',
      },
      {
        url: '/guide/getting-started',
        title: 'Getting started',
      },
      {
        title: 'CLI reference',
        url: '/guide/cli',
      },
      {
        url: '/guide/configuration',
        title: 'Configuration',
      },
      {
        url: '/guide/compatibility',
        title: 'Compatibility',
      },
    ],
    url: '/guide/introduction',
    title: 'Guide',
  },
  {
    links: mutators
      .map(({ data: { title }, id }) => ({ url: `/mutators/${id}`, title }))
      .toSorted(({ title: a }, { title: b }) => a.localeCompare(b)),
    title: 'Mutators',
    url: '/mutators',
  },
  {
    links: [
      {
        title: 'HTML report',
        url: '/reports/html',
      },
      {
        title: 'JSON report',
        url: '/reports/json',
      },
      {
        url: '/reports/diagnostics',
        title: 'Diagnostics',
      },
    ],
    title: 'Reports',
    url: '/reports',
  },
  {
    title: 'Agent skill',
    url: '/agent-skill',
    links: [],
  },
  {
    links: [
      {
        url: '/advanced/plugins',
        title: 'Plugins',
      },
      {
        url: '/advanced/custom-mutators',
        title: 'Custom mutators',
      },
    ],
    title: 'Advanced',
    url: '/advanced',
  },
  {
    links: [
      communityPages.branding,
      communityPages.contributing,
      communityPages.changelog,
    ].map(({ title, url }) => ({
      title,
      url,
    })),
    title: 'Community',
    url: '/community',
  },
]

/**
 * Returns the URL of a page as the sidebar lists it, without the `.html`
 * extension that pages get in the build.
 *
 * @param pathname - Path of the current page, such as
 *   `/guide/getting-started.html` in the build.
 * @returns URL as the sidebar lists it.
 */
export function getPageUrl(pathname: string): string {
  return pathname.replace(/\.html$/u, '')
}
