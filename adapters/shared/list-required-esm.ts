import { compareCodeUnits } from '../../core/compare-code-units'

/**
 * How a switched file in Node's `require` cache was never served, on Node
 * versions whose module hooks run in a thread of their own: `require()` of an
 * ES module passes neither through them nor through
 * `Module.prototype._compile`.
 */
const REQUIRED_ESM =
  'a test loads it through require() of an ES module, which Node before 22.15 runs past module hooks; use Node 22.15 or later'

/**
 * Lists the switched files that test processes whose module hooks run in a
 * thread of their own held in Node's `require` cache, but neither served nor
 * found changed, as the files a dry run never served (`DryRunResult.unserved`):
 * only `require()` of an ES module loads them so.
 *
 * @param found - Switched files the test processes named, each kind in its own
 *   set.
 * @param found.mismatched - Switched files whose loaded text differed from the
 *   original.
 * @param found.required - Switched files in the `require` cache of a process
 *   whose module hooks run in a thread of their own.
 * @param found.served - Switched files whose switched text ran.
 * @returns The files with the reason, sorted.
 */
export function listRequiredEsm(found: {
  mismatched: ReadonlySet<string>
  required: ReadonlySet<string>
  served: ReadonlySet<string>
}): { reason: string; file: string }[] {
  return [...found.required]
    .filter(file => !found.served.has(file) && !found.mismatched.has(file))
    .toSorted(compareCodeUnits)
    .map(file => ({ reason: REQUIRED_ESM, file }))
}
