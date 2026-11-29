import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'
import path from 'node:path'

let pageSchema = z.object({
  keywords: z.array(z.string()).optional(),
  description: z.string(),
  title: z.string(),
})

let guide = defineCollection({
  loader: glob({
    base: path.join(import.meta.dirname, 'content', 'guide'),
    pattern: '**/*.mdx',
  }),
  schema: pageSchema,
})

let reports = defineCollection({
  loader: glob({
    base: path.join(import.meta.dirname, 'content', 'reports'),
    pattern: '**/*.mdx',
  }),
  schema: pageSchema,
})

let advanced = defineCollection({
  loader: glob({
    base: path.join(import.meta.dirname, 'content', 'advanced'),
    pattern: '**/*.mdx',
  }),
  schema: pageSchema,
})

let mutators = defineCollection({
  schema: z.object({
    example: z.object({
      before: z.string(),
      after: z.string(),
    }),
    keywords: z.array(z.string()).optional(),
    shortDescription: z.string(),
    description: z.string(),
    title: z.string(),
  }),
  loader: glob({
    base: path.join(import.meta.dirname, 'content', 'mutators'),
    pattern: '**/*.md',
  }),
})

export let collections = {
  advanced,
  mutators,
  reports,
  guide,
}
