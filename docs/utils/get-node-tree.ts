import { parseSync } from 'oxc-parser'

/**
 * Node of the code, as the node explorer lists it.
 */
interface TreeNode {
  /**
   * Value of an identifier or a literal as written, null for other nodes.
   */
  value: string | null

  /**
   * Condition that tells the node in a mutator, such as
   * `node.callee.property.name === 'setHours'`.
   */
  condition: string

  /**
   * Nesting level: 0 for the expression the visitor gets.
   */
  depth: number

  /**
   * Type of the node, such as `CallExpression`.
   */
  type: string

  /**
   * Property of the parent that holds the node, such as `callee`, or `node` for
   * the expression the visitor gets.
   */
  key: string
}

/**
 * Piece of the code between two node boundaries.
 */
interface TreeSegment {
  /**
   * Indexes of the nodes that hold the piece, outermost first.
   */
  nodes: number[]

  /**
   * Text of the piece.
   */
  text: string
}

/**
 * Node with its path from the expression the visitor gets.
 */
interface PathNode {
  /**
   * Parsed node.
   */
  node: ParsedNode

  /**
   * Path to the node, such as `node.callee.property`.
   */
  path: string
}

/**
 * Parsed node with its range, as `oxc-parser` gives it.
 */
interface ParsedNode {
  [key: string]: unknown
  start: number
  type: string
  end: number
}

/**
 * Parses one expression statement and lists its nodes for the node explorer:
 * the expression first, then its children in source order, depth first. The
 * code is cut at every boundary of a node, so each piece knows the nodes that
 * hold it.
 *
 * @param code - Code of one expression statement, such as `date.setHours(9)`.
 * @returns Nodes in tree order and the pieces of the code.
 * @throws Error - When the code is not one expression statement.
 */
export function getNodeTree(code: string): {
  segments: TreeSegment[]
  nodes: TreeNode[]
} {
  let { program, errors } = parseSync('example.ts', code)
  let [statement] = program.body
  if (
    errors.length > 0 ||
    program.body.length !== 1 ||
    statement?.type !== 'ExpressionStatement'
  ) {
    throw new Error(`Not one expression statement: ${code}`)
  }
  let found: PathNode[] = []
  collectNodes(statement.expression as ParsedNode, 'node', found)
  let boundaries = [
    ...new Set([
      ...found.flatMap(({ node }) => [node.start, node.end]),
      code.length,
      0,
    ]),
  ].toSorted((a, b) => a - b)
  return {
    segments: boundaries.slice(0, -1).map((start, index) => {
      let end = boundaries[index + 1]!
      return {
        nodes: found
          .map(({ node }, nodeIndex) => ({ ...node, nodeIndex }))
          .filter(node => node.start <= start && node.end >= end)
          .map(({ nodeIndex }) => nodeIndex),
        text: code.slice(start, end),
      }
    }),
    nodes: found.map(({ node, path }) => {
      let value = getValue(node)
      return {
        key: path.slice(path.lastIndexOf('.') + 1),
        condition: getCondition(node, path, value),
        depth: path.split('.').length - 1,
        type: node.type,
        value,
      }
    }),
  }
}

/**
 * Adds a node and then its children, in source order, to the list. An element
 * of an array property gets its index in the path, such as `arguments[0]`.
 *
 * @param node - Node to add.
 * @param path - Path to the node.
 * @param found - List the nodes are added to.
 */
function collectNodes(node: ParsedNode, path: string, found: PathNode[]): void {
  found.push({ node, path })
  let children: PathNode[] = []
  for (let [key, value] of Object.entries(node)) {
    if (Array.isArray(value)) {
      for (let [index, item] of value.entries()) {
        if (isNode(item)) {
          children.push({ path: `${path}.${key}[${index}]`, node: item })
        }
      }
    } else if (isNode(value)) {
      children.push({ path: `${path}.${key}`, node: value })
    }
  }
  let ordered = children.toSorted((a, b) => a.node.start - b.node.start)
  for (let child of ordered) {
    collectNodes(child.node, child.path, found)
  }
}

/**
 * Writes the condition that tells a node in a mutator: its name for an
 * identifier, its value for a literal and its type for other nodes.
 *
 * @param node - Parsed node.
 * @param path - Path to the node.
 * @param value - Value of the node as written, if it has one.
 * @returns Condition, such as `node.callee.type === 'MemberExpression'`.
 */
function getCondition(
  node: ParsedNode,
  path: string,
  value: string | null,
): string {
  if (node.type === 'Identifier') {
    return `${path}.name === '${value}'`
  }
  if (node.type === 'Literal') {
    return `${path}.value === ${value}`
  }
  return `${path}.type === '${node.type}'`
}

/**
 * Reads the value of an identifier or a literal as written.
 *
 * @param node - Parsed node.
 * @returns Name of an identifier, raw text of a literal, or null.
 */
function getValue(node: ParsedNode): string | null {
  if (node.type === 'Identifier' && typeof node['name'] === 'string') {
    return node['name']
  }
  if (node.type === 'Literal' && typeof node['raw'] === 'string') {
    return node['raw']
  }
  return null
}

/**
 * Tells whether a value is a parsed node.
 *
 * @param value - Property value of a node.
 * @returns Whether the value has a type and a range.
 */
function isNode(value: unknown): value is ParsedNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ParsedNode).type === 'string' &&
    typeof (value as ParsedNode).start === 'number'
  )
}
