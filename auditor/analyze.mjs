import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const filters = new Set([
  'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'containedBy',
  'overlaps', 'filter', 'not', 'order', 'textSearch', 'rangeGt', 'rangeGte', 'rangeLt', 'rangeLte', 'rangeAdjacent',
]);
const writes = new Set(['insert', 'update', 'upsert', 'match']);
const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const string = node => node && ts.isStringLiteralLike(node) ? node.text : undefined;
const unwrap = node => {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node))) {
    node = node.expression;
  }
  return node;
};
const name = node => node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : undefined;

function readSelection(value) {
  // Parse common PostgREST projections. Unsupported syntax is reported as unresolved.
  const tokens = value.replaceAll(/\s/g, '').split(/([(),])/).filter(Boolean);
  let at = 0;
  function list(nested) {
    const fields = [];
    while (at < tokens.length) {
      const token = tokens[at++];
      if (token === ',' || token === '(' || token === ')') throw new Error('invalid list');
      const field = token.split(/(?<!:):(?!:)/).at(-1).split('::')[0];
      const [column, ...hints] = field.split('!');
      if (column !== '*' && !identifier.test(column)) throw new Error('unsupported field');
      if (tokens[at] === '(') {
        at++;
        fields.push({ column, hints: hints.filter(hint => hint !== 'inner' && hint !== 'left'), nested: list(true) });
      } else {
        fields.push({ column });
      }
      if (nested && tokens[at] === ')') {
        at++;
        return fields;
      }
      if (at === tokens.length && !nested) return fields;
      if (tokens[at++] !== ',') throw new Error('invalid separator');
    }
    throw new Error('incomplete selection');
  }
  return list(false);
}

function connectionType(receiver, checker) {
  const type = checker.typeToString(checker.getTypeAtLocation(receiver));
  if (/\b(?:SupabaseClient|PostgrestClient)\b/.test(type)) return 'database';
  if (/\bSupabaseStorageClient\b|\bStorageClient\b/.test(type)) return 'storage';
  // Keep identifying the repository's clients when an inferred server helper is typed as any.
  if (ts.isIdentifier(receiver) && /^(supabase|admin|supabaseAdmin)$/.test(receiver.text)) return 'database';
  if (ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'storage') return 'storage';
}

export function analyze(snapshot, root) {
  if (snapshot?.format_version !== 1 || snapshot.schema !== 'public' || !Array.isArray(snapshot.relations)) {
    throw new Error('Expected a version 1 public-schema snapshot.');
  }
  const relations = new Map(snapshot.relations.map(relation => [relation.name, relation]));
  const sources = ts.sys.readDirectory(root, ['.ts', '.tsx'], ['**/node_modules/**'],
    ['app/**/*', 'components/**/*', 'lib/**/*']).sort();
  if (!sources.length) throw new Error('No application TypeScript files were found.');
  const configFile = ts.findConfigFile(root, ts.sys.fileExists);
  const config = configFile ? ts.readConfigFile(configFile, ts.sys.readFile).config : {};
  const options = ts.parseJsonConfigFileContent(config, ts.sys, root).options;
  const program = ts.createProgram(sources, options);
  const checker = program.getTypeChecker();
  for (const source of sources) {
    if (program.getSyntacticDiagnostics(program.getSourceFile(source)).length) {
      throw new Error(`Cannot parse ${path.relative(root, source)}.`);
    }
  }
  const findings = [];
  let queries = 0;
  function report(node, status, kind, object, detail) {
    const source = node.getSourceFile();
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    findings.push({ status, kind, object, file: path.relative(root, source.fileName), line, detail });
  }
  function col(relation, field, node) {
    if (field === '*') return;
    if (!field || !identifier.test(field)) {
      report(node, 'unresolved', 'column', relation.name, 'Dynamic or unsupported column expression.');
    } else if (!relation.columns.some(column => column.name === field)) {
      report(node, 'mismatch', 'missing_column', `${relation.name}.${field}`, 'Column absent in snapshot.');
    }
  }
  function selection(relation, fields, node) {
    for (const field of fields) {
      if (!field.nested) {
        col(relation, field.column, node);
        continue;
      }
      const target = relations.get(field.column);
      const relationships = (from, to) => from.constraints.filter(constraint =>
        constraint.type === 'f' && constraint.references_schema === 'public' && constraint.references_table === to.name &&
        (!field.hints.length || field.hints.includes(constraint.name) || constraint.columns.some(key => field.hints.includes(key))));
      if (!target || !(relationships(relation, target).length || relationships(target, relation).length)) {
        report(node, 'unresolved', 'relationship', `${relation.name}.${field.column}`,
          'No matching direct public foreign key; a view, junction table or computed relationship may supply it.');
        continue;
      }
      if (relationships(relation, target).length + relationships(target, relation).length > 1) {
        report(node, 'unresolved', 'relationship', `${relation.name}.${field.column}`, 'Multiple foreign keys match.');
      }
      selection(target, field.nested, node);
    }
  }
  function record(relation, expression, node) {
    const input = unwrap(expression);
    if (input && ts.isArrayLiteralExpression(input)) {
      for (const item of input.elements) record(relation, item, node);
    } else if (input && ts.isObjectLiteralExpression(input)) {
      for (const member of input.properties) col(relation, name(member.name), node);
    } else {
      report(node, 'unresolved', 'payload', relation.name, 'Payload keys are dynamic.');
    }
  }
  function operation(relation, node, method) {
    const [first, second] = node.arguments;
    if (method === 'select' && first) {
      const projection = string(first);
      let fields;
      try {
        if (projection) fields = readSelection(projection);
      } catch {
        // Unrecognized grammar is handled below.
      }
      if (fields) selection(relation, fields, node);
      else report(node, 'unresolved', 'projection', relation.name, 'Projection is dynamic or uses unsupported syntax.');
    }
    if (filters.has(method)) {
      if (method === 'order' && second) {
        const options = unwrap(second);
        if (!ts.isObjectLiteralExpression(options) || options.properties.some(p =>
          !p.name || ['referencedTable', 'foreignTable'].includes(name(p.name)))) {
          report(node, 'unresolved', 'order', relation.name, 'Scope of order column may be an embedded table.');
          return;
        }
      }
      col(relation, string(first), node);
    }
    if (['or', 'and'].includes(method)) {
      report(node, 'unresolved', 'filter', relation.name, 'Compound filter requires review.');
    }
    if (writes.has(method)) record(relation, first, node);
    if (method === 'upsert' && second) {
      const options = unwrap(second);
      const conflict = ts.isObjectLiteralExpression(options) && options.properties.find(p => name(p.name) === 'onConflict');
      if (conflict) {
        const columns = ts.isPropertyAssignment(conflict) && string(conflict.initializer)?.split(',').map(s => s.trim());
        if (!columns || columns.some(column => !identifier.test(column))) {
          report(node, 'unresolved', 'on_conflict', relation.name, 'Conflict target is dynamic or unsupported.');
        } else {
          const expected = [...columns].sort().join(',');
          const match = relation.indexes.some(index => index.unique && index.valid && index.immediate &&
            !index.partial && !index.key_columns.includes(null) && [...index.key_columns].sort().join(',') === expected);
          if (!match) report(node, 'mismatch', 'missing_conflict_index', relation.name,
            `No usable unique index for ${columns.join(', ')}.`);
        }
      } else if (!ts.isObjectLiteralExpression(options) || options.properties.some(p => !p.name)) {
        report(node, 'unresolved', 'on_conflict', relation.name, 'Upsert options are dynamic.');
      }
    }
  }
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { expression: receiver, name: method } = node.expression;
      const type = ['from', 'channel', 'rpc'].includes(method.text) && connectionType(receiver, checker);
      if (type && method.text === 'from') {
        const table = string(node.arguments[0]);
        if (type === 'storage') {
          report(node, 'unresolved', 'storage', table ?? '(dynamic)', 'Bucket metadata is outside the snapshot.');
        } else {
          queries++;
          const relation = relations.get(table);
          if (ts.isCallExpression(receiver) && ts.isPropertyAccessExpression(receiver.expression) &&
              receiver.expression.name.text === 'schema' && string(receiver.arguments[0]) !== 'public') {
            report(node, 'unresolved', 'schema', table ?? '(dynamic)', 'Explicit schema is outside the snapshot.');
          } else if (relation) {
            let link = node;
            while (ts.isPropertyAccessExpression(link.parent) && ts.isCallExpression(link.parent.parent) &&
                   link.parent.parent.expression === link.parent) {
              const chain = link.parent;
              link = chain.parent;
              operation(relation, link, chain.name.text);
            }
            if (ts.isVariableDeclaration(link.parent)) {
              report(node, 'unresolved', 'query_chain', table, 'Later operations on the stored builder require review.');
            }
          } else {
            report(node, table ? 'mismatch' : 'unresolved', table ? 'missing_relation' : 'relation',
              table ?? '(dynamic)', table ? 'Relation absent in snapshot.' : 'Relation name is dynamic.');
          }
        }
      }
      if (method.text === 'on' && string(node.arguments[0]) === 'postgres_changes') {
        const filter = unwrap(node.arguments[1]);
        const prop = key => {
          const entry = filter && ts.isObjectLiteralExpression(filter) &&
            filter.properties.find(member => name(member.name) === key);
          return entry && ts.isPropertyAssignment(entry) ? string(entry.initializer) : undefined;
        };
        const table = prop('table');
        const schema = prop('schema');
        const relation = relations.get(table);
        if (!table || schema !== 'public') {
          report(node, 'unresolved', 'realtime', table ?? '(dynamic)', 'Subscription scope is dynamic or outside public.');
        } else if (!relation) {
          report(node, 'mismatch', 'missing_relation', table, 'Realtime table absent in snapshot.');
        } else if (!relation.publications?.includes('supabase_realtime')) {
          report(node, 'unresolved', 'realtime_publication', table,
            'Table is outside supabase_realtime; verify the publication configured on the server.');
        }
      }
      if (type === 'database' && method.text === 'rpc') {
        report(node, 'unresolved', method.text, string(node.arguments[0]) ?? '(dynamic)',
          'Dynamic channel or RPC contracts require review.');
      }
    }
    ts.forEachChild(node, visit);
  }
  for (const source of sources) visit(program.getSourceFile(source));
  return { snapshot_captured_at: snapshot.captured_at, files: sources.length, database_queries: queries, findings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , source, project = '.'] = process.argv;
    if (!source) throw new Error('Usage: node auditor/analyze.mjs <snapshot.json | -> [project directory]');
    const result = analyze(JSON.parse(fs.readFileSync(source === '-' ? 0 : source, 'utf8')), path.resolve(project));
    console.log(JSON.stringify(result, null, 2));
    if (result.findings.some(item => item.status === 'mismatch')) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
