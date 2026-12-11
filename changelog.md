# Changelog

## v0.4.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.3.0...v0.4.0)

### 🚀 Features

- Add favicon to html report
  ([3d54fa2](https://github.com/mootantjs/mootant/commit/3d54fa2))
- Add mocha adapter
  ([3bdd97b](https://github.com/mootantjs/mootant/commit/3bdd97b))

### 🏎 Performance Improvements

- Count printable ascii width without grapheme splitting
  ([0612a49](https://github.com/mootantjs/mootant/commit/0612a49))

### 🐞 Bug Fixes

- Run vitest projects with own vite servers
  ([e16a549](https://github.com/mootantjs/mootant/commit/e16a549))
- Move project output to stderr in json mode
  ([a7901fb](https://github.com/mootantjs/mootant/commit/a7901fb))
- Start node test runs when preloads print
  ([7f195ed](https://github.com/mootantjs/mootant/commit/7f195ed))
- Keep only the end of node probe output
  ([8bf58fe](https://github.com/mootantjs/mootant/commit/8bf58fe))
- State the real time limit of hung node tests
  ([d2d3d2d](https://github.com/mootantjs/mootant/commit/d2d3d2d))
- Keep cached verdicts across ci runs
  ([bb95a55](https://github.com/mootantjs/mootant/commit/bb95a55))
- Run node tests under yarn plug'n'play
  ([92a0bc3](https://github.com/mootantjs/mootant/commit/92a0bc3))
- Rerun units whose test file failed to load
  ([609426f](https://github.com/mootantjs/mootant/commit/609426f))
- Keep table columns readable on phones
  ([3a52103](https://github.com/mootantjs/mootant/commit/3a52103))
- Align html report with docs design
  ([2019aca](https://github.com/mootantjs/mootant/commit/2019aca))
- Polish report layout, focus styles and controls
  ([1994ff0](https://github.com/mootantjs/mootant/commit/1994ff0))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.3.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.2.0...v0.3.0)

### 🚀 Features

- Add option for parallel runs of a test file
  ([1fe508b](https://github.com/mootantjs/mootant/commit/1fe508b))

### 🏎 Performance Improvements

- Reuse the last dry run when nothing changed
  ([70c99d6](https://github.com/mootantjs/mootant/commit/70c99d6))
- Record test locations only in dry runs
  ([86313ff](https://github.com/mootantjs/mootant/commit/86313ff))
- Start test processes before their units
  ([abc0607](https://github.com/mootantjs/mootant/commit/abc0607))
- Cache compiled modules in test processes
  ([2e52f65](https://github.com/mootantjs/mootant/commit/2e52f65))

### 🐞 Bug Fixes

- Load typescript configs of commonjs packages
  ([46b789f](https://github.com/mootantjs/mootant/commit/46b789f))
- Keep cached verdicts after a reinstall
  ([2e928f4](https://github.com/mootantjs/mootant/commit/2e928f4))
- Track files of installed packages
  ([2701ab6](https://github.com/mootantjs/mootant/commit/2701ab6))
- Stop test processes and clean up on signals
  ([219f4ab](https://github.com/mootantjs/mootant/commit/219f4ab))
- Run a unit again when its process dies
  ([f17e4be](https://github.com/mootantjs/mootant/commit/f17e4be))
- Track provided and defined values tests read
  ([dbab6e1](https://github.com/mootantjs/mootant/commit/dbab6e1))
- Track referenced typescript configs
  ([11b6f0a](https://github.com/mootantjs/mootant/commit/11b6f0a))
- Stop hung workers without ps
  ([1264a06](https://github.com/mootantjs/mootant/commit/1264a06))
- Raise a signal windows supports on interrupts
  ([b2a17c0](https://github.com/mootantjs/mootant/commit/b2a17c0))
- Let plugins declare their own skip rules
  ([5dfc73e](https://github.com/mootantjs/mootant/commit/5dfc73e))
- Export the types of the plugin api
  ([06abaa5](https://github.com/mootantjs/mootant/commit/06abaa5))
- Exit when something keeps the process running
  ([08c7a7f](https://github.com/mootantjs/mootant/commit/08c7a7f))
- Run a unit again when its tests stop early
  ([7459a1b](https://github.com/mootantjs/mootant/commit/7459a1b))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.2.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.1.0...v0.2.0)

### 🚀 Features

- Add option to mutate quoted jsx attributes
  ([cc84180](https://github.com/mootantjs/mootant/commit/cc84180))

### 🐞 Bug Fixes

- Drop only the files that break the dry run
  ([23935cc](https://github.com/mootantjs/mootant/commit/23935cc))
- Ignore one-off failures of tests that ran
  ([8d2d9f5](https://github.com/mootantjs/mootant/commit/8d2d9f5))
- ⚠️ Narrow removals to the removed element
  ([b6142d3](https://github.com/mootantjs/mootant/commit/b6142d3))
- Keep html comment regexes loading in vite 8
  ([033ae94](https://github.com/mootantjs/mootant/commit/033ae94))
- Confirm hit limit timeouts
  ([d3a61a5](https://github.com/mootantjs/mootant/commit/d3a61a5))
- Give rechecks the tests of the full run
  ([312ff7b](https://github.com/mootantjs/mootant/commit/312ff7b))
- Confirm fast mode timeouts with file time
  ([26656f8](https://github.com/mootantjs/mootant/commit/26656f8))
- Count unhandled errors as vitest does
  ([74d9766](https://github.com/mootantjs/mootant/commit/74d9766))
- Keep removals of string array elements
  ([aaa4689](https://github.com/mootantjs/mootant/commit/aaa4689))
- Keep returned locals that other code reads
  ([dda0203](https://github.com/mootantjs/mootant/commit/dda0203))
- Keep mutants under tests with effects
  ([a684578](https://github.com/mootantjs/mootant/commit/a684578))
- Keep boolean locals that other code reads
  ([4eb7fcb](https://github.com/mootantjs/mootant/commit/4eb7fcb))
- Run the mutants skipped changes are left to
  ([2824b83](https://github.com/mootantjs/mootant/commit/2824b83))
- Keep drops of falsy number defaults
  ([f018b9a](https://github.com/mootantjs/mootant/commit/f018b9a))
- Keep exit tests of loops with other exits
  ([f660892](https://github.com/mootantjs/mootant/commit/f660892))
- Track files plugins watch for virtual modules
  ([01b9137](https://github.com/mootantjs/mootant/commit/01b9137))
- Track files tests read outside the root
  ([996431f](https://github.com/mootantjs/mootant/commit/996431f))
- Warn when file times turn the cache off
  ([bd7af11](https://github.com/mootantjs/mootant/commit/bd7af11))

#### ⚠️ Breaking Changes

- ⚠️ Narrow removals to the removed element
  ([b6142d3](https://github.com/mootantjs/mootant/commit/b6142d3))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.1.0

### 🚀 Initial Release
