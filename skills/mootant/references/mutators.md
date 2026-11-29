# Mutators

How to write a test that kills a surviving mutant of each built-in mutator. The
page of each mutator has examples, in Markdown at
`https://mootant.org/mutators/<id>.md`.

| Mutator               | Kill it with                                                                                                                                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arithmetic-operator` | Values that give different results: 10 and 3 for `+` → `-` (13 versus 7), 10 and 2 for `*` → `/` (20 versus 5), 5 and 2 for `%` → `*` (1 versus 10), and 3 and 2 for `**` → `*` (9 versus 6). For a dropped right side of `+`, strings such as `'Mug '` and `'A1'`, and a check of the whole result.       |
| `array-element`       | Inputs where every element makes a difference, and the whole array checked with `toEqual`; for `[]` → `[undefined]`, its length or `toStrictEqual([])`, since Jest's `toEqual([])` accepts `[undefined]`; for a hook dependency, a rerender with a new value of it.                                        |
| `assignment-operator` | The value after the assignment: for arithmetic operators, a target of 10 with 3 on the right; for bitwise operators, 6 with 2; for shifts, -8 with 1. For a logical assignment, a target it keeps, one it overwrites, and a falsy one other than `null`, `undefined` and the default, such as `''` or `0`. |
| `bitwise-operator`    | Values that give different results: 1 and 2 for `&` → `\|` (0 versus 3), 3 and 1 for `^` → `\|` (2 versus 3), and 10 with a shift of 1 for `>>` → `<<` (5 versus 20). For `>>> 0` → `>> 0`, -1 gives 4294967295 versus -1. For a removed `\| 0`, a quotient such as 10 / 4 gives 2 versus 2.5.             |
| `boolean-literal`     | A case where the literal decides the result, such as a call that relies on a default.                                                                                                                                                                                                                      |
| `comparison-operator` | The boundary and one step on each side, also for `===` and `!==` with a number; for other `===`, `in` and `instanceof`, one true and one false case.                                                                                                                                                       |
| `condition`           | One input for each outcome, and a check of a result that depends on the condition.                                                                                                                                                                                                                         |
| `logical-operator`    | A case where the dropped side decides the result, or where a condition made `true` or `false` has the other value; for a swap of `??` and the logical or, a falsy value other than `null`, `undefined` and the default, such as `''`, `0` or `false`.                                                      |
| `method-call`         | A value the call changes, such as `' 42 '` for `trim()`; a list where some items pass the check and others do not, for `every`, `some` and `filter`; a value the two methods of a pair treat differently.                                                                                                  |
| `missing-await`       | A check of what the code does with the awaited value, a falsy awaited value where it is a condition, or an awaited call that fails; for the order of effects, a promise the test resolves itself, without real delays.                                                                                     |
| `number-literal`      | An input for which the old and the new number give different results, such as an amount over a cap.                                                                                                                                                                                                        |
| `object-property`     | A check of the removed property or of a value the removed spread copies; `toHaveBeenCalledWith` for an object passed to another module.                                                                                                                                                                    |
| `optional-chaining`   | `null` or `undefined` right before the `?.`, and a check of the result.                                                                                                                                                                                                                                    |
| `regex-flag`          | Text for which the flag changes the result, such as letters in the other case for `i` or a second match for `g`.                                                                                                                                                                                           |
| `regex-pattern`       | Text the pattern must reject; for a removed alternative, a test for each alternative; for an optional part made required, text without that part.                                                                                                                                                          |
| `return-value`        | An exact check of the result, with an input for which the function returns something else; where a call becomes `undefined`, a check of what that call does.                                                                                                                                               |
| `statement-removal`   | The effect of the statement: state it changes, an error it throws, or a call into another module.                                                                                                                                                                                                          |
| `string-literal`      | The whole result with `toBe`, for an input that makes the string appear in it; for a quoted JSX attribute value, the attribute of the rendered element or a query that finds the element by it.                                                                                                            |
| `unary-operator`      | A value the operator changes: 10 for `-` (-10 versus 10), a string such as `'3'` for `+` (the number 3 versus the string), a flag set in the value for `~`, and 2.5 for `~~` (2 versus 2.5).                                                                                                               |
| `update-operator`     | An input that reaches the update, and a check of the counter or of the value the update gives; for a postfix update whose value is used, the second value too.                                                                                                                                             |

Check the results for the values you choose. Rounding can hide an arithmetic
change: `1e100 + 1` and `1e100 - 1` give the same result. Bitwise operations on
numbers convert their operands to 32-bit integers, so a nonzero input can become
0: `4294967296 >> 1` and `4294967296 << 1` both give 0.

A mutator whose id has a `/` comes from a plugin and has no row here. Read its
description in `<mootant> list <file> --json --verbose`, the changed source and
the mutant's entry in the report.

These mutants often have no test that can catch them. Check the whole input
domain before you propose an ignore comment:

- `optional-chaining` when the value before `?.` is never `null` or `undefined`.
- `regex-flag` without `i` when the code first converts the text to the letter
  case of the pattern, as `toLowerCase()` before `/^save\d+$/i`.
- `unary-operator` without `+` when `*`, `/`, `%` or a subtraction converts the
  value anyway, as in `+input * 2`, and the value is never a BigInt: `+x` throws
  for one.
- `update-operator` with prefix and postfix swapped when nothing reads the
  value, as in `setTimeout(() => attempts++)`.
- `string-literal` on a quoted `key` that only React reads, when no other
  element in its place has the new key.
