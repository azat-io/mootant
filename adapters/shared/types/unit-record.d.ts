/**
 * One line of the out file of a test process that the shared part of the
 * preload writes: the start of the unit, the modules the process loaded, and
 * the switched files it served or found mismatched. Each adapter's records
 * include these.
 */
export type UnitRecord =
  | {
      /**
       * Which module hooks switch modules: `registerHooks` in the main thread,
       * or `module.register()` in a thread of their own.
       */
      hooks: 'async' | 'sync'

      /**
       * Kind of the record.
       */
      kind: 'start'

      /**
       * Epoch milliseconds when the preload started.
       */
      time: number

      /**
       * Version of Node, such as `v22.12.0`.
       */
      node: string

      /**
       * Process id.
       */
      pid: number
    }
  | {
      /**
       * Kind of the record.
       */
      kind: 'mismatched' | 'served' | 'load'

      /**
       * Absolute path of the file: a module the process loaded, a switched file
       * whose loaded text differed from the original, or a switched file whose
       * switched text ran.
       */
      file: string
    }
