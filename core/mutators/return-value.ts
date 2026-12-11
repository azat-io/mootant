import type {
  VariableDeclarator,
  MemberExpression,
  CallExpression,
  Node,
} from 'oxc-parser'

import type {
  ReturnValueKind,
  PromiseKind,
} from './shared/get-return-value-kind'
import type { MutatorContext } from '../../types/mutator/mutator-context'
import type { Replacement } from '../../types/mutator/replacement'
import type { CoreNote } from '../../types/mutant/core-note'
import type { Mutator } from '../../types/mutator/mutator'
import type { Binding } from '../../types/syntax/binding'

import { getReturnValueKind } from './shared/get-return-value-kind'
import { isPlainReturnValue } from './shared/is-plain-return-value'
import { isGlobalIdentifier } from './shared/is-global-identifier'
import { NO_OP_CALLBACK_SKIP } from './shared/no-op-callback-skip'
import { getCallbackResult } from './shared/get-callback-result'
import { getComparisonPlan } from './shared/get-comparison-plan'
import { getOwnerConstant } from './shared/get-owner-constant'
import { createRunContext } from './shared/create-run-context'
import { getLiteralValue } from './shared/get-literal-value'
import { getTowardMutant } from './shared/get-toward-mutant'
import { emptiesCallback } from './shared/empties-callback'
import { getMemberRoot } from '../syntax/get-member-root'
import { isComparison } from './shared/is-comparison'
import { getInnermost } from './shared/get-innermost'

/**
 * Default written in place of a returned value.
 */
interface ReturnDefault {
  /**
   * Value of the default, for the no-op callback rule.
   */
  value: unknown

  /**
   * Source written in place of the returned value, such as `''` or `void 0`.
   */
  text: string
}

/**
 * Declaration kinds of the locals whose initializer and writes are solitary
 * ranges of a returned value.
 */
let localKinds = new Set<Binding['kind']>(['const', 'let', 'var'])

/**
 * Operators of the assignments that read their target to decide whether the
 * right side runs.
 */
let logicalAssignments = new Set(['&&=', '??=', '||='])

/**
 * Array methods that only add their arguments to the array.
 */
let fillMethods = new Set(['unshift', 'push'])

/**
 * Expression types that have an effect, which a `void` function's default
 * removes.
 */
let effectTypes = new Set<Node['type']>([
  'TaggedTemplateExpression',
  'AssignmentExpression',
  'UpdateExpression',
  'AwaitExpression',
  'YieldExpression',
  'CallExpression',
  'NewExpression',
])

/**
 * Values that the default of each promise kind resolves with, each as the text
 * and value of that default of `T`: `void 0` stands for `undefined`, since no
 * declaration can shadow it.
 */
let resolvedDefaults: Record<PromiseKind['promise'], ReturnDefault[]> = {
  boolean: [
    { text: 'true', value: true },
    { text: 'false', value: false },
  ],
  void: [{ value: undefined, text: 'void 0' }],
  null: [{ text: 'null', value: null }],
  bigint: [{ text: '0n', value: 0n }],
  string: [{ text: "''", value: '' }],
  array: [{ text: '[]', value: [] }],
  number: [{ text: '0', value: 0 }],
}

/**
 * Replaces a returned value with an empty default ('', 0, false and true, [] or
 * undefined), as catalog 4.14 states: the kind comes from the value's type or
 * the return annotation; a function that returns `Promise<T>` without `async`
 * gets `Promise.resolve` of an empty value that `T` allows in place of any
 * value but that promise; literals, `undefined`, `void x`, `this`, functions,
 * classes and logging calls are not replaced; a default that is already the
 * value or that makes the comparator of an in-place `sort` a no-op (O12) is
 * skipped. Every default but the boolean constants of a boolean kind is
 * solitary (2.6); those constants are skipped when the owner of the result
 * emits them (O19), when a returned comparison always has them (EQ) or while a
 * mutant moves the result toward them (R6). Skipped mutants follow as skipped
 * replacements.
 */
export let returnValue: Mutator = {
  create(context) {
    return {
      ArrowFunctionExpression(node) {
        return node.body.type === 'BlockStatement' ?
            []
          : getReplacements(node.body, context)
      },
      ReturnStatement(node) {
        return node.argument ? getReplacements(node.argument, context) : []
      },
    }
  },
  meta: {
    description:
      "Replaces a returned value with an empty default ('', 0, false and true, [] or undefined), or a promise of one.",
  },
}

/**
 * Builds the defaults of one returned value. A logging call (NOISE), a `void`
 * default of a value without an effect (EQ), a default that empties a no-op
 * callback (O12) and a boolean constant that the owner emits (O19), that a
 * returned comparison always has (EQ) or that a mutant moves the result toward
 * (R6) follow as skipped replacements. An async function adopts a returned
 * thenable, so its `void` default is skipped only for a value that is never
 * one.
 *
 * @param returned - Argument of a `return` or concise body of an arrow.
 * @param context - Mutator context of the file.
 * @returns The replacements in emission order.
 */
function getReplacements(
  returned: Node,
  context: MutatorContext,
): readonly Replacement[] {
  let { syntax } = context
  let target = syntax.unwrapParentheses(returned)
  let value = syntax.unwrapExpression(target)
  let kind = getReturnValueKind(target, context)
  if (kind === null || isPlainReturnValue(value, context)) {
    return []
  }
  let defaults =
    typeof kind === 'object' ?
      getPromiseDefaults(kind, value, context)
    : getDefaults(kind, value)
  if (isLoggingCall(value, context)) {
    return defaults.map(item => ({
      skip: {
        reason: 'it only replaces a returned logging call',
        rule: 'logging-call',
      } satisfies CoreNote,
      text: item.text,
      node: target,
    }))
  }
  if (
    kind === 'void' &&
    !hasEffect(value) &&
    (!syntax.getEnclosingFunction(target)?.async || syntax.isNonThenable(value))
  ) {
    return [
      {
        skip: {
          reason:
            'the function returns void and the value has no effect to remove',
          rule: 'void-result',
        } satisfies CoreNote,
        text: 'undefined',
        node: target,
      },
    ]
  }
  let callback = getCallbackResult(target, context)
  let solitary =
    kind === 'boolean' ? null : [target, ...getSolitaryRanges(value, context)]
  return defaults.map(item => {
    let replacement: Replacement =
      solitary ?
        { text: item.text, node: target, solitary }
      : { text: item.text, node: target }
    let skip: CoreNote | null =
      callback && emptiesCallback(callback.owner, item.value) ?
        NO_OP_CALLBACK_SKIP
      : null
    if (!skip && kind === 'boolean') {
      skip = getConstantSkip(target, item.value === true, context)
    }
    if (skip) {
      replacement.skip = skip
    }
    return replacement
  })
}

/**
 * Decides whether a boolean constant of a returned value is skipped (catalog
 * 4.14): the owner of the result emits the constant (O19), the returned
 * comparison always has it (see `getComparisonSkip`), or a mutant that will run
 * moves the result, or a value assigned to its local that only the `return`
 * reads (see `getAssignedValues`), toward it (R6).
 *
 * @param target - Returned value, through parentheses.
 * @param value - Constant written in place of the value.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null when the constant is emitted.
 */
function getConstantSkip(
  target: Node,
  value: boolean,
  context: MutatorContext,
): CoreNote | null {
  let owner = getOwnerConstant(target, value, context)
  if (owner) {
    return {
      reason: `it makes the result ${value}, as ${owner.mutator} does`,
      rule: 'O19',
      by: owner,
    }
  }
  let comparisonSkip = getComparisonSkip(target, value, context)
  if (comparisonSkip) {
    return comparisonSkip
  }
  let sources = [
    target,
    ...getAssignedValues(context.syntax.unwrapExpression(target), context),
  ]
  let candidate = { mutator: context.id, node: target }
  let runContext = createRunContext(context)
  for (let source of sources) {
    let toward = getTowardMutant(
      { decision: source, candidate, value },
      runContext,
    )
    if (toward) {
      return {
        reason: `it makes the result ${value}, as ${toward.mutator} does on some inputs`,
        by: toward,
        rule: 'R6',
      }
    }
  }
  return null
}

/**
 * Lists the defaults of a kind (catalog 4.14, emission by kind), without the
 * one the value already is: an empty array literal or an empty template. The
 * `void` kind gets `undefined`; its caller skips it for a value without an
 * effect.
 *
 * @param kind - Kind of the returned value, not a promise kind.
 * @param value - Returned expression, through wrappers.
 * @returns The defaults in emission order.
 */
function getDefaults(
  kind: Exclude<ReturnValueKind, PromiseKind>,
  value: Node,
): ReturnDefault[] {
  switch (kind) {
    case 'boolean':
      return [
        { text: 'true', value: true },
        { text: 'false', value: false },
      ]
    case 'nullish':
      return []
    case 'string':
      return getLiteralValue(value) === '' ? [] : [{ text: "''", value: '' }]
    case 'number':
      return [{ text: '0', value: 0 }]
    case 'bigint':
      return [{ text: '0n', value: 0n }]
    case 'array':
      return value.type === 'ArrayExpression' && value.elements.length === 0 ?
          []
        : [{ text: '[]', value: [] }]
    default:
      return [{ text: 'undefined', value: undefined }]
  }
}

/**
 * Tells whether a reference of a returned local may let a test see its value.
 * Every reference may, in this function or a nested one, except the target of
 * an update or an assignment whose result is unused, such as `count++` on its
 * own line, and the receiver of a call that only fills the array the local
 * holds (see `isArrayFill`). The target of a logical assignment, such as `||=`,
 * reads the local, since the local decides whether the right side runs. A
 * reference outside the runtime tree, such as the argument of `import()`, reads
 * the local too.
 *
 * @param reference - Identifier that refers to the local.
 * @param binding - Binding of the local.
 * @param context - Mutator context of the file.
 * @returns Whether the reference may show the local's value.
 */
function isRead(
  reference: Node,
  binding: Binding,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  if (!syntax.isRuntimeNode(reference)) {
    return true
  }
  let { parent, key } = syntax.getContextSlot(reference)
  switch (parent?.type) {
    case 'AssignmentExpression':
      return (
        key !== 'left' ||
        logicalAssignments.has(parent.operator) ||
        !syntax.isResultUnused(parent)
      )
    case 'MemberExpression':
      return key !== 'object' || !isArrayFill(parent, binding, context)
    case 'UpdateExpression':
      return !syntax.isResultUnused(parent)
    default:
      return true
  }
}

/**
 * Tells whether the argument of a `Promise.resolve` call is the given default:
 * `undefined` is the undeclared name or `void` of a literal, `null` the `null`
 * literal, `[]` an empty array literal, and any other default a literal of that
 * value.
 *
 * @param inner - Argument of the call, through wrappers.
 * @param resolved - Value of the default.
 * @param context - Mutator context of the file.
 * @returns Whether the argument is the default.
 */
function isResolvedValue(
  inner: Node,
  resolved: unknown,
  context: MutatorContext,
): boolean {
  if (resolved === undefined) {
    return (
      (inner.type === 'UnaryExpression' &&
        inner.operator === 'void' &&
        context.syntax.unwrapExpression(inner.argument).type === 'Literal') ||
      isGlobalIdentifier(inner, 'undefined', context)
    )
  }
  if (resolved === null) {
    return inner.type === 'Literal' && inner.raw === 'null'
  }
  if (Array.isArray(resolved)) {
    return inner.type === 'ArrayExpression' && inner.elements.length === 0
  }
  return Object.is(getLiteralValue(inner), resolved)
}

/**
 * Tells whether a member of a returned local only adds elements to the array
 * the local always holds: the member is `push` or `unshift`, not computed, and
 * called with the result unused, and the initializer of the local, never
 * written, is an array literal, through parentheses and TypeScript wrappers.
 * The methods of arrays are assumed not to be patched.
 *
 * @param member - Member expression whose object is the local.
 * @param binding - Binding of the local.
 * @param context - Mutator context of the file.
 * @returns Whether the call only fills the array.
 */
function isArrayFill(
  member: MemberExpression,
  binding: Binding,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  let { init } = binding.declaration as VariableDeclarator
  if (
    !init ||
    member.computed ||
    binding.writes.length > 0 ||
    !fillMethods.has(member.property.name) ||
    syntax.unwrapExpression(init).type !== 'ArrayExpression'
  ) {
    return false
  }
  let call = syntax.getContextSlot(member)
  return (
    call.key === 'callee' &&
    call.parent?.type === 'CallExpression' &&
    syntax.isResultUnused(call.parent)
  )
}

/**
 * Lists the other sources of a returned local's value (catalog 4.14, R6): the
 * initializer and the right sides of the `=` writes in the same function, when
 * other code only assigns the local (see `isOnlyAssigned`), since a test can
 * otherwise kill a mutant in them without checking the returned value. A write
 * whose value other code reads, such as the test of an `if`, is no source
 * either, nor is a chained initializer, `let ok = other = x`, or one that a
 * destructuring pattern takes apart, even with one name.
 *
 * @param value - Returned expression, through wrappers.
 * @param context - Mutator context of the file.
 * @returns The source expressions.
 */
function getAssignedValues(value: Node, context: MutatorContext): Node[] {
  let binding =
    value.type === 'Identifier' ? getLocalBinding(value, context) : null
  if (!binding || !isOnlyAssigned(value, binding, context)) {
    return []
  }
  let { syntax } = context
  let { id } = binding.declaration as VariableDeclarator
  return getLocalRanges(value, context).flatMap((range): Node[] => {
    if (range.type !== 'AssignmentExpression') {
      return id === binding.identifier ? [range] : []
    }
    return syntax.isResultUnused(range) ? [range.right] : []
  })
}

/**
 * Tells whether an expression is a call of `Promise.resolve`, wrappers of the
 * callee and of `Promise` included, with at most one argument.
 *
 * @param value - Returned expression, through wrappers.
 * @param context - Mutator context of the file.
 * @returns Whether the expression is such a call.
 */
function isPromiseResolveCall(
  value: Node,
  context: MutatorContext,
): value is CallExpression {
  if (value.type !== 'CallExpression' || value.arguments.length > 1) {
    return false
  }
  let { syntax } = context
  let callee = syntax.unwrapExpression(value.callee)
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.property.name !== 'resolve'
  ) {
    return false
  }
  let object = syntax.unwrapExpression(callee.object)
  return object.type === 'Identifier' && object.name === 'Promise'
}

/**
 * Lists the initializer of a returned local, or of the root of a returned
 * member chain, and its writes in the same function (catalog 2.6, 4.14). Writes
 * outside the runtime tree, such as in a decorator, are never mutated and are
 * left out.
 *
 * @param value - Returned expression, through wrappers.
 * @param context - Mutator context of the file.
 * @returns The initializer and the writes.
 */
function getLocalRanges(value: Node, context: MutatorContext): Node[] {
  let binding = getLocalBinding(value, context)
  if (!binding) {
    return []
  }
  let { init } = binding.declaration as VariableDeclarator
  let { syntax } = context
  let enclosing = syntax.getEnclosingFunction(value)
  return [
    ...(init ? [init] : []),
    ...binding.writes.filter(
      write =>
        syntax.isRuntimeNode(write) &&
        syntax.getEnclosingFunction(write) === enclosing,
    ),
  ]
}

/**
 * Finds the binding of a returned local (catalog 2.6): the value is, through
 * wrappers, an identifier or a member chain whose root object is an identifier,
 * bound by a `const`, `let` or `var` declarator of the function that returns
 * it. A name declared outside the runtime tree, such as by a `declare`
 * statement, is not a local.
 *
 * @param value - Returned expression, through wrappers.
 * @param context - Mutator context of the file.
 * @returns The binding, or null.
 */
function getLocalBinding(value: Node, context: MutatorContext): Binding | null {
  let { sourceCode, syntax } = context
  let root = getMemberRoot(value)
  let binding = sourceCode.getBinding(root)
  return (
      binding &&
        localKinds.has(binding.kind) &&
        syntax.isRuntimeNode(binding.declaration) &&
        syntax.getEnclosingFunction(binding.declaration) ===
          syntax.getEnclosingFunction(value)
    ) ?
      binding
    : null
}

/**
 * Lists the extra solitary ranges of a returned value (catalog 2.6): the
 * initializer and the writes of a returned local (see `getLocalRanges`). There
 * are none when a reference of the local other than the returned identifier, or
 * the root of a returned member chain, is a read (see `isRead`), since a test
 * can then kill a mutant in them without checking the returned value, or when a
 * destructuring pattern declares the local, even with one name, since its
 * initializer may give other names their values.
 *
 * @param value - Returned expression, through wrappers.
 * @param context - Mutator context of the file.
 * @returns The initializer and the writes, or none.
 */
function getSolitaryRanges(value: Node, context: MutatorContext): Node[] {
  let binding = getLocalBinding(value, context)
  let root = getMemberRoot(value)
  if (
    binding &&
    ((binding.declaration as VariableDeclarator).id !== binding.identifier ||
      binding.references.some(
        reference => reference !== root && isRead(reference, binding, context),
      ))
  ) {
    return []
  }
  return getLocalRanges(value, context)
}

/**
 * Tells whether a returned expression of a function with a promise kind, whose
 * `Promise` is the global one, is a `Promise.resolve` call, wrappers of the
 * callee and of `Promise` included, with one argument that is the given
 * default, or with none for `undefined`: `undefined` is also the undeclared
 * name or `void` of a literal, `null` the `null` literal, `[]` an empty array
 * literal, and any other default a literal of that value.
 *
 * @param value - Returned expression, through wrappers.
 * @param resolved - Value of the default that the promise resolves with.
 * @param context - Mutator context of the file.
 * @returns Whether the expression is already the default.
 */
function resolvesWith(
  value: Node,
  resolved: unknown,
  context: MutatorContext,
): boolean {
  if (!isPromiseResolveCall(value, context)) {
    return false
  }
  let [argument] = value.arguments
  if (!argument) {
    return resolved === undefined
  }
  return (
    argument.type !== 'SpreadElement' &&
    isResolvedValue(
      context.syntax.unwrapExpression(argument),
      resolved,
      context,
    )
  )
}

/**
 * Tells whether every reference of a returned local other than the returned
 * identifier is the target of an `=` write, through parentheses and TypeScript
 * wrappers, wherever the write is. Every other reference counts as a read, in
 * this function or a nested one: a compound write such as `||=` reads the
 * local, and an update, a destructuring pattern and a loop head are counted
 * too.
 *
 * @param returned - Returned identifier.
 * @param binding - Binding of the local.
 * @param context - Mutator context of the file.
 * @returns Whether other code only assigns the local.
 */
function isOnlyAssigned(
  returned: Node,
  binding: Binding,
  context: MutatorContext,
): boolean {
  let targets = new Set(
    binding.writes.flatMap(write =>
      write.type === 'AssignmentExpression' && write.operator === '=' ?
        [context.syntax.unwrapExpression(write.left)]
      : [],
    ),
  )
  return binding.references.every(
    reference => reference === returned || targets.has(reference),
  )
}

/**
 * Tells whether evaluating an expression has an effect that a `void` function's
 * default would remove: a call, `new`, `await`, assignment, update, `delete`,
 * tagged template or `yield`, also as an element of a sequence or as a call in
 * an optional chain.
 *
 * @param node - Expression, through wrappers.
 * @returns Whether the expression has an effect.
 */
function hasEffect(node: Node): boolean {
  switch (node.type) {
    case 'SequenceExpression':
      return node.expressions.some(hasEffect)
    case 'ChainExpression':
      return node.expression.type === 'CallExpression'
    case 'UnaryExpression':
      return node.operator === 'delete'
    default:
      return effectTypes.has(node.type)
  }
}

/**
 * Finds the skip that comparison-operator's plan gives a constant of a returned
 * comparison, also under `!`, as for condition's constants (catalog 4.7): the
 * type hints prove the comparison always has the value (proven-comparison), or
 * a lower bound of an operand makes every other input impossible
 * (lower-bound).
 *
 * @param target - Returned value, through parentheses.
 * @param value - Constant written in place of the value.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null when the plan gives none.
 */
function getComparisonSkip(
  target: Node,
  value: boolean,
  context: MutatorContext,
): CoreNote | null {
  let { negations, node } = getInnermost(target)
  if (!isComparison(node)) {
    return null
  }
  let truth = value !== (negations % 2 === 1)
  return getComparisonPlan(node, context).skippedConstants.get(truth) ?? null
}

/**
 * Lists the defaults of a function that returns `Promise<T>` without `async`
 * (catalog 4.14): `Promise.resolve` of each value its promise kind resolves
 * with (see `resolvedDefaults`). The value is always replaced, since the
 * settlement and timing of the returned promise are observable, unless it
 * already is that default. A promise is an object without a primitive value, so
 * its value for the no-op callback rule is an empty object: both compare as
 * `NaN` in a comparator.
 *
 * @param kind - Promise kind of the function.
 * @param value - Returned expression, through wrappers.
 * @param context - Mutator context of the file.
 * @returns The defaults in emission order.
 */
function getPromiseDefaults(
  kind: PromiseKind,
  value: Node,
  context: MutatorContext,
): ReturnDefault[] {
  return resolvedDefaults[kind.promise]
    .filter(item => !resolvesWith(value, item.value, context))
    .map(item => ({ text: `Promise.resolve(${item.text})`, value: {} }))
}

/**
 * Tells whether a returned expression is a logging call, also as an optional
 * chain (catalog 4.14, NOISE).
 *
 * @param value - Returned expression, through wrappers.
 * @param context - Mutator context of the file.
 * @returns Whether the value is a logging call.
 */
function isLoggingCall(value: Node, context: MutatorContext): boolean {
  let call = value.type === 'ChainExpression' ? value.expression : value
  return call.type === 'CallExpression' && context.syntax.isLoggingCall(call)
}
