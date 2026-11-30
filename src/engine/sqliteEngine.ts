import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import databasesData from '../data/databases.json';
import {
  DatabaseColumnMeta,
  DatabasePreset,
  DatabaseTableMeta,
  DiffCellChange,
  ExecutionOutcome,
  ExplainStep,
  QueryResultSet,
  SqlDialect,
  TableRowDiff,
} from '../types/sql';
import { transpileSqlForDialect } from './dialectTranspiler';
import { explainSqlError } from './errorExplainer';

const PRESETS = databasesData as unknown as DatabasePreset[];

let sqlJsInstancePromise: Promise<SqlJsStatic> | null = null;

export async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsInstancePromise) {
    sqlJsInstancePromise = initSqlJs({
      locateFile: () => '/sql-wasm.wasm',
    });
  }
  return sqlJsInstancePromise;
}

export class SqliteEngine {
  private SQL: SqlJsStatic | null = null;
  private dbs: Map<string, Database> = new Map();
  private transactionDepth: Map<string, boolean> = new Map();
  private activeDbId: string = PRESETS[0].id;

  async init(): Promise<void> {
    this.SQL = await getSqlJs();
    await this.ensureDbLoaded(this.activeDbId);
  }

  getPresets(): DatabasePreset[] {
    return PRESETS;
  }

  getActiveDbId(): string {
    return this.activeDbId;
  }

  getPreset(dbId: string): DatabasePreset {
    return PRESETS.find((d) => d.id === dbId) ?? PRESETS[0];
  }

  isInTransaction(dbId: string = this.activeDbId): boolean {
    return this.transactionDepth.get(dbId) ?? false;
  }

  async switchDatabase(dbId: string): Promise<void> {
    this.activeDbId = dbId;
    await this.ensureDbLoaded(dbId);
  }

  async ensureDbLoaded(dbId: string): Promise<Database> {
    if (!this.SQL) {
      this.SQL = await getSqlJs();
    }
    const existing = this.dbs.get(dbId);
    if (existing) return existing;
    return this.resetDatabase(dbId);
  }

  async resetDatabase(dbId: string = this.activeDbId): Promise<Database> {
    if (!this.SQL) {
      this.SQL = await getSqlJs();
    }
    const existing = this.dbs.get(dbId);
    if (existing) {
      existing.close();
    }
    const preset = this.getPreset(dbId);
    const db = new this.SQL.Database();
    db.run('PRAGMA foreign_keys = ON;');
    db.run(preset.schemaSql);
    db.run(preset.seedSql);
    this.dbs.set(dbId, db);
    this.transactionDepth.set(dbId, false);
    return db;
  }

  async exportBytes(dbId: string = this.activeDbId): Promise<Uint8Array> {
    const db = await this.ensureDbLoaded(dbId);
    return db.export();
  }

  async getSchema(dbId: string = this.activeDbId): Promise<DatabaseTableMeta[]> {
    const db = await this.ensureDbLoaded(dbId);
    const tablesRes = db.exec(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid;"
    );
    if (!tablesRes.length) return [];

    const tableNames = tablesRes[0].values.map((row) => String(row[0]));
    const metas: DatabaseTableMeta[] = [];

    for (const tableName of tableNames) {
      const safeName = tableName.replace(/"/g, '""');
      const colRes = db.exec(`PRAGMA table_info("${safeName}");`);
      const fkRes = db.exec(`PRAGMA foreign_key_list("${safeName}");`);
      const idxRes = db.exec(`PRAGMA index_list("${safeName}");`);
      const cntRes = db.exec(`SELECT COUNT(*) FROM "${safeName}";`);

      const fkMap = new Map<string, { table: string; to: string }>();
      if (fkRes.length) {
        for (const row of fkRes[0].values) {
          const fromCol = String(row[3]);
          const toTable = String(row[2]);
          const toCol = String(row[4]);
          fkMap.set(fromCol, { table: toTable, to: toCol });
        }
      }

      const columns: DatabaseColumnMeta[] = colRes.length
        ? colRes[0].values.map((r) => {
            const name = String(r[1]);
            return {
              name,
              type: String(r[2] || 'TEXT'),
              notnull: Number(r[3]) === 1,
              dflt_value: r[4] === null ? null : String(r[4]),
              pk: Number(r[5]) > 0,
              fk: fkMap.get(name),
            };
          })
        : [];

      const indexes: string[] = idxRes.length
        ? idxRes[0].values
            .map((r) => String(r[1]))
            .filter((idxName) => !idxName.startsWith('sqlite_autoindex'))
        : [];

      const rowCount = cntRes.length && cntRes[0].values.length ? Number(cntRes[0].values[0][0]) : 0;

      metas.push({
        name: tableName,
        columns,
        indexes,
        rowCount,
      });
    }

    return metas;
  }

  async execute(rawSql: string, dialect: SqlDialect, explainOnly = false): Promise<ExecutionOutcome> {
    const db = await this.ensureDbLoaded(this.activeDbId);
    const trimmed = rawSql.trim();

    if (!trimmed) {
      return {
        ok: false,
        executedSql: '',
        transpilationNotes: [],
        results: [],
        rowsAffected: 0,
        durationMs: 0,
        inTransaction: this.isInTransaction(),
        diffs: [],
        explainPlan: [],
        error: {
          rawMessage: 'Empty SQL',
          title: 'Пустой запрос',
          whyWrong: 'Вы не ввели ни одной SQL-инструкции или выделили пустой фрагмент.',
          howToFix: 'Напишите SQL-запрос, например SELECT * FROM employees LIMIT 10;',
        },
      };
    }

    const { sql, notes } = transpileSqlForDialect(trimmed, dialect);

    if (explainOnly) {
      return this.runExplain(db, sql, notes);
    }

    // Identify candidate DML tables to snapshot BEFORE execution
    const dmlTables = this.detectDmlTables(sql);
    const beforeSnapshots = new Map<string, { pkCols: string[]; rows: Record<string, string | number | null>[] }>();

    for (const tbl of dmlTables) {
      const snap = this.captureTableSnapshot(db, tbl);
      if (snap) {
        beforeSnapshots.set(tbl, snap);
      }
    }

    const start = performance.now();
    try {
      const rawResults = db.exec(sql);
      const durationMs = Number((performance.now() - start).toFixed(2));
      const rowsAffected = db.getRowsModified();

      // Track explicit transaction state via SQLite autocommit check or statement keywords
      // sql.js exposes standard SQLite autocommit through getRowsModified? Let's detect transaction state reliably:
      const inTx = this.detectTransactionState(db, sql);
      this.transactionDepth.set(this.activeDbId, inTx);

      const results: QueryResultSet[] = rawResults.map((res) => ({
        columns: res.columns,
        values: res.values,
      }));

      // Compute Before / After Diff for DML tables
      const diffs: TableRowDiff[] = [];
      for (const [tbl, beforeSnap] of beforeSnapshots.entries()) {
        const afterSnap = this.captureTableSnapshot(db, tbl);
        if (afterSnap) {
          const diff = computeTableDiff(tbl, beforeSnap.pkCols, beforeSnap.rows, afterSnap.rows);
          if (diff.added.length > 0 || diff.removed.length > 0 || diff.modified.length > 0) {
            diffs.push(diff);
          }
        }
      }

      // Auto-explain if it's a single SELECT query
      let explainPlan: ExplainStep[] = [];
      if (results.length > 0 && /^\s*(?:WITH|SELECT)\b/i.test(sql) && !sql.includes(';')) {
        explainPlan = this.tryExplainSteps(db, sql);
      } else if (results.length > 0 && /^\s*(?:WITH|SELECT)\b/i.test(sql)) {
        const firstStmt = sql.split(';').map((s) => s.trim()).filter(Boolean)[0];
        if (firstStmt && /^(?:WITH|SELECT)\b/i.test(firstStmt)) {
          explainPlan = this.tryExplainSteps(db, firstStmt);
        }
      }

      return {
        ok: true,
        executedSql: sql,
        transpilationNotes: notes,
        results,
        rowsAffected,
        durationMs,
        inTransaction: inTx,
        diffs,
        explainPlan,
      };
    } catch (err) {
      const durationMs = Number((performance.now() - start).toFixed(2));
      const rawMsg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        executedSql: sql,
        transpilationNotes: notes,
        results: [],
        rowsAffected: 0,
        durationMs,
        inTransaction: this.isInTransaction(),
        diffs: [],
        explainPlan: [],
        error: explainSqlError(rawMsg),
      };
    }
  }

  private runExplain(db: Database, sql: string, notes: string[]): ExecutionOutcome {
    const start = performance.now();
    // Pick the first explainable statement
    const statements = sql
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('--'));
    const targetStmt = statements[statements.length - 1] ?? sql;

    try {
      const res = db.exec(`EXPLAIN QUERY PLAN ${targetStmt}`);
      const durationMs = Number((performance.now() - start).toFixed(2));
      const explainPlan = this.parseExplainRows(res);
      const results: QueryResultSet[] = res.map((r) => ({
        columns: r.columns,
        values: r.values,
      }));
      return {
        ok: true,
        executedSql: `EXPLAIN QUERY PLAN ${targetStmt}`,
        transpilationNotes: notes,
        results,
        rowsAffected: 0,
        durationMs,
        inTransaction: this.isInTransaction(),
        diffs: [],
        explainPlan,
      };
    } catch (err) {
      const durationMs = Number((performance.now() - start).toFixed(2));
      const rawMsg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        executedSql: targetStmt,
        transpilationNotes: notes,
        results: [],
        rowsAffected: 0,
        durationMs,
        inTransaction: this.isInTransaction(),
        diffs: [],
        explainPlan: [],
        error: explainSqlError(rawMsg),
      };
    }
  }

  private tryExplainSteps(db: Database, stmt: string): ExplainStep[] {
    try {
      const res = db.exec(`EXPLAIN QUERY PLAN ${stmt}`);
      return this.parseExplainRows(res);
    } catch {
      return [];
    }
  }

  private parseExplainRows(res: { columns: string[]; values: (string | number | null | Uint8Array)[][] }[]): ExplainStep[] {
    if (!res.length) return [];
    return res[0].values.map((row) => {
      const id = Number(row[0]);
      const parent = Number(row[1]);
      const detail = String(row[3] ?? '');
      return classifyExplainStep(id, parent, detail);
    });
  }

  private detectTransactionState(db: Database, sql: string): boolean {
    // Reliable runtime probe: try SAVEPOINT check or inspect statements
    // Note: in SQLite, trying `BEGIN` fails if already in a transaction.
    // Even cleaner: check statements in order, plus verify via PRAGMA or test.
    let active = this.isInTransaction();
    const cleaned = sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const tokens = cleaned.split(';');
    for (const stmt of tokens) {
      const s = stmt.trim().toUpperCase();
      if (!s) continue;
      if (/^BEGIN(?:\s+TRANSACTION|\s+DEFERRED|\s+IMMEDIATE|\s+EXCLUSIVE)?\b/.test(s)) {
        active = true;
      } else if (/^(?:COMMIT|END)(?:\s+TRANSACTION)?\b/.test(s)) {
        active = false;
      } else if (/^ROLLBACK(?:\s+TRANSACTION)?\s*$/.test(s)) {
        active = false;
      }
    }
    // Verify with db if needed (no side effects)
    void db;
    return active;
  }

  private detectDmlTables(sql: string): string[] {
    const tables = new Set<string>();
    const insertMatches = sql.matchAll(/\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+["`]?([a-zA-Z_][a-zA-Z0-9_]*)["`]?/gi);
    for (const m of insertMatches) tables.add(m[1]);

    const updateMatches = sql.matchAll(/\bUPDATE\s+(?:OR\s+\w+\s+)?["`]?([a-zA-Z_][a-zA-Z0-9_]*)["`]?/gi);
    for (const m of updateMatches) tables.add(m[1]);

    const deleteMatches = sql.matchAll(/\bDELETE\s+FROM\s+["`]?([a-zA-Z_][a-zA-Z0-9_]*)["`]?/gi);
    for (const m of deleteMatches) tables.add(m[1]);

    return Array.from(tables);
  }

  private captureTableSnapshot(
    db: Database,
    tableName: string
  ): { pkCols: string[]; rows: Record<string, string | number | null>[] } | null {
    try {
      const safe = tableName.replace(/"/g, '""');
      const info = db.exec(`PRAGMA table_info("${safe}");`);
      if (!info.length || !info[0].values.length) return null;
      const pkCols = info[0].values
        .filter((r) => Number(r[5]) > 0)
        .sort((a, b) => Number(a[5]) - Number(b[5]))
        .map((r) => String(r[1]));

      const res = db.exec(`SELECT rowid AS __rowid__, * FROM "${safe}" LIMIT 500;`);
      if (!res.length) {
        return { pkCols: pkCols.length ? pkCols : ['__rowid__'], rows: [] };
      }
      const cols = res[0].columns;
      const rows = res[0].values.map((vals) => {
        const obj: Record<string, string | number | null> = {};
        cols.forEach((c, idx) => {
          const v = vals[idx];
          obj[c] = v instanceof Uint8Array ? '[BLOB]' : (v as string | number | null);
        });
        return obj;
      });
      return { pkCols: pkCols.length ? pkCols : ['__rowid__'], rows };
    } catch {
      return null;
    }
  }

  async exportDatabaseSql(includeData: boolean, dbId: string = this.activeDbId): Promise<string> {
    const db = await this.ensureDbLoaded(dbId);
    const preset = this.getPreset(dbId);
    const lines: string[] = [
      `-- Экспорт базы данных: ${preset.name} (${preset.id})`,
      `-- Сгенерировано в SQL Studio (${new Date().toLocaleString('ru-RU')})`,
      `PRAGMA foreign_keys = OFF;`,
      `BEGIN TRANSACTION;`,
      '',
    ];

    const objectsRes = db.exec(
      "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 ELSE 3 END, rowid;"
    );

    const tableNames: string[] = [];
    if (objectsRes.length) {
      for (const row of objectsRes[0].values) {
        const type = String(row[0]);
        const name = String(row[1]);
        const ddl = String(row[2]);
        if (type === 'table') {
          tableNames.push(name);
          lines.push(`DROP TABLE IF EXISTS "${name}";`);
        }
        lines.push(`${ddl};`);
        lines.push('');
      }
    }

    if (includeData) {
      for (const tbl of tableNames) {
        const safe = tbl.replace(/"/g, '""');
        const dataRes = db.exec(`SELECT * FROM "${safe}";`);
        if (dataRes.length && dataRes[0].values.length) {
          const cols = dataRes[0].columns.map((c) => `"${c}"`).join(', ');
          lines.push(`-- Данные таблицы ${tbl}`);
          for (const row of dataRes[0].values) {
            const vals = row
              .map((v) => {
                if (v === null) return 'NULL';
                if (typeof v === 'number') return String(v);
                return `'${String(v).replace(/'/g, "''")}'`;
              })
              .join(', ');
            lines.push(`INSERT INTO "${safe}" (${cols}) VALUES (${vals});`);
          }
          lines.push('');
        }
      }
    }

    lines.push('COMMIT;');
    lines.push('PRAGMA foreign_keys = ON;');
    return lines.join('\n');
  }
}

function classifyExplainStep(id: number, parent: number, detail: string): ExplainStep {
  const upper = detail.toUpperCase();
  if (upper.includes('USING INDEX') || upper.includes('USING COVERING INDEX') || upper.includes('INTEGER PRIMARY KEY')) {
    return {
      id,
      parent,
      detail,
      operationType: 'index',
      explanation: 'Быстрый поиск по B-Tree индексу или первичному ключу.',
      performanceHint: 'Оптимально: O(log N) вместо полного перебора таблицы.',
    };
  }
  if (upper.includes('SCAN')) {
    return {
      id,
      parent,
      detail,
      operationType: 'scan',
      explanation: 'Полное последовательное сканирование строк таблицы (Full Table Scan).',
      performanceHint: 'Для больших таблиц рассмотрите добавление индекса (CREATE INDEX) по столбцу из WHERE/JOIN.',
    };
  }
  if (upper.includes('TEMP B-TREE')) {
    return {
      id,
      parent,
      detail,
      operationType: 'temp_btree',
      explanation: 'Создание временного B-Tree в памяти/на диске для сортировки или группировки.',
      performanceHint: 'ORDER BY или GROUP BY не смогли использовать готовый индекс.',
    };
  }
  if (upper.includes('SUBQUERY') || upper.includes('CORRELATED') || upper.includes('CO-ROUTINE')) {
    return {
      id,
      parent,
      detail,
      operationType: 'subquery',
      explanation: 'Выполнение подзапроса или CTE-выражения.',
      performanceHint: 'При частых вложенных вызовах проверьте индексы во внутреннем запросе.',
    };
  }
  return {
    id,
    parent,
    detail,
    operationType: 'other',
    explanation: 'Служебный шаг планировщика SQLite.',
    performanceHint: 'Стандартная операция исполнения.',
  };
}

function computeTableDiff(
  tableName: string,
  pkCols: string[],
  beforeRows: Record<string, string | number | null>[],
  afterRows: Record<string, string | number | null>[]
): TableRowDiff {
  const makeKey = (row: Record<string, string | number | null>) =>
    pkCols.map((k) => `${k}=${String(row[k])}`).join('|');

  const stripInternal = (row: Record<string, string | number | null>) => {
    const copy = { ...row };
    delete copy.__rowid__;
    return copy;
  };

  const beforeMap = new Map<string, Record<string, string | number | null>>();
  for (const r of beforeRows) beforeMap.set(makeKey(r), r);

  const afterMap = new Map<string, Record<string, string | number | null>>();
  for (const r of afterRows) afterMap.set(makeKey(r), r);

  const added: Record<string, string | number | null>[] = [];
  const removed: Record<string, string | number | null>[] = [];
  const modified: TableRowDiff['modified'] = [];

  for (const [k, afterRow] of afterMap.entries()) {
    const beforeRow = beforeMap.get(k);
    if (!beforeRow) {
      added.push(stripInternal(afterRow));
    } else {
      const changes: DiffCellChange[] = [];
      for (const col of Object.keys(afterRow)) {
        if (col === '__rowid__') continue;
        if (beforeRow[col] !== afterRow[col]) {
          changes.push({
            column: col,
            before: beforeRow[col],
            after: afterRow[col],
          });
        }
      }
      if (changes.length > 0) {
        modified.push({
          keyLabel: pkCols.filter((c) => c !== '__rowid__').map((c) => `${c}: ${afterRow[c]}`).join(', ') || `строка ${afterRow.__rowid__}`,
          before: stripInternal(beforeRow),
          after: stripInternal(afterRow),
          changes,
        });
      }
    }
  }

  for (const [k, beforeRow] of beforeMap.entries()) {
    if (!afterMap.has(k)) {
      removed.push(stripInternal(beforeRow));
    }
  }

  return { tableName, added, removed, modified };
}

export const sqliteEngine = new SqliteEngine();
