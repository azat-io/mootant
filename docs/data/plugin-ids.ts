/**
 * Ids that a plugin's parts get under a namespace, for the ids table of the
 * plugins page: the namespace, the name the configuration imports the plugin
 * as, and each part with the places where its id is used.
 */
export const PLUGIN_IDS = {
  parts: [
    {
      links: [
        { href: '/guide/configuration#mutators', text: 'mutators' },
        { href: '/mutators#ignore-mutants', text: 'mootant-ignore-next-line' },
      ],
      name: 'date-setter',
      part: 'Mutator',
    },
    {
      links: [
        { href: '/guide/configuration#presets', text: 'extends' },
        { href: '/guide/cli#shared-options', text: '--preset' },
      ],
      name: 'recommended',
      part: 'Preset',
    },
    {
      links: [{ href: '/mutators#skipped-changes', text: '--skipped' }],
      name: 'not-a-date',
      part: 'Skip rule',
    },
  ],
  namespace: 'dates',
  plugin: 'dates',
}
