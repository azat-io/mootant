/**
 * Lists the major versions of Mocha that the rows of every version run on, the
 * newest first. `MOOTANT_TEST_MOCHA` narrows them to one.
 *
 * @returns Major versions of Mocha.
 */
export function getMochaMajors(): (10 | 11 | 12)[] {
  return ([12, 11, 10] as const).filter(major =>
    [String(major), undefined].includes(process.env['MOOTANT_TEST_MOCHA']),
  )
}
