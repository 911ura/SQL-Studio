/**
 * Deterministic MongoDB Query Language (MQL) -> SQLite SQL transpiler.
 * Allows running MongoDB collection queries directly against SQLite tables
 * while reporting educational translation notes.
 */

export interface MongoTranspileOutput {
  sql: string;
  notes: string[];
}

export function transpileMongoToSqlite(rawInput: string): MongoTranspileOutput {
  const notes: string[] = [];
  // Strip single-line // or -- comments and trailing semicolons
  const cleaned = rawInput
    .replace(/\/\/[^\n]*/g, '')
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();

  if (!cleaned) {
    return { sql: '', notes };
  }

  // Split multiple statements carefully (ignoring semicolons inside quotes/braces)
  const statements = splitStatements(cleaned);
  const translatedStatements: string[] = [];

  for (const stmt of statements) {
    const s = stmt.trim().replace(/;+$/, '').trim();
    if (!s) continue;

    // 1. show collections / db.getCollectionNames()
    if (/^show\s+collections$/i.test(s) || /^db\.getCollectionNames\s*\(\s*\)$/i.test(s)) {
      translatedStatements.push(
        "SELECT name AS collection_name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      );
      notes.push('show collections (MongoDB) → запрос списка таблиц из sqlite_master.');
      continue;
    }

    // 2. Match db.<collection>.<method>(...) + optional chains .sort(...) .limit(...) .skip(...) .count()
    const dbMatch = s.match(/^db\.([a-zA-Z_][a-zA-Z0-9_]*)\.([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([\s\S]*)$/);
    if (!dbMatch) {
      // If user typed raw SQL while in MongoDB mode, pass through gently with a note
      translatedStatements.push(s);
      continue;
    }

    const collection = dbMatch[1];
    const method = dbMatch[2];
    const rest = dbMatch[3];
    const parsedCall = extractBalancedArgs(`(${rest}`);
    if (!parsedCall) {
      translatedStatements.push(s);
      continue;
    }

    const args = splitTopLevelArgs(parsedCall.inner);
    const tailChain = parsedCall.tail.trim();

    if (method === 'find' || method === 'findOne') {
      const filterObj = args[0] ? parseJsObject(args[0]) : {};
      const projObj = args[1] ? parseJsObject(args[1]) : null;
      const whereSql = buildWhereClause(filterObj);
      const selectCols = buildProjection(projObj);

      let orderClause = '';
      let limitVal: number | null = method === 'findOne' ? 1 : null;
      let offsetVal: number | null = null;
      let isCount = false;

      const chains = parseMethodChains(tailChain);
      for (const ch of chains) {
        if (ch.name === 'sort' && ch.args[0]) {
          const sortObj = parseJsObject(ch.args[0]);
          const parts = Object.entries(sortObj).map(
            ([col, dir]) => `"${col}" ${Number(dir) < 0 ? 'DESC' : 'ASC'}`
          );
          if (parts.length) orderClause = ` ORDER BY ${parts.join(', ')}`;
        } else if (ch.name === 'limit' && ch.args[0]) {
          const n = Number(ch.args[0]);
          if (!Number.isNaN(n)) limitVal = n;
        } else if (ch.name === 'skip' && ch.args[0]) {
          const n = Number(ch.args[0]);
          if (!Number.isNaN(n)) offsetVal = n;
        } else if (ch.name === 'count') {
          isCount = true;
        }
      }

      const selectPart = isCount ? 'COUNT(*) AS count' : selectCols;
      let sql = `SELECT ${selectPart} FROM "${collection}"${whereSql}${isCount ? '' : orderClause}`;
      if (!isCount && limitVal !== null) sql += ` LIMIT ${limitVal}`;
      if (!isCount && offsetVal !== null) {
        if (limitVal === null) sql += ` LIMIT -1`;
        sql += ` OFFSET ${offsetVal}`;
      }
      translatedStatements.push(sql);
      notes.push(`db.${collection}.${method}() → ${sql}`);
      continue;
    }

    if (method === 'countDocuments' || method === 'estimatedDocumentCount') {
      const filterObj = args[0] ? parseJsObject(args[0]) : {};
      const whereSql = buildWhereClause(filterObj);
      const sql = `SELECT COUNT(*) AS count FROM "${collection}"${whereSql}`;
      translatedStatements.push(sql);
      notes.push(`db.${collection}.${method}() → COUNT(*) в SQLite.`);
      continue;
    }

    if (method === 'insertOne' && args[0]) {
      const doc = parseJsObject(args[0]);
      const cols = Object.keys(doc);
      if (cols.length) {
        const colList = cols.map((c) => `"${c}"`).join(', ');
        const valList = cols.map((c) => toSqlLiteral(doc[c])).join(', ');
        const sql = `INSERT INTO "${collection}" (${colList}) VALUES (${valList})`;
        translatedStatements.push(sql);
        notes.push(`db.${collection}.insertOne() → INSERT INTO "${collection}"`);
        continue;
      }
    }

    if ((method === 'updateOne' || method === 'updateMany') && args[0] && args[1]) {
      const filterObj = parseJsObject(args[0]);
      const updateDoc = parseJsObject(args[1]);
      const setObj =
        updateDoc.$set && typeof updateDoc.$set === 'object'
          ? (updateDoc.$set as Record<string, unknown>)
          : updateDoc;

      const assignments = Object.entries(setObj)
        .filter(([k]) => !k.startsWith('$'))
        .map(([col, val]) => `"${col}" = ${toSqlLiteral(val)}`);

      if (assignments.length) {
        const whereSql = buildWhereClause(filterObj);
        const sql = `UPDATE "${collection}" SET ${assignments.join(', ')}${whereSql}`;
        translatedStatements.push(sql);
        notes.push(`db.${collection}.${method}() → UPDATE "${collection}" SET ...`);
        continue;
      }
    }

    if ((method === 'deleteOne' || method === 'deleteMany') && args[0]) {
      const filterObj = parseJsObject(args[0]);
      const whereSql = buildWhereClause(filterObj);
      const sql = `DELETE FROM "${collection}"${whereSql}`;
      translatedStatements.push(sql);
      notes.push(`db.${collection}.${method}() → DELETE FROM "${collection}"`);
      continue;
    }

    if (method === 'aggregate' && args[0]) {
      const pipeline = parseJsValue(args[0]);
      if (Array.isArray(pipeline)) {
        const sql = buildAggregateSql(collection, pipeline as Record<string, unknown>[]);
        translatedStatements.push(sql);
        notes.push(`db.${collection}.aggregate([...]) → SELECT ... GROUP BY / ORDER BY / LIMIT.`);
        continue;
      }
    }

    translatedStatements.push(s);
  }

  return {
    sql: translatedStatements.join(';\n') + (translatedStatements.length ? ';' : ''),
    notes,
  };
}

function buildAggregateSql(collection: string, pipeline: Record<string, unknown>[]): string {
  let whereSql = '';
  let groupByCols: string[] = [];
  let selectExprs: string[] = [];
  let orderClause = '';
  let limitClause = '';

  for (const stage of pipeline) {
    if (stage.$match && typeof stage.$match === 'object') {
      whereSql = buildWhereClause(stage.$match as Record<string, unknown>);
    } else if (stage.$group && typeof stage.$group === 'object') {
      const grp = stage.$group as Record<string, unknown>;
      const idVal = grp._id;
      const selectParts: string[] = [];

      if (typeof idVal === 'string' && idVal.startsWith('$')) {
        const col = idVal.slice(1);
        groupByCols = [`"${col}"`];
        selectParts.push(`"${col}" AS "_id"`);
      } else if (idVal && typeof idVal === 'object') {
        const idObj = idVal as Record<string, unknown>;
        for (const [alias, ref] of Object.entries(idObj)) {
          const col = String(ref).replace(/^\$/, '');
          groupByCols.push(`"${col}"`);
          selectParts.push(`"${col}" AS "${alias}"`);
        }
      }

      for (const [alias, expr] of Object.entries(grp)) {
        if (alias === '_id') continue;
        if (expr && typeof expr === 'object') {
          const eObj = expr as Record<string, unknown>;
          if (eObj.$sum !== undefined) {
            if (eObj.$sum === 1) selectParts.push(`COUNT(*) AS "${alias}"`);
            else selectParts.push(`SUM("${String(eObj.$sum).replace(/^\$/, '')}") AS "${alias}"`);
          } else if (eObj.$avg !== undefined) {
            selectParts.push(`ROUND(AVG("${String(eObj.$avg).replace(/^\$/, '')}"), 2) AS "${alias}"`);
          } else if (eObj.$min !== undefined) {
            selectParts.push(`MIN("${String(eObj.$min).replace(/^\$/, '')}") AS "${alias}"`);
          } else if (eObj.$max !== undefined) {
            selectParts.push(`MAX("${String(eObj.$max).replace(/^\$/, '')}") AS "${alias}"`);
          }
        }
      }
      selectExprs = selectParts;
    } else if (stage.$project && typeof stage.$project === 'object') {
      selectExprs = [buildProjection(stage.$project as Record<string, unknown>)];
    } else if (stage.$sort && typeof stage.$sort === 'object') {
      const parts = Object.entries(stage.$sort as Record<string, unknown>).map(
        ([col, dir]) => `"${col}" ${Number(dir) < 0 ? 'DESC' : 'ASC'}`
      );
      if (parts.length) orderClause = ` ORDER BY ${parts.join(', ')}`;
    } else if (stage.$limit !== undefined) {
      const n = Number(stage.$limit);
      if (!Number.isNaN(n)) limitClause = ` LIMIT ${n}`;
    }
  }

  const sel = selectExprs.length ? selectExprs.join(', ') : '*';
  const grpSql = groupByCols.length ? ` GROUP BY ${groupByCols.join(', ')}` : '';
  return `SELECT ${sel} FROM "${collection}"${whereSql}${grpSql}${orderClause}${limitClause}`;
}

function buildProjection(proj: Record<string, unknown> | null): string {
  if (!proj || Object.keys(proj).length === 0) return '*';
  const included = Object.entries(proj)
    .filter(([k, v]) => k !== '_id' && Number(v) === 1)
    .map(([k]) => `"${k}"`);
  return included.length ? included.join(', ') : '*';
}

function buildWhereClause(filter: Record<string, unknown>): string {
  const cond = buildConditionExpr(filter);
  return cond ? ` WHERE ${cond}` : '';
}

function buildConditionExpr(filter: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, val] of Object.entries(filter)) {
    if (key === '$or' && Array.isArray(val)) {
      const subs = val
        .map((sub) => buildConditionExpr(sub as Record<string, unknown>))
        .filter(Boolean);
      if (subs.length) parts.push(`(${subs.join(' OR ')})`);
      continue;
    }
    if (key === '$and' && Array.isArray(val)) {
      const subs = val
        .map((sub) => buildConditionExpr(sub as Record<string, unknown>))
        .filter(Boolean);
      if (subs.length) parts.push(`(${subs.join(' AND ')})`);
      continue;
    }

    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      const ops = val as Record<string, unknown>;
      for (const [op, opVal] of Object.entries(ops)) {
        if (op === '$gt') parts.push(`"${key}" > ${toSqlLiteral(opVal)}`);
        else if (op === '$gte') parts.push(`"${key}" >= ${toSqlLiteral(opVal)}`);
        else if (op === '$lt') parts.push(`"${key}" < ${toSqlLiteral(opVal)}`);
        else if (op === '$lte') parts.push(`"${key}" <= ${toSqlLiteral(opVal)}`);
        else if (op === '$ne') {
          parts.push(opVal === null ? `"${key}" IS NOT NULL` : `"${key}" <> ${toSqlLiteral(opVal)}`);
        } else if (op === '$eq') {
          parts.push(opVal === null ? `"${key}" IS NULL` : `"${key}" = ${toSqlLiteral(opVal)}`);
        } else if (op === '$in' && Array.isArray(opVal)) {
          parts.push(`"${key}" IN (${opVal.map(toSqlLiteral).join(', ')})`);
        } else if (op === '$nin' && Array.isArray(opVal)) {
          parts.push(`"${key}" NOT IN (${opVal.map(toSqlLiteral).join(', ')})`);
        } else if (op === '$regex') {
          parts.push(`"${key}" LIKE '%${String(opVal).replace(/'/g, "''")}%'`);
        }
      }
    } else if (val === null) {
      parts.push(`"${key}" IS NULL`);
    } else {
      parts.push(`"${key}" = ${toSqlLiteral(val)}`);
    }
  }
  return parts.join(' AND ');
}

function toSqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'boolean') return val ? '1' : '0';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function parseJsObject(text: string): Record<string, unknown> {
  const val = parseJsValue(text);
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

function parseJsValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  // Normalize JS object/array literal into valid JSON:
  // 1) single-quoted strings -> double-quoted strings
  // 2) unquoted object keys -> double-quoted keys
  // 3) trailing commas removed
  let jsonLike = '';
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let str = '"';
      i++;
      while (i < trimmed.length) {
        const c = trimmed[i];
        if (c === '\\' && i + 1 < trimmed.length) {
          const next = trimmed[i + 1];
          str += next === "'" ? "'" : `\\${next}`;
          i += 2;
          continue;
        }
        if (c === quote) {
          i++;
          break;
        }
        str += c === '"' ? '\\"' : c;
        i++;
      }
      str += '"';
      jsonLike += str;
      continue;
    }
    jsonLike += ch;
    i++;
  }

  // Quote unquoted object keys safely outside quotes
  jsonLike = quoteUnquotedKeys(jsonLike).replace(/,\s*([}\]])/g, '$1');

  try {
    return JSON.parse(jsonLike);
  } catch {
    return {};
  }
}

function quoteUnquotedKeys(input: string): string {
  let out = '';
  let inStr = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '"') {
      inStr = !inStr;
      out += ch;
      i++;
      continue;
    }
    if (inStr) {
      if (ch === '\\' && i + 1 < input.length) {
        out += ch + input[i + 1];
        i += 2;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
    // Check if an identifier starts here followed by optional whitespace and ':'
    if (/[a-zA-Z_$]/.test(ch)) {
      const rest = input.slice(i);
      const m = rest.match(/^([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/);
      if (m) {
        out += `"${m[1]}":`;
        i += m[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function splitStatements(input: string): string[] {
  const res: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < input.length) {
        cur += input[++i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
    } else if (ch === '(' || ch === '{' || ch === '[') {
      depth++;
      cur += ch;
    } else if (ch === ')' || ch === '}' || ch === ']') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === ';' && depth === 0) {
      res.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) res.push(cur);
  return res;
}

function extractBalancedArgs(src: string): { inner: string; tail: string } | null {
  if (!src.startsWith('(')) return null;
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return { inner: src.slice(1, i), tail: src.slice(i + 1) };
      }
    }
  }
  return null;
}

function splitTopLevelArgs(inner: string): string[] {
  const args: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < inner.length) cur += inner[++i];
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
    } else if (ch === '(' || ch === '{' || ch === '[') {
      depth++;
      cur += ch;
    } else if (ch === ')' || ch === '}' || ch === ']') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      args.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

function parseMethodChains(tail: string): { name: string; args: string[] }[] {
  const chains: { name: string; args: string[] }[] = [];
  let rest = tail.trim();
  while (rest.startsWith('.')) {
    const m = rest.match(/^\.([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([\s\S]*)$/);
    if (!m) break;
    const balanced = extractBalancedArgs(`(${m[2]}`);
    if (!balanced) break;
    chains.push({ name: m[1], args: splitTopLevelArgs(balanced.inner) });
    rest = balanced.tail.trim();
  }
  return chains;
}
