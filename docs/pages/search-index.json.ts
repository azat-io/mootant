import type { CollectionEntry } from 'astro:content'
import type { APIRoute } from 'astro'

import { getCollection, render } from 'astro:content'

import type { SearchSection } from '../plugins/rehype-search-sections'
import type { SearchDocument } from '../utils/search-document'

import { frontmatter as brandingPage } from '../content/community/branding.mdx'
import { frontmatter as agentSkillPage } from '../content/agent-skill.mdx'
import { frontmatter as contributingPage } from '../../contributing.md'
import { frontmatter as mutatorsPage } from '../content/mutators.mdx'
import { frontmatter as changelogPage } from '../../changelog.md'
import { communityPages } from '../utils/community-pages'
import { pages } from '../utils/pages'

/**
 * Builds the index that the docs search loads: every section of every guide,
 * report, mutator and Advanced page, of the page that lists the mutators and of
 * the agent skill page and Community, as the `rehypeSearchSections` plugin
 * splits them.
 *
 * @returns JSON array of search documents.
 */
export const GET: APIRoute = async () => {
  let guides = await getCollection('guide')
  let reports = await getCollection('reports')
  let mutators = await getCollection('mutators')
  let advanced = await getCollection('advanced')
  let documents = await Promise.all([
    ...guides.map(guide => getEntryDocuments(guide, `/guide/${guide.id}`)),
    ...reports.map(page => getEntryDocuments(page, `/reports/${page.id}`)),
    ...mutators.map(mutator =>
      getEntryDocuments(mutator, `/mutators/${mutator.id}`),
    ),
    ...advanced.map(page => getEntryDocuments(page, `/advanced/${page.id}`)),
  ])
  let listDocuments = getDocuments(
    mutatorsPage['searchSections'] as SearchSection[],
    '/mutators',
    [String(mutatorsPage['title'])],
  )
  let skillDocuments = getDocuments(
    agentSkillPage['searchSections'] as SearchSection[],
    '/agent-skill',
    [String(agentSkillPage['title'])],
  )
  return Response.json([
    ...documents.flat(),
    ...listDocuments,
    ...skillDocuments,
    ...getDocuments(
      brandingPage['searchSections'] as SearchSection[],
      communityPages.branding.url,
      ['Community', communityPages.branding.title],
    ),
    ...getDocuments(
      contributingPage['searchSections'] as SearchSection[],
      communityPages.contributing.url,
      ['Community', communityPages.contributing.title],
    ),
    ...getDocuments(
      changelogPage['searchSections'] as SearchSection[],
      communityPages.changelog.url,
      ['Community', communityPages.changelog.title],
    ),
  ])
}

/**
 * Turns the sections of a guide, report, mutator or Advanced page into search
 * documents.
 *
 * @param entry - Guide, report, mutator or Advanced page.
 * @param url - Address of the page.
 * @returns Search documents of the page, in its order.
 */
async function getEntryDocuments(
  entry:
    | CollectionEntry<'advanced'>
    | CollectionEntry<'mutators'>
    | CollectionEntry<'reports'>
    | CollectionEntry<'guide'>,
  url: string,
): Promise<SearchDocument[]> {
  let { remarkPluginFrontmatter } = await render(entry)
  let group = pages.find(({ links }) => links.some(link => link.url === url))
  return getDocuments(
    remarkPluginFrontmatter['searchSections'] as SearchSection[],
    url,
    group ? [group.title, entry.data.title] : [entry.data.title],
  )
}

/**
 * Turns the sections of one docs page into search documents.
 *
 * @param sections - Sections of the page.
 * @param url - Address of the page.
 * @param titles - Titles above the page's own headings, the page title last.
 * @returns Search documents of the page, in its order.
 */
function getDocuments(
  sections: SearchSection[],
  url: string,
  titles: string[],
): SearchDocument[] {
  return sections.map(({ headings, text, id }) => ({
    titles: [...titles, ...headings].slice(0, -1),
    title: headings.at(-1) ?? titles.at(-1)!,
    url: id ? `${url}#${id}` : url,
    text,
  }))
}
