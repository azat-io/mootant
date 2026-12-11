import { describe, expect, it } from 'vitest'

import type { TestProcessOutcome } from '../../../adapters/shared/types/test-process-outcome'
import type { MochaTimedRecord } from '../../../adapters/mocha/types/mocha-timed-record'

import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { buildDryFile } from '../../../adapters/mocha/build-dry-file'
import { createMochaStart } from '../../helpers/create-mocha-start'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { createMochaTry } from '../../helpers/create-mocha-try'
import { createMochaEnd } from '../../helpers/create-mocha-end'

/**
 * Message of a process the watchdog stopped.
 */
const HUNG = 'The test process ran past its time limit and was stopped.'

/**
 * What Node 24.11.0 printed when it crashed in its module hooks beside
 * ts-node/esm, before Mocha ran: the code that threw with a caret under it, the
 * error, and Node's version.
 */
const NODE_CRASH = [
  'node:internal/modules/customization_hooks:280',
  '    throw new ERR_INVALID_RETURN_PROPERTY_VALUE(',
  '          ^',
  '',
  'TypeError [ERR_INVALID_RETURN_PROPERTY_VALUE]: Expected a string, an ArrayBuffer, or a TypedArray to be returned for the "source" from the "load" hook but got undefined.',
  '    at validateLoad (node:internal/modules/customization_hooks:280:11)',
  '    at nextStep (node:internal/modules/customization_hooks:194:14)',
  '    at load (file:///p/node_modules/mootant/dist/adapters/shared/preload/install-module-hooks.js:10:16)',
  '    at nextStep (node:internal/modules/customization_hooks:189:26)',
  '    at loadWithHooks (node:internal/modules/customization_hooks:352:18)',
  '    at #loadSync (node:internal/modules/esm/loader:875:14)',
  '    at ModuleLoader.getModuleJobForRequire (node:internal/modules/esm/loader:504:38)',
  '    at #link (node:internal/modules/esm/module_job:447:34)',
  '    at new ModuleJobSync (node:internal/modules/esm/module_job:420:17)',
  '    at ModuleLoader.importSyncForRequire (node:internal/modules/esm/loader:446:11) {',
  "  code: 'ERR_INVALID_RETURN_PROPERTY_VALUE'",
  '}',
  '',
  'Node.js v24.11.0',
  '',
].join('\n')

/**
 * Builds the report of the test file `/p/a.test.js` from the records of its
 * unit.
 *
 * @param records - Records of the unit.
 * @param fields - How the process ended, when not with 0.
 * @param output - End of what the process printed.
 * @returns The report.
 */
function build(
  records: MochaTimedRecord[],
  fields: Partial<TestProcessOutcome<MochaTimedRecord>> = {},
  output = '',
): ReturnType<typeof buildDryFile> {
  return buildDryFile(createTestProcessOutcome(records, fields), {
    file: '/p/a.test.js',
    root: '/p',
    output,
  })
}

/**
 * Makes the record of a test Mocha began.
 *
 * @param name - Full name of the test.
 * @param time - Time of the record.
 * @param occurrence - Earlier tests of the process with that name.
 * @returns The record.
 */
function open(name: string, time = 0, occurrence = 0): MochaTimedRecord {
  return {
    file: '/p/a.test.js',
    timeout: 2000,
    kind: 'open',
    occurrence,
    name,
    time,
  }
}

/**
 * Gives the id of a test of the file.
 *
 * @param name - Full name.
 * @param occurrence - Earlier tests of the file with that name.
 * @returns Its id.
 */
function id(name: string, occurrence = 0): string {
  return getTestId('/p', '/p/a.test.js', { occurrence, name })
}

describe('buildDryFile', () => {
  it("builds the file and its tests from a unit that ran to Mocha's done", () => {
    let report = build([
      createMochaStart({ time: 100 }),
      { file: '/p/src/a.js', kind: 'load' },
      { file: '/p/setup.js', kind: 'spec', time: 105 },
      { file: '/p/a.test.js', kind: 'spec', time: 130 },
      { kind: 'run', time: 131 },
      open('a', 140),
      createMochaTry({
        file: '/p/a.test.js',
        covers: ['m1'],
        duration: 10,
        name: 'a',
        time: 150,
        hits: 2,
      }),
      open('b', 150),
      createMochaTry({
        file: '/p/setup.js',
        timedOut: true,
        message: 'no',
        failed: true,
        duration: 5,
        name: 'b',
        time: 155,
      }),
      createMochaTry({
        started: false,
        skipped: true,
        duration: 0,
        name: 'c',
        time: 155,
      }),
      createMochaEnd({
        environment: ['HOME'],
        modified: ['/p/x'],
        covers: ['m2'],
        time: 200,
        hits: 3,
      }),
    ])

    expect(report).toStrictEqual({
      tests: [
        {
          tries: [
            {
              timedOut: false,
              covers: ['m1'],
              reached: false,
              skipped: false,
              message: null,
              failed: false,
              test: id('a'),
              mutant: null,
              duration: 10,
              strays: [],
              hits: 2,
            },
          ],
          file: '/p/a.test.js',
          project: '',
          id: id('a'),
          line: null,
          name: 'a',
        },
        {
          tries: [
            {
              timedOut: true,
              reached: false,
              skipped: false,
              message: 'no',
              test: id('b'),
              mutant: null,
              failed: true,
              duration: 5,
              strays: [],
              covers: [],
              hits: 0,
            },
          ],
          file: '/p/a.test.js',
          project: '',
          id: id('b'),
          line: null,
          name: 'b',
        },
      ],
      entry: {
        environment: ['HOME'],
        file: '/p/a.test.js',
        modified: ['/p/x'],
        concurrent: false,
        loadFailed: false,
        loadDuration: 30,
        hookDuration: 55,
        covers: ['m2'],
        project: '',
        errors: [],
        hits: 3,
      },
      hung: null,
    })
  })

  it('folds a try that Mocha writes again for a late failure into the first one', () => {
    let report = build([
      createMochaStart(),
      { file: '/p/a.test.js', kind: 'spec', time: 10 },
      { kind: 'run', time: 10 },
      open('a'),
      createMochaTry({ duration: 10, name: 'a' }),
      open('b'),
      createMochaTry({ duration: 4, name: 'b' }),
      createMochaTry({
        message: 'twice',
        duration: 10,
        failed: true,
        name: 'a',
      }),
      createMochaEnd({ time: 50 }),
    ])

    expect(
      report.tests.map(test => [test.name, test.tries[0]!.message]),
    ).toStrictEqual([
      ['a', 'twice'],
      ['b', null],
    ])
    expect(report.entry.hookDuration).toBe(26)
  })

  it('lists a test that skipped itself with what it reached, and one whose after each hook failed after this.skip(), but none that Mocha skipped without beginning it', () => {
    let report = build([
      createMochaStart(),
      { file: '/p/a.test.js', kind: 'spec', time: 10 },
      { kind: 'run', time: 10 },
      open('a'),
      createMochaTry({ covers: ['m1'], skipped: true, name: 'a', hits: 2 }),
      open('b'),
      createMochaTry({
        message: 'after each failed',
        skipped: true,
        failed: true,
        name: 'b',
      }),
      createMochaTry({
        started: false,
        skipped: true,
        duration: 0,
        name: 'c',
      }),
      createMochaEnd({ time: 50 }),
    ])

    expect(
      report.tests.map(test => [
        test.id,
        test.tries[0]!.skipped,
        test.tries[0]!.failed,
        test.tries[0]!.message,
        test.tries[0]!.covers,
        test.tries[0]!.hits,
      ]),
    ).toStrictEqual([
      [id('a'), true, false, null, ['m1'], 2],
      [id('b'), true, true, 'after each failed', [], 0],
    ])
    expect(report.entry.loadFailed).toBe(false)
  })

  it('keeps tests of one name apart by their occurrence, in the fold, their ids and a hang', () => {
    let ran: MochaTimedRecord[] = [
      createMochaStart(),
      { file: '/p/a.test.js', kind: 'spec', time: 5 },
      { kind: 'run', time: 6 },
      open('a', 7),
      createMochaTry({ name: 'a', time: 8 }),
      open('a', 8, 1),
    ]

    expect(
      build([
        ...ran,
        createMochaTry({
          occurrence: 1,
          message: 'no',
          failed: true,
          name: 'a',
          time: 9,
        }),
        createMochaEnd({ time: 10 }),
      ]).tests.map(test => [test.id, test.tries[0]!.failed]),
    ).toStrictEqual([
      [id('a'), false],
      [id('a', 1), true],
    ])
    expect(
      build(ran, { signal: 'SIGKILL', hung: true, code: null }).hung,
    ).toStrictEqual({ test: id('a', 1), name: 'a' })
  })

  it("counts the global fixtures among the hooks, up to Mocha's done", () => {
    let report = build([
      createMochaStart(),
      { file: '/p/a.test.js', kind: 'spec', time: 10 },
      {
        kind: 'fixture',
        phase: 'start',
        message: null,
        type: 'setup',
        time: 10,
      },
      { kind: 'fixture', message: null, type: 'setup', phase: 'end', time: 40 },
      { kind: 'run', time: 40 },
      open('a', 45),
      createMochaTry({ duration: 10, name: 'a', time: 55 }),
      {
        type: 'teardown',
        kind: 'fixture',
        phase: 'start',
        message: null,
        time: 60,
      },
      {
        type: 'teardown',
        kind: 'fixture',
        message: null,
        phase: 'end',
        time: 90,
      },
      createMochaEnd({ time: 100 }),
      {
        state: 'stopped',
        kind: 'uncaught',
        message: 'late',
        reached: false,
        time: 150,
      },
    ])

    expect(report.entry).toMatchObject({
      loadFailed: false,
      errors: ['late'],
      loadDuration: 10,
      hookDuration: 80,
    })
  })

  it("counts no hook time below 0 when the clock of the tries gives them more than the records' span", () => {
    expect(
      build([
        createMochaStart(),
        { file: '/p/a.test.js', kind: 'spec', time: 10 },
        { kind: 'run', time: 10 },
        open('a', 10),
        createMochaTry({ duration: 10.4, name: 'a', time: 20 }),
        createMochaEnd({ time: 20 }),
      ]).entry.hookDuration,
    ).toBe(0)
  })

  it("loads up to the load error of the unit's file, else up to the exit, and keeps the sites of a failed load", () => {
    /**
     * Makes the records of a unit whose load failed in a file.
     *
     * @param file - The file that threw.
     * @returns The records.
     */
    function fail(file: string): MochaTimedRecord[] {
      return [
        createMochaStart(),
        { file: '/p/setup.js', kind: 'spec', time: 5 },
        {
          message: 'SyntaxError: Unexpected token',
          kind: 'load-error',
          time: 20,
          file,
        },
        createMochaEnd({ covers: ['m1'], via: 'exit', time: 30, hits: 4 }),
      ]
    }

    expect(build(fail('/p/a.test.js'), { code: 1 }).entry).toStrictEqual({
      errors: ['SyntaxError: Unexpected token'],
      file: '/p/a.test.js',
      concurrent: false,
      loadFailed: true,
      loadDuration: 20,
      hookDuration: 10,
      environment: [],
      covers: ['m1'],
      modified: [],
      project: '',
      hits: 4,
    })
    expect(build(fail('/p/setup.js'), { code: 1 }).entry).toMatchObject({
      errors: ['SyntaxError: Unexpected token'],
      loadFailed: true,
      loadDuration: 30,
      hookDuration: 0,
    })
  })

  it.each<[string, MochaTimedRecord[]]>([
    [
      'an uncaught error before Mocha made its runner',
      [
        createMochaStart(),
        {
          kind: 'uncaught',
          message: 'boom',
          reached: false,
          state: 'none',
          time: 5,
        },
        createMochaEnd({ via: 'exit', time: 6 }),
      ],
    ],
    [
      "an uncaught error before the run, which Mocha's made-up run fails",
      [
        createMochaStart(),
        { file: '/p/a.test.js', kind: 'spec', time: 5 },
        {
          kind: 'uncaught',
          message: 'boom',
          reached: false,
          state: 'idle',
          time: 6,
        },
        { kind: 'run', time: 7 },
        open('a'),
        createMochaTry({ name: 'a' }),
        createMochaEnd({ time: 9 }),
      ],
    ],
    [
      'a failed before all hook',
      [
        createMochaStart(),
        { file: '/p/a.test.js', kind: 'spec', time: 5 },
        { kind: 'run', time: 6 },
        {
          type: 'before all',
          timedOut: false,
          message: 'boom',
          reached: false,
          kind: 'hook',
          time: 7,
        },
        createMochaEnd({ time: 8 }),
      ],
    ],
    [
      'a failed after all hook',
      [
        createMochaStart(),
        { file: '/p/a.test.js', kind: 'spec', time: 5 },
        { kind: 'run', time: 6 },
        {
          type: 'after all',
          message: 'boom',
          timedOut: true,
          reached: false,
          kind: 'hook',
          time: 7,
        },
        createMochaEnd({ time: 8 }),
      ],
    ],
    [
      'the hook record of --fail-zero',
      [
        createMochaStart(),
        { file: '/p/a.test.js', kind: 'spec', time: 5 },
        { kind: 'run', time: 6 },
        {
          timedOut: false,
          message: 'boom',
          reached: false,
          kind: 'hook',
          type: null,
          time: 7,
        },
        createMochaEnd({ time: 8 }),
      ],
    ],
    [
      'a failed global setup, as Mocha 12 calls done with no run',
      [
        createMochaStart(),
        { file: '/p/a.test.js', kind: 'spec', time: 5 },
        {
          kind: 'fixture',
          phase: 'start',
          message: null,
          type: 'setup',
          time: 5,
        },
        {
          message: 'boom',
          kind: 'fixture',
          phase: 'error',
          type: 'setup',
          time: 6,
        },
        createMochaEnd({ time: 7 }),
      ],
    ],
    [
      'a failed global setup, as Mocha 10 and 11 exit with its unhandled rejection',
      [
        createMochaStart(),
        { file: '/p/a.test.js', kind: 'spec', time: 5 },
        {
          kind: 'fixture',
          phase: 'start',
          message: null,
          type: 'setup',
          time: 5,
        },
        {
          message: 'boom',
          kind: 'fixture',
          phase: 'error',
          type: 'setup',
          time: 6,
        },
        {
          kind: 'uncaught',
          message: 'boom',
          reached: false,
          state: 'idle',
          time: 6,
        },
        createMochaEnd({ via: 'exit', time: 7 }),
      ],
    ],
  ])('fails the load for %s, with its message once', (_, records) => {
    expect(build(records, { code: 1 }, 'ERROR: printed')).toMatchObject({
      entry: { errors: ['boom'], loadFailed: true },
      hung: null,
    })
  })

  it.each<[string, string, string]>([
    [
      'the rest of the line of the marker, without colors',
      "\n\u{1B}[31m✖\u{1B}[39m \u{1B}[31mERROR:\u{1B}[39m Error: Cannot find module './missing'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1)\n{\n  code: 'MODULE_NOT_FOUND'\n}\n",
      "Error: Cannot find module './missing'",
    ],
    [
      'the next line that is not empty when the rest of the line is',
      'Usage: mocha [spec..]\n\n✖ ERROR: \n\nError: bad\n    at x\n',
      'Error: bad',
    ],
    [
      'the text after the last marker',
      'ERROR: first\n Exception during run: TypeError: x is not a function\n    at y\n',
      'TypeError: x is not a function',
    ],
    [
      'the text after the last of two markers of one kind',
      'ERROR: first\nERROR: second\n',
      'second',
    ],
    [
      'the line after the caret of an error that Mocha prints after the marker',
      "\n✖ ERROR: /p/setup.js:1\nlet x = ;\n        ^\n\nSyntaxError: Unexpected token ';'\n    at wrapSafe (node:internal/modules/cjs/loader:1900:18)\n",
      "SyntaxError: Unexpected token ';'",
    ],
    [
      'the last line that is not empty without a marker',
      'Warning: something\r\n  last words  \r\n\n',
      'last words',
    ],
    [
      'the line after the caret that Node prints under the code that threw, when an error nothing caught ended it',
      NODE_CRASH,
      'TypeError [ERR_INVALID_RETURN_PROPERTY_VALUE]: Expected a string, an ArrayBuffer, or a TypedArray to be returned for the "source" from the "load" hook but got undefined.',
    ],
    [
      'the exit code without output',
      ' \n\n',
      'Mocha exited with code 1 before it ran a test.',
    ],
    [
      'the exit code when nothing follows the marker',
      '✖ ERROR:\n',
      'Mocha exited with code 1 before it ran a test.',
    ],
  ])(
    'fails the load of a unit that exited before its run with %s',
    (_, output, message) => {
      expect(
        build(
          [createMochaStart(), createMochaEnd({ via: 'exit', time: 5 })],
          { code: 1 },
          output,
        ).entry,
      ).toMatchObject({ errors: [message], loadFailed: true })
    },
  )

  it('names how a process ended without a record that explains it, and reads no inputs without an end record', () => {
    expect(
      build(
        [
          createMochaStart(),
          { file: '/p/a.test.js', kind: 'spec', time: 5 },
          { kind: 'run', time: 6 },
          open('a', 7),
          createMochaEnd({ via: 'exit', time: 8 }),
        ],
        { code: 0 },
      ),
    ).toMatchObject({
      entry: {
        errors: [
          'The test process exited with code 0 before the test file ended.',
        ],
        loadFailed: true,
      },
      hung: null,
      tests: [],
    })
    expect(
      build(
        [
          createMochaStart(),
          { file: '/p/a.test.js', kind: 'spec', time: 5 },
          { file: '/p/src/a.js', kind: 'load' },
        ],
        { signal: 'SIGTERM', code: null },
      ).entry,
    ).toStrictEqual({
      errors: [
        'The test process was stopped by SIGTERM before the test file ended.',
      ],
      file: '/p/a.test.js',
      concurrent: false,
      loadFailed: true,
      loadDuration: 5,
      hookDuration: 0,
      project: '',
      covers: [],
      hits: 0,
    })
  })

  it('fails the load for an exit before done that follows a stray, since Mocha goes on after one, and keeps the stray beside an exit that an uncaught error after the run explains', () => {
    let ran: MochaTimedRecord[] = [
      createMochaStart(),
      { file: '/p/a.test.js', kind: 'spec', time: 5 },
      { kind: 'run', time: 6 },
      { message: 'outside', reached: false, kind: 'stray', time: 7 },
    ]

    expect(
      build([...ran, createMochaEnd({ via: 'exit', time: 8 })], { code: 0 })
        .entry,
    ).toMatchObject({
      errors: [
        'The test process exited with code 0 before the test file ended.',
        'outside',
      ],
      loadFailed: true,
    })
    expect(
      build(
        [
          ...ran,
          {
            message: 'after the end',
            state: 'stopped',
            kind: 'uncaught',
            reached: false,
            time: 8,
          },
          createMochaEnd({ via: 'exit', time: 9 }),
        ],
        { code: 7 },
      ).entry,
    ).toMatchObject({ errors: ['outside', 'after the end'], loadFailed: false })
  })

  it('takes a failed global setup for the cause of an exit before done, which then adds no sentence of its own', () => {
    expect(
      build(
        [
          createMochaStart(),
          { file: '/p/a.test.js', kind: 'spec', time: 5 },
          {
            kind: 'fixture',
            phase: 'start',
            message: null,
            type: 'setup',
            time: 5,
          },
          {
            message: 'boom',
            kind: 'fixture',
            phase: 'error',
            type: 'setup',
            time: 6,
          },
          createMochaEnd({ via: 'exit', time: 7 }),
        ],
        { code: 0 },
        '(node:1) UnhandledPromiseRejectionWarning: Error: boom\n',
      ).entry,
    ).toMatchObject({ errors: ['boom'], loadFailed: true })
  })

  it('lists the failures in record order, then how the process ended, then the strays', () => {
    expect(
      build(
        [
          createMochaStart(),
          { file: '/p/a.test.js', kind: 'spec', time: 5 },
          { kind: 'run', time: 6 },
          { message: 'outside', reached: false, kind: 'stray', time: 7 },
          {
            type: 'before all',
            timedOut: false,
            message: 'boom',
            reached: false,
            kind: 'hook',
            time: 8,
          },
          open('a', 9),
        ],
        { signal: 'SIGKILL', hung: true, code: null },
      ).entry.errors,
    ).toStrictEqual(['boom', HUNG, 'outside'])
  })

  it('leaves strays to the errors after the failures, fails nothing for them alone, and skips uncaught errors in the run', () => {
    let stray: MochaTimedRecord = {
      message: 'outside',
      reached: false,
      kind: 'stray',
      time: 7,
    }
    let ran: MochaTimedRecord[] = [
      createMochaStart(),
      { file: '/p/a.test.js', kind: 'spec', time: 5 },
      { kind: 'run', time: 6 },
      stray,
      {
        state: 'running',
        kind: 'uncaught',
        message: 'in a',
        reached: false,
        time: 8,
      },
      open('a', 8),
      createMochaTry({ message: 'in a', failed: true, name: 'a', time: 9 }),
    ]

    expect(build([...ran, createMochaEnd({ time: 10 })]).entry).toMatchObject({
      errors: ['outside'],
      loadFailed: false,
    })
    expect(
      build(
        [
          ...ran,
          {
            type: 'after all',
            message: 'after',
            timedOut: false,
            reached: false,
            kind: 'hook',
            time: 10,
          },
          {
            message: 'after the end',
            state: 'stopped',
            kind: 'uncaught',
            reached: false,
            time: 11,
          },
          createMochaEnd({ via: 'exit', time: 12 }),
        ],
        { code: 7 },
      ).entry,
    ).toMatchObject({
      errors: ['after', 'outside', 'after the end'],
      loadFailed: true,
    })
  })

  it('fails a hang before done, naming the test of the open try, and takes a stop after done for none', () => {
    let ran: MochaTimedRecord[] = [
      createMochaStart(),
      { file: '/p/a.test.js', kind: 'spec', time: 5 },
      { kind: 'run', time: 6 },
      open('a', 7),
    ]
    let stopped = { signal: 'SIGKILL', hung: true, code: null }

    expect(build(ran, stopped)).toMatchObject({
      entry: { loadFailed: true, errors: [HUNG] },
      hung: { test: id('a'), name: 'a' },
    })
    expect(
      build(
        [
          ...ran,
          createMochaTry({ name: 'a', time: 8 }),
          { kind: 'beat', timeout: 0, time: 9 },
        ],
        stopped,
      ).hung,
    ).toStrictEqual({ test: null, name: null })
    expect(
      build(
        [
          ...ran,
          createMochaTry({ name: 'a', time: 8 }),
          createMochaEnd({ time: 9 }),
        ],
        stopped,
      ),
    ).toMatchObject({ entry: { loadFailed: false, errors: [] }, hung: null })
  })

  it('leaves the file to its tries once global teardown started', () => {
    let ran: MochaTimedRecord[] = [
      createMochaStart(),
      { file: '/p/a.test.js', kind: 'spec', time: 5 },
      { kind: 'run', time: 6 },
      open('a', 7),
      createMochaTry({ name: 'a', time: 8 }),
      {
        type: 'teardown',
        kind: 'fixture',
        phase: 'start',
        message: null,
        time: 9,
      },
    ]

    expect(
      build([
        ...ran,
        {
          message: 'teardown failed',
          type: 'teardown',
          kind: 'fixture',
          phase: 'error',
          time: 10,
        },
        createMochaEnd({ via: 'exit', time: 11 }),
      ]),
    ).toMatchObject({
      entry: { loadFailed: false, errors: [] },
      tests: [{ name: 'a' }],
      hung: null,
    })
    expect(
      build(ran, { signal: 'SIGKILL', hung: true, code: null }),
    ).toMatchObject({
      entry: { loadFailed: false, errors: [] },
      hung: { test: null, name: null },
    })
  })
})
