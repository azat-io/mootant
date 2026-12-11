import type { Node } from 'oxc-parser'

import type { TemplateExpression } from '../../types/source/template-expression'
import type { TemplateCompilers } from '../../types/source/template-compilers'
import type { SkippedCandidate } from '../../types/mutant/skipped-candidate'
import type { MutantCandidate } from '../../types/mutant/mutant-candidate'
import type { PresetSettings } from '../../types/config/preset-settings'
import type { ActiveMutator } from '../../types/mutator/active-mutator'
import type { SkippedMutant } from '../../types/mutant/skipped-mutant'
import type { ScopeAnalysis } from '../../types/syntax/scope-analysis'
import type { LoggingCall } from '../../types/syntax/logging-call'
import type { FileMutants } from '../../types/mutant/file-mutants'
import type { SkipRuleId } from '../../types/mutant/skip-rule-id'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { IgnoreRule } from '../../types/mutant/ignore-rule'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { TreeIndex } from '../../types/syntax/tree-index'
import type { TextEdit } from '../../types/source/text-edit'
import type { CoreNote } from '../../types/mutant/core-note'
import type { Mutant } from '../../types/mutant/mutant'

import { createSyntacticTypeProvider } from '../hints/create-syntactic-type-provider'
import { parseComponentTemplate } from '../parser/parse-component-template'
import { parseIgnoreDirectives } from '../ignore/parse-ignore-directives'
import { getComponentFramework } from '../parser/get-component-framework'
import { createSyntaxHelpers } from '../syntax/create-syntax-helpers'
import { getTemplateLanguage } from '../parser/get-template-language'
import { createIgnoreRules } from '../ignore/create-ignore-rules'
import { deduplicateCandidates } from './deduplicate-candidates'
import { findLoggingCalls } from '../syntax/find-logging-calls'
import { getSourcePosition } from '../text/get-source-position'
import { assignMutantIds } from '../identity/assign-mutant-ids'
import { createSourceCode } from '../text/create-source-code'
import { getSourceBlocks } from '../parser/get-source-blocks'
import { getSharedScopes } from '../parser/get-shared-scopes'
import { createTypeHints } from '../hints/create-type-hints'
import { findIgnoreRule } from '../ignore/find-ignore-rule'
import { applySolitaryRule } from './apply-solitary-rule'
import { collectCandidates } from './collect-candidates'
import { compareCandidates } from './compare-candidates'
import { getMutantRegions } from './get-mutant-regions'
import { isLogMessage } from '../syntax/is-log-message'
import { analyzeScopes } from '../hints/analyze-scopes'
import { getMutantSite } from './get-mutant-site'
import { parseFile } from '../parser/parse-file'
import { skipRules } from '../skips/skip-rules'
import { indexTree } from '../tree/index-tree'
import { pickFocus } from './pick-focus'
import { pickHost } from './pick-host'

/**
 * One file to generate mutants for, with the mutators of the run.
 */
interface GenerateFileInput {
  /**
   * Every registered mutator id, active or not, for checking the ids that
   * ignore directives list.
   */
  knownMutatorIds: ReadonlySet<string>

  /**
   * Resolved settings of the preset.
   */
  settings: Readonly<PresetSettings>

  /**
   * Active mutators in canonical order.
   */
  mutators: readonly ActiveMutator[]

  /**
   * Compilers that read the templates of Svelte and Vue components; omitted
   * when templates are not mutated.
   */
  compilers?: TemplateCompilers

  /**
   * Whether the candidates that were considered and not emitted are listed;
   * false when omitted.
   */
  skipped?: boolean

  /**
   * Whether every mutant gets the digest of its region, which the verdict cache
   * keys incremental reuse by; false when omitted.
   */
  regions?: boolean

  /**
   * Text of the file as read from disk.
   */
  source: string

  /**
   * Display path of the file, also hashed into mutant ids.
   */
  file: string
}

/**
 * Program of a file that parsed, with what its mutators need.
 */
interface PreparedProgram {
  /**
   * Code of a template in source order, or null for a script.
   */
  expressions: readonly TemplateExpression[] | null

  /**
   * Nodes of a template that are never replaced, or null for a script.
   */
  hosts: ReadonlySet<Node> | null

  /**
   * Arrow functions whose result nothing reads: the event handlers of a
   * template.
   */
  handlers: ReadonlySet<Node>

  /**
   * Logging calls of the program, whose message mutants are skipped.
   */
  loggingCalls: LoggingCall[]

  /**
   * Warnings about the ignore directives of the program.
   */
  diagnostics: Diagnostic[]

  /**
   * Scope analysis of the program.
   */
  scopes: ScopeAnalysis

  /**
   * Ignore rules of the directives in the program.
   */
  rules: IgnoreRule[]

  /**
   * Tree, comments and line starts of the program as it parsed.
   */
  parsed: ParsedFile

  /**
   * Runtime tree of the program.
   */
  tree: TreeIndex
}

/**
 * Candidates of a file at the end of the pipeline, with what dropped the
 * others.
 */
interface Selection {
  /**
   * Candidates deduplication dropped, with the kept candidate each duplicates.
   */
  duplicates: ReadonlyMap<MutantCandidate, MutantCandidate>

  /**
   * Coarse candidates the solitary rule dropped, with the finer candidate that
   * dropped each.
   */
  solitary: ReadonlyMap<MutantCandidate, MutantCandidate>

  /**
   * Id of every candidate.
   */
  ids: ReadonlyMap<MutantCandidate, string>

  /**
   * Replacements the mutators and the collection did not accept.
   */
  collected: readonly SkippedCandidate[]

  /**
   * Candidates that become mutants, in canonical order.
   */
  kept: readonly MutantCandidate[]
}

/**
 * Programs of a file that parsed, with the parse errors of the others and the
 * template warning.
 */
interface FilePrograms {
  /**
   * Warning of a template that does not parse.
   */
  templateDiagnostics: Diagnostic[]

  /**
   * Parse errors of the file or of its script blocks.
   */
  parseDiagnostics: Diagnostic[]

  /**
   * Programs that parsed: the file or its script blocks in source order, then
   * the template.
   */
  programs: PreparedProgram[]
}

/**
 * Generates the mutants of one file. A JavaScript or TypeScript file is one
 * program; each script block of a Vue, Svelte or Astro component is its own
 * program with its own tree, scopes, hints and ignore directives, except that a
 * `mootant-ignore-file` directive in any block covers every block. With the
 * compiler of its framework and the `templates` setting on, the template of a
 * Svelte or Vue component is one more program, whose expressions are mutated
 * only as expressions. The syntax helpers of a program know the scopes whose
 * names code outside them may read and write (see `getSharedScopes`). A block
 * that fails to parse is reported and the other blocks are still mutated; a
 * template that does not parse gets a warning, and when only oxc rejects its
 * expressions, its HTML comments still hold ignore directives. Ignore
 * directives are read first, so mutators know which mutants will run; then the
 * mutators collect candidates, no-ops are dropped, those that can only change
 * the text of a logging call are skipped (see `isLogMessage`), the candidates
 * of every block are sorted together and every candidate gets its id before the
 * solitary rule drops coarse ones, unless the `coarseMutants` setting is on,
 * and deduplication drops duplicate ones. Kept candidates become pending
 * mutants, or ignored ones with the reason and comment of their ignore rule,
 * and on request each gets the digest of its region for the verdict cache (see
 * `getMutantRegions`). On request, the candidates that a mutator, the
 * collection, the solitary rule or deduplication did not keep are listed as
 * skipped, in canonical order, except no-ops; they never change the mutants or
 * their ids. Depends only on its input.
 *
 * @param input - File, text, active mutators, preset settings, known mutator
 *   ids and the template compilers.
 * @returns Mutants in canonical order, skipped candidates and the problems of
 *   the file, without its absolute path, which the caller knows.
 */
export function generateFileMutants(
  input: GenerateFileInput,
): Omit<FileMutants, 'absolute'> {
  let { source, file } = input
  let { templateDiagnostics, parseDiagnostics, programs } =
    prepareFilePrograms(input)
  if (programs.length === 0 && parseDiagnostics.length > 0) {
    return {
      diagnostics: [...parseDiagnostics, ...templateDiagnostics],
      parsed: false,
      skipped: [],
      mutants: [],
      source,
      file,
    }
  }

  let collection = collectFileCandidates(input, programs)
  let diagnostics = [
    ...parseDiagnostics,
    ...templateDiagnostics,
    ...collection.diagnostics,
  ]
  let candidates = collection.candidates
    .filter(candidate => changesText(candidate, source))
    .toSorted(compareCandidates)
  let ids = assignMutantIds(candidates, file, source)
  let solitary =
    input.settings.coarseMutants ? null : applySolitaryRule(candidates)
  let deduplication = deduplicateCandidates(
    solitary?.kept ?? candidates,
    source,
  )
  let { kept } = deduplication
  let mutants = kept.map(candidate =>
    createMutant(candidate, ids.get(candidate)!, file),
  )
  let [script] = programs

  return {
    skipped:
      input.skipped ?
        listSkipped(
          {
            collected: collection.skipped.filter(candidate =>
              changesText(candidate, source),
            ),
            solitary: solitary?.dropped ?? new Map(),
            duplicates: deduplication.duplicates,
            kept,
            ids,
          },
          file,
        )
      : [],
    ...(input.regions && {
      regions: getMutantRegions({
        program:
          getComponentFramework(file) === null ?
            {
              program: script!.parsed.program,
              scopes: script!.scopes,
              tree: script!.tree,
            }
          : null,
        mutants,
        source,
      }),
    }),
    parsed: true,
    diagnostics,
    mutants,
    source,
    file,
  }
}

/**
 * Lists the candidates of a file that are not mutants: the replacements the
 * collection did not accept, the coarse candidates of the solitary rule and the
 * duplicates. A dropped candidate names the candidate that dropped it, with its
 * id when that candidate is a mutant, where that candidate is placed (see
 * `getMutantSite`).
 *
 * @param selection - Kept candidates, their ids and what dropped the others.
 * @param file - Display path of the file.
 * @returns Skipped mutants in canonical order.
 */
function listSkipped(selection: Selection, file: string): SkippedMutant[] {
  let { duplicates, collected, solitary, kept, ids } = selection
  let listed = new Set(kept)
  let dropped: SkippedCandidate[] = []

  /**
   * Builds the skipped candidate of a candidate that a later step dropped.
   *
   * @param candidate - Candidate that the solitary rule or deduplication
   *   dropped.
   * @param justifier - Candidate that made it redundant.
   * @param note - Rule and reason of the skip.
   * @returns Candidate with its range and text, the rule and the candidate that
   *   dropped it.
   */
  function createDropped(
    candidate: MutantCandidate,
    justifier: MutantCandidate,
    note: Pick<CoreNote, 'reason' | 'rule'>,
  ): SkippedCandidate {
    return {
      by: {
        id: listed.has(justifier) ? ids.get(justifier)! : null,
        mutator: justifier.registered.id,
        start: getMutantSite(justifier),
      },
      registered: candidate.registered,
      emission: candidate.emission,
      start: candidate.start,
      text: candidate.text,
      kind: candidate.kind,
      end: candidate.end,
      ...skipRules[note.rule],
      ...pickFocus(candidate),
      ...note,
    }
  }

  for (let [candidate, inner] of solitary) {
    dropped.push(
      createDropped(candidate, inner, {
        reason: `a finer ${inner.registered.id} mutant lies inside the code it removes, and killing that mutant needs a test that observes this code`,
        rule: 'solitary',
      }),
    )
  }
  for (let [candidate, first] of duplicates) {
    dropped.push(
      createDropped(candidate, first, {
        reason: `it produces the same mutated file as an earlier ${first.registered.id} mutant`,
        rule: 'duplicate',
      }),
    )
  }

  return [...collected, ...dropped]
    .toSorted(compareCandidates)
    .map(candidate => ({
      mutator: candidate.registered.id,
      heuristic: candidate.heuristic,
      category: candidate.category,
      replacement: candidate.text,
      reason: candidate.reason,
      start: candidate.start,
      rule: candidate.rule,
      kind: candidate.kind,
      end: candidate.end,
      by: candidate.by,
      ...pickFocus(candidate),
      file,
    }))
}

/**
 * Runs the active mutators over one program.
 *
 * @param input - File, active mutators and preset settings of the run.
 * @param program - Program with its tree and scopes.
 * @param rules - Ignore rules that cover the program.
 * @returns Candidates of the program and the errors of failing mutators.
 */
function collectProgramCandidates(
  input: GenerateFileInput,
  program: PreparedProgram,
  rules: readonly IgnoreRule[],
): ReturnType<typeof collectCandidates> {
  let { settings, mutators } = input
  let { handlers, parsed, scopes, tree } = program
  let activeIds = new Set(mutators.map(active => active.id))
  return collectCandidates({
    services: {
      syntax: createSyntaxHelpers(tree, scopes, {
        sharedScopes: getSharedScopes(
          input.file,
          parsed.program,
          program.expressions,
        ),
        loggingCalls: program.loggingCalls,
        loggers: settings.loggers,
        fileText: input.source,
        discarded: handlers,
      }),
      isActive(id: string, node: Node): boolean {
        return (
          activeIds.has(id) &&
          findIgnoreRule(rules, {
            line: getSourcePosition(parsed.lineStarts, node.start).line,
            start: node.start,
            mutator: id,
          }) === null
        )
      },
      hints: createTypeHints(createSyntacticTypeProvider(parsed, tree, scopes)),
      isEnabled(id: string): boolean {
        return activeIds.has(id)
      },
      sourceCode: createSourceCode(parsed, tree, scopes),
      settings,
    },
    expressions: program.expressions,
    skipped: input.skipped ?? false,
    hosts: program.hosts,
    mutators,
    parsed,
    rules,
    tree,
  })
}

/**
 * Runs the mutators over every program with its own ignore rules plus the file
 * rules of the others. A candidate that can only change the text of a logging
 * call becomes a skipped candidate (see `isLogMessage`).
 *
 * @param input - File, active mutators and preset settings of the run.
 * @param programs - Programs of the file that parsed.
 * @returns Candidates in program and emission order, skipped candidates, and
 *   the mutator errors and directive warnings of each program in program
 *   order.
 */
function collectFileCandidates(
  input: GenerateFileInput,
  programs: readonly PreparedProgram[],
): ReturnType<typeof collectCandidates> {
  let fileRules = programs.flatMap(program =>
    program.rules.filter(rule => rule.kind === 'file'),
  )
  let diagnostics: Diagnostic[] = []
  let candidates: MutantCandidate[] = []
  let skipped: SkippedCandidate[] = []
  for (let program of programs) {
    let rules = [...new Set([...program.rules, ...fileRules])].toSorted(
      (left, right) => left.order - right.order,
    )
    let collection = collectProgramCandidates(input, program, rules)
    diagnostics.push(...collection.diagnostics, ...program.diagnostics)
    skipped.push(...collection.skipped)
    for (let candidate of collection.candidates) {
      if (
        isLogMessage(
          program.loggingCalls,
          candidate,
          candidate.kind === 'block',
        )
      ) {
        skipped.push(createLogMessageSkip(candidate))
      } else {
        candidates.push(candidate)
      }
    }
  }
  return { diagnostics, candidates, skipped }
}

/**
 * Parses the whole text of a JavaScript or TypeScript file, or each script
 * block of a component, and, with the compiler of its framework and the
 * `templates` setting on, the template of a Svelte or Vue component.
 *
 * @param input - File, text, preset settings, known mutator ids and the
 *   template compilers.
 * @returns Programs that parsed, with the parse errors of the others and the
 *   warning of a template that does not parse.
 */
function prepareFilePrograms(input: GenerateFileInput): FilePrograms {
  let { source, file } = input
  let templateDiagnostics: Diagnostic[] = []
  let parseDiagnostics: Diagnostic[] = []
  let programs: PreparedProgram[] = []
  let blocks = getSourceBlocks(file, source)
  for (let block of blocks) {
    let outcome = parseFile(file, block.text, block)
    if (outcome.kind === 'failed') {
      parseDiagnostics.push(...outcome.diagnostics)
    } else {
      programs.push(prepareProgram(outcome.parsed, input))
    }
  }
  if (input.compilers && input.settings.templates) {
    let template = parseComponentTemplate(input.compilers, {
      lang: getTemplateLanguage(blocks),
      source,
      file,
    })
    if (template.kind === 'parsed') {
      programs.push(prepareProgram(template.parsed, input, template))
    }
    if (template.kind !== 'empty' && template.diagnostic) {
      templateDiagnostics.push(template.diagnostic)
    }
  }
  return { templateDiagnostics, parseDiagnostics, programs }
}

/**
 * Builds what the mutators of one program need besides the ignore rules of the
 * other programs: its tree, with the logger names of the settings, logging
 * calls, scopes and own ignore rules.
 *
 * @param parsed - Program that parsed.
 * @param input - File input with every registered mutator id and the settings.
 * @param template - Code of a template, the nodes of it that are never replaced
 *   and its event handlers, or omitted for a script.
 * @returns The program with its tree, scopes, rules and directive warnings.
 */
function prepareProgram(
  parsed: ParsedFile,
  input: Pick<GenerateFileInput, 'knownMutatorIds' | 'settings'>,
  template?: Pick<PreparedProgram, 'expressions' | 'handlers' | 'hosts'>,
): PreparedProgram {
  let directiveParse = parseIgnoreDirectives(parsed, input.knownMutatorIds)
  let ruleCreation = createIgnoreRules(
    parsed,
    directiveParse.directives,
    template ? 'template' : 'script',
  )
  let tree = indexTree(parsed.program, input.settings.loggers)
  let scopes = analyzeScopes(parsed.program)
  return {
    diagnostics: [...directiveParse.diagnostics, ...ruleCreation.diagnostics],
    loggingCalls: findLoggingCalls(tree, scopes, input.settings.loggers),
    expressions: template?.expressions ?? null,
    handlers: template?.handlers ?? new Set(),
    hosts: template?.hosts ?? null,
    rules: ruleCreation.rules,
    scopes,
    parsed,
    tree,
  }
}

/**
 * Builds the skip of a candidate that can only change the text a logging call
 * writes (see `isLogMessage`).
 *
 * @param candidate - Literal text of a logging call, or the removal of its
 *   statement.
 * @returns Skipped candidate with the `log-message` rule.
 */
function createLogMessageSkip(candidate: MutantCandidate): SkippedCandidate {
  let rule: SkipRuleId = 'log-message'
  return {
    reason:
      candidate.kind === 'block' ?
        'it only removes a log message'
      : 'it only changes the text of a log message',
    registered: candidate.registered,
    ...skipRules[rule],
    emission: candidate.emission,
    start: candidate.start,
    text: candidate.text,
    kind: candidate.kind,
    end: candidate.end,
    rule,
    ...pickFocus(candidate),
    by: null,
  }
}

/**
 * Turns a kept candidate into a mutant with its status.
 *
 * @param candidate - Candidate that survived the solitary rule and
 *   deduplication.
 * @param id - Id assigned to the candidate.
 * @param file - Display path of the file.
 * @returns Pending mutant, or an ignored one with the reason and comment of the
 *   rule that covers it.
 */
function createMutant(
  candidate: MutantCandidate,
  id: string,
  file: string,
): Mutant {
  let rule = candidate.ignoreRule
  return {
    ignoredBy: rule === null ? null : rule.source,
    status: rule === null ? 'Pending' : 'Ignored',
    reason: rule === null ? null : rule.reason,
    mutator: candidate.registered.id,
    replacement: candidate.text,
    scope: candidate.scope,
    start: candidate.start,
    ...pickHost(candidate),
    end: candidate.end,
    file,
    id,
  }
}

/**
 * Tells whether a candidate changes the text it replaces; one that does not is
 * a no-op.
 *
 * @param edit - Range of the candidate and the text written in its place.
 * @param source - Text of the file.
 * @returns Whether the text of the candidate differs from the text it replaces.
 */
function changesText(edit: TextEdit, source: string): boolean {
  return edit.text !== source.slice(edit.start, edit.end)
}
