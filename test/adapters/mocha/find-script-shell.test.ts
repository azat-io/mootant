import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findScriptShell } from '../../../adapters/mocha/find-script-shell'

/* Cspell:words bunfig */

/**
 * Names of the files of a directory that name the shell of the scripts.
 */
const SHELL_FILES = [
  'pnpm-workspace.yaml',
  'package.json',
  'bunfig.toml',
  '.npmrc',
  '.yarnrc',
]

/**
 * Temporary directory of the current test: the project, or the workspace it
 * lies in.
 */
let temporary = ''

/**
 * Real descriptor of the platform, restored after every test.
 */
let realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

/**
 * Names the shell of a project on Linux and on Windows.
 *
 * @param root - Project root.
 * @returns The name on Linux, then the one on Windows.
 */
async function nameShells(root: string): Promise<string[]> {
  Object.defineProperty(process, 'platform', { value: 'linux' })
  let linux = await findScriptShell(root)
  Object.defineProperty(process, 'platform', { value: 'win32' })
  let windows = await findScriptShell(root)
  return [linux.name, windows.name]
}

/**
 * Writes files under the temporary directory, with their directories.
 *
 * @param files - Texts by paths relative to the temporary directory.
 */
async function writeFiles(files: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([file, text]) => {
      await mkdir(path.dirname(path.join(temporary, file)), { recursive: true })
      await writeFile(path.join(temporary, file), text)
    }),
  )
}

/**
 * Makes the text of `node_modules/.modules.yaml` as pnpm 10.29.1 and later
 * write it: JSON, with other keys around the pnpm that installed.
 *
 * @param version - Version of that pnpm.
 * @returns The text.
 */
function createModulesManifest(version: string): string {
  return `{\n  "hoistedDependencies": {},\n  "layoutVersion": 5,\n  "packageManager": "pnpm@${version}",\n  "pendingBuilds": []\n}\n`
}

describe('findScriptShell', () => {
  beforeEach(async () => {
    temporary = await mkdtemp(path.join(tmpdir(), 'mootant-shell-'))
  })

  afterEach(async () => {
    Object.defineProperty(process, 'platform', realPlatform)
    await rm(temporary, { recursive: true, force: true })
  })

  it.each<{ files: Record<string, string>; names: string[]; name: string }>([
    {
      files: {
        'pnpm-workspace.yaml': 'shellEmulator: true\n',
        'bunfig.toml': '[run]\nshell = "bun"\n',
      },
      name: 'npm without a lockfile, which reads no setting of pnpm or bun',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        '.npmrc': 'registry=https://registry.npmjs.org/\nscript-shell = bash\n',
        'package-lock.json': '{}',
      },
      name: 'npm with the script-shell of .npmrc',
      names: ['bash', 'bash'],
    },
    {
      files: { '.yarnrc': 'script-shell bash\n', 'npm-shrinkwrap.json': '{}' },
      name: 'npm of npm-shrinkwrap.json, which reads no .yarnrc',
      names: ['sh', 'cmd.exe'],
    },
    {
      name: 'Yarn 1 of a yarn.lock without __metadata',
      files: { 'yarn.lock': '# yarn lockfile v1\n' },
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        '.yarnrc': 'script-shell "C:\\Program Files\\Git\\bin\\bash.exe"\n',
        'yarn.lock': '# yarn lockfile v1\n',
        '.npmrc': 'script-shell=cmd\n',
      },
      names: [
        String.raw`C:\Program Files\Git\bin\bash.exe`,
        String.raw`C:\Program Files\Git\bin\bash.exe`,
      ],
      name: 'Yarn 1 with the script-shell of .yarnrc over that of .npmrc',
    },
    {
      files: {
        'yarn.lock': '# yarn lockfile v1\n',
        '.npmrc': 'script-shell=cmd\n',
      },
      name: 'Yarn 1 with the script-shell of .npmrc',
      names: ['cmd', 'cmd'],
    },
    {
      files: {
        'yarn.lock': '# This file is generated.\n\n__metadata:\n  version: 8\n',
        '.npmrc': 'script-shell=bash\n',
      },
      name: 'Yarn 2 and later, of a yarn.lock with __metadata, with their own shell',
      names: ['yarn', 'yarn'],
    },
    {
      files: {
        'package.json': '{"name":"a","packageManager":"yarn@4.5.0+sha512.x"}',
        'yarn.lock': '# yarn lockfile v1\n',
      },
      name: 'Yarn 2 and later of packageManager, over the lockfile',
      names: ['yarn', 'yarn'],
    },
    {
      files: {
        'package.json': '{\n  "packageManager": "yarn@1.22.22"\n}\n',
        'pnpm-workspace.yaml': 'shellEmulator: true\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      },
      name: 'Yarn 1 of packageManager, over the lockfile of pnpm',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        'package.json': '{"packageManager":"npm@11.0.0"}',
        'yarn.lock': '__metadata:\n',
      },
      name: 'npm of packageManager, over the lockfile of Yarn',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: { 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" },
      name: 'pnpm without settings',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
        '.npmrc': 'script-shell=bash\n',
      },
      name: 'pnpm with the script-shell of .npmrc',
      names: ['bash', 'bash'],
    },
    {
      files: {
        'pnpm-workspace.yaml':
          'packages:\n  - .\nshellEmulator: true # scripts\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      },
      name: 'pnpm with the shellEmulator of pnpm-workspace.yaml',
      names: ['yarn', 'yarn'],
    },
    {
      files: {
        'package.json': '{"packageManager":"pnpm@10.0.0"}',
        '.npmrc': 'shell-emulator=true\n',
      },
      name: 'pnpm of packageManager with the shell-emulator of .npmrc',
      names: ['yarn', 'yarn'],
    },
    {
      files: {
        'package.json': '{"packageManager":"pnpm@12.26.0"}',
        '.npmrc': 'shell-emulator=true\n',
      },
      name: 'pnpm 12 ignoring .npmrc shell-emulator',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        'package.json': '{"packageManager":"pnpm@11.0.0"}',
        '.npmrc': 'script-shell=bash\n',
      },
      name: 'pnpm 11 ignoring .npmrc script-shell',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        'node_modules/.modules.yaml': createModulesManifest('12.26.0'),
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
        '.npmrc': 'shell-emulator=true\n',
      },
      name: 'pnpm 12 that installed node_modules',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        'node_modules/.modules.yaml': createModulesManifest('11.0.0'),
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
        '.npmrc': 'script-shell=bash\n',
      },
      name: 'pnpm 11 that installed node_modules',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        'node_modules/.modules.yaml': createModulesManifest('10.34.9'),
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
        '.npmrc': 'script-shell=bash\n',
      },
      name: 'pnpm 10 that installed node_modules',
      names: ['bash', 'bash'],
    },
    {
      files: {
        'node_modules/.modules.yaml':
          'layoutVersion: 5\npackageManager: pnpm@9.15.9\npendingBuilds: []\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
        '.npmrc': 'shell-emulator=true\n',
      },
      name: 'pnpm 9 in a .modules.yaml of YAML',
      names: ['yarn', 'yarn'],
    },
    {
      files: {
        'node_modules/.modules.yaml': createModulesManifest('12.26.0'),
        'package.json': '{"packageManager":"pnpm@10.0.0"}',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
        '.npmrc': 'shell-emulator=true\n',
      },
      name: 'pinned pnpm 10 over .modules.yaml',
      names: ['yarn', 'yarn'],
    },
    {
      files: {
        'node_modules/.modules.yaml': createModulesManifest('12.26.0'),
        '.npmrc': 'script-shell=bash\n',
        'package-lock.json': '{}',
      },
      name: 'npm, which reads no .modules.yaml',
      names: ['bash', 'bash'],
    },
    {
      files: {
        'pnpm-workspace.yaml': 'shell-emulator: true\nscriptShell: bash\n',
        '.npmrc': 'shell-emulator=false\nscript-shell=zsh\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      },
      name: 'pnpm with the scriptShell of pnpm-workspace.yaml over the script-shell of .npmrc, the emulator off in .npmrc and its kebab-case key unread in pnpm-workspace.yaml',
      names: ['bash', 'bash'],
    },
    {
      name: 'bun without bunfig.toml',
      files: { 'bun.lock': '{}' },
      names: ['sh', 'bun'],
    },
    {
      files: {
        'bunfig.toml': '[install]\nexact = true\n\n[run]\nshell = "bun"\n',
        'bun.lockb': '',
      },
      name: 'bun with the shell of the [run] table of bunfig.toml',
      names: ['bun', 'bun'],
    },
    {
      files: { 'bunfig.toml': "run.shell = 'system'\n", 'bun.lock': '{}' },
      name: 'bun with a dotted run.shell of system',
      names: ['sh', 'cmd.exe'],
    },
    {
      files: {
        'bunfig.toml': '[run]\nsilent = true\n\n[test]\nshell = "bun"\n',
        'package.json': '{"packageManager":"bun@1.3.0"}',
      },
      name: 'bun of packageManager, with a shell outside the [run] table',
      names: ['sh', 'bun'],
    },
  ])('names the shell of $name', async ({ files, names }) => {
    await writeFiles(files)

    await expect(nameShells(temporary)).resolves.toStrictEqual(names)
  })

  it('reads the files of the root alone without a lockfile, else from the root up to the directory of the lockfile, the closest first, and lists them all, missing ones included', async () => {
    await writeFiles({
      'pnpm-workspace.yaml': 'packages:\n  - packages/*\nscriptShell: zsh\n',
      'package.json': '{"packageManager":"pnpm@11.0.0"}',
      'packages/member/.npmrc': 'script-shell=bash\n',
      'packages/member/package.json': '{}',
    })
    let root = path.join(temporary, 'packages', 'member')
    let directories = [root, path.dirname(root), temporary]

    await expect(findScriptShell(root)).resolves.toStrictEqual({
      files: SHELL_FILES.map(name => path.join(root, name)),
      name: 'bash',
    })

    await writeFiles({ 'pnpm-lock.yaml': '' })

    await expect(findScriptShell(root)).resolves.toStrictEqual({
      files: directories.flatMap(directory =>
        SHELL_FILES.map(name => path.join(directory, name)),
      ),
      name: 'zsh',
    })

    await writeFiles({ 'pnpm-workspace.yaml': 'shellEmulator: true\n' })

    await expect(findScriptShell(root)).resolves.toMatchObject({
      name: 'yarn',
    })
  })

  it('reads the version of pnpm that no packageManager names in node_modules/.modules.yaml of the directory of the lockfile, and lists that file only then', async () => {
    await writeFiles({
      'packages/member/node_modules/.modules.yaml':
        createModulesManifest('10.34.9'),
      'node_modules/.modules.yaml': createModulesManifest('11.0.0'),
      'packages/member/.npmrc': 'script-shell=bash\n',
      'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      'packages/member/package.json': '{}',
    })
    let root = path.join(temporary, 'packages', 'member')
    let files = [root, path.dirname(root), temporary].flatMap(directory =>
      SHELL_FILES.map(name => path.join(directory, name)),
    )

    await expect(nameShells(root)).resolves.toStrictEqual(['sh', 'cmd.exe'])
    await expect(findScriptShell(root)).resolves.toHaveProperty('files', [
      ...files,
      path.join(temporary, 'node_modules', '.modules.yaml'),
    ])

    await writeFiles({ 'package.json': '{"packageManager":"pnpm@10.0.0"}' })

    await expect(nameShells(root)).resolves.toStrictEqual(['bash', 'bash'])
    await expect(findScriptShell(root)).resolves.toHaveProperty('files', files)

    await rm(path.join(temporary, 'pnpm-lock.yaml'))
    await writeFiles({ 'package-lock.json': '{}', 'package.json': '{}' })

    await expect(nameShells(root)).resolves.toStrictEqual(['bash', 'bash'])
    await expect(findScriptShell(root)).resolves.toHaveProperty('files', files)
  })

  it('reads the bunfig.toml of the root only, as bun does for its scripts', async () => {
    await writeFiles({
      'bunfig.toml': '[run]\nshell = "bun"\n',
      'packages/member/package.json': '{}',
      'bun.lock': '{}',
    })
    let root = path.join(temporary, 'packages', 'member')

    await expect(findScriptShell(root)).resolves.toMatchObject({ name: 'sh' })

    await writeFiles({ 'packages/member/bunfig.toml': 'run.shell = "bun"\n' })

    await expect(findScriptShell(root)).resolves.toMatchObject({
      name: 'bun',
    })
  })
})
