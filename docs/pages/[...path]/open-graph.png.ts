import { getCollection } from 'astro:content'

import type { OpenGraphCard } from '../../utils/render-open-graph'

import { frontmatter as agentSkillPage } from '../../content/agent-skill.mdx'
import { frontmatter as communityPage } from '../../content/community.mdx'
import { frontmatter as advancedPage } from '../../content/advanced.mdx'
import { frontmatter as mutatorsPage } from '../../content/mutators.mdx'
import { frontmatter as reportsPage } from '../../content/reports.mdx'
import { renderOpenGraph } from '../../utils/render-open-graph'
import { communityPages } from '../../utils/community-pages'

interface Path {
  params: {
    path: undefined | string
  }
  props: OpenGraphCard
}

/**
 * Lists the Open Graph images of the docs, one next to each page: the home page
 * with the title and the slogan of its hero, then the guide, Reports, the agent
 * skill page, Mutators, Advanced and Community, each section page before its
 * pages.
 *
 * @returns Path and text of each image.
 */
export async function getStaticPaths(): Promise<Path[]> {
  let guides = await getCollection('guide')
  let reports = await getCollection('reports')
  let mutators = await getCollection('mutators')
  let advanced = await getCollection('advanced')
  return [
    {
      props: {
        description: 'Mutation testing for JavaScript and TypeScript',
        title: 'Your tests pass.\nBut do they work?',
        home: true,
      },
      params: {
        path: undefined,
      },
    },
    ...guides.map(({ data, id }) => ({
      props: {
        description: data.description,
        title: data.title,
        label: 'Guide',
      },
      params: {
        path: `guide/${id}`,
      },
    })),
    getPageImage('reports', reportsPage),
    ...reports.map(({ data, id }) => ({
      props: {
        description: data.description,
        title: data.title,
        label: 'Reports',
      },
      params: {
        path: `reports/${id}`,
      },
    })),
    getPageImage('agent-skill', agentSkillPage),
    getPageImage('mutators', mutatorsPage),
    ...mutators.map(({ data, id }) => ({
      props: {
        description: data.shortDescription,
        title: data.title,
        label: 'Mutators',
      },
      params: {
        path: `mutators/${id}`,
      },
    })),
    getPageImage('advanced', advancedPage),
    ...advanced.map(({ data, id }) => ({
      props: {
        description: data.description,
        label: 'Advanced',
        title: data.title,
      },
      params: {
        path: `advanced/${id}`,
      },
    })),
    getPageImage('community', communityPage),
    ...Object.values(communityPages).map(({ description, title, url }) => ({
      props: { label: 'Community', description, title },
      params: { path: url.slice(1) },
    })),
  ]
}

/**
 * Draws the Open Graph image of a page.
 *
 * @param context - Request context with the text of the image.
 * @param context.props - Text of the image.
 * @returns Response with the PNG image.
 */
export function GET({ props }: Pick<Path, 'props'>): Response {
  return renderOpenGraph(props)
}

/**
 * Describes the image of a page whose MDX file is not in a collection, with the
 * title and the description of its frontmatter.
 *
 * @param path - Path of the page, such as `agent-skill`.
 * @param frontmatter - Data at the top of the MDX file, such as its title.
 * @returns Path and text of the image.
 */
function getPageImage(
  path: string,
  frontmatter: Record<string, unknown>,
): Path {
  return {
    props: {
      description: String(frontmatter['description']),
      title: String(frontmatter['title']),
    },
    params: { path },
  }
}
