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
  private customPresets: DatabasePreset[] = [];
  private transactionDepth: Map<string, boolean> = new Map();
  private activeDbId: string = PRESETS[0].id;

  async init(): Promise<void> {
    this.SQL = await getSqlJs();
    await this.ensureDbLoaded(this.activeDbId);
  }

  getPresets(): DatabasePreset[] {
    return [...PRESETS, ...this.customPresets];
  }

  getActiveDbId(): string {
    return this.activeDbId;
  }

  getPreset(dbId: string): DatabasePreset {
    return (
      PRESETS.find((d) => d.id === dbId) ??
      this.customPresets.find((d) => d.id === dbId) ??
      PRESETS[0]
    );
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
    if (preset.schemaSql) db.run(preset.schemaSql);
    if (preset.seedSql) db.run(preset.seedSql);
    this.dbs.set(dbId, db);
    this.transactionDepth.set(dbId, false);
    return db;
  }

  private findDatabaseByNameOrId(rawName: string): DatabasePreset | undefined {
    const clean = rawName.replace(/^[`"\[]|[`"\]]$/g, '').trim();
    const lower = clean.toLowerCase();
    return this.getPresets().find(
      (p) => p.id.toLowerCase() === lower || p.name.toLowerCase() === lower
    );
  }

  private async createCustomDatabase(rawName: string, ifNotExists: boolean): Promise<{ preset: DatabasePreset; created: boolean }> {
    if (!this.SQL) {
      this.SQL = await getSqlJs();
    }
    const clean = rawName.replace(/^[`"\[]|[`"\]]$/g, '').trim();
    const existing = this.findDatabaseByNameOrId(clean);
    if (existing) {
      if (!ifNotExists) {
        throw new Error(`database "${clean}" already exists`);
      }
      await this.switchDatabase(existing.id);
      return { preset: existing, created: false };
    }

    const preset: DatabasePreset = {
      id: clean,
      name: clean,
      subtitle: 'Пользовательская БД',
      difficulty: 'Базовый',
      normalizationLevel: 'Пользовательская схема',
      description: `База данных «${clean}», созданная через CREATE DATABASE.`,
      schemaSql: '',
      seedSql: '',
      sampleQueries: [
        {
          title: 'Список таблиц в этой базе',
          sql: "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';",
        },
      ],
    };

    const db = new this.SQL.Database();
    db.run('PRAGMA foreign_keys = ON;');
    this.customPresets.push(preset);
    this.dbs.set(preset.id, db);
    this.transactionDepth.set(preset.id, false);
    this.activeDbId = preset.id;
    return { preset, created: true };
  }

  private async dropCustomDatabase(rawName: string, ifExists: boolean): Promise<boolean> {
    const clean = rawName.replace(/^[`"\[]|[`"\]]$/g, '').trim();
    const builtIn = PRESETS.find(
      (p) => p.id.toLowerCase() === clean.toLowerCase() || p.name.toLowerCase() === clean.toLowerCase()
    );
    if (builtIn) {
      throw new Error(`Cannot drop built-in preset database "${clean}"`);
    }
    const idx = this.customPresets.findIndex(
      (p) => p.id.toLowerCase() === clean.toLowerCase() || p.name.toLowerCase() === clean.toLowerCase()
    );
    if (idx === -1) {
      if (ifExists) return false;
      throw new Error(`unknown database "${clean}"`);
    }
    const removed = this.customPresets[idx];
    this.customPresets.splice(idx, 1);
    const db = this.dbs.get(removed.id);
    if (db) {
      db.close();
      this.dbs.delete(removed.id);
    }
    this.transactionDepth.delete(removed.id);
    if (this.activeDbId === removed.id) {
      await this.switchDatabase(PRESETS[0].id);
    }
    return true;
  }

  private async listDatabasesResult(): Promise<QueryResultSet> {
    const rows: (string | number | null)[][] = [];
    for (const p of this.getPresets()) {
      const db = await this.ensureDbLoaded(p.id);
      const cntRes = db.exec(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
      );
      const tblCount = cntRes.length && cntRes[0].values.length ? Number(cntRes[0].values[0][0]) : 0;
      const isCustom = this.customPresets.some((c) => c.id === p.id);
      rows.push([
        p.id,
        p.name,
        tblCount,
        isCustom ? 'Пользовательская' : 'Учебная',
        p.id === this.activeDbId ? 'Активна' : '',
      ]);
    }
    return {
      columns: ['database_id', 'name', 'tables_count', 'origin', 'status'],
      values: rows,
    };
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

  async execute(
    rawSql: string,
    dialect: SqlDialect,
    explainOnly = false,
    allowDbMeta = true
  ): Promise<ExecutionOutcome> {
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

    if (allowDbMeta && dialect !== 'sqlite' && !explainOnly && hasDatabaseMetaCommand(trimmed)) {
      return this.executeWithDatabaseCommands(trimmed, dialect);
    }

    const { sql, notes } = transpileSqlForDialect(trimmed, dialect);

    if (explainOnly) {
      return this.runExplain(db, sql, notes, dialect);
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
      for (const tbl of dmlTables) {
        const afterSnap = this.captureTableSnapshot(db, tbl);
        if (afterSnap) {
          const beforeSnap = beforeSnapshots.get(tbl);
          const diff = computeTableDiff(
            tbl,
            beforeSnap ? beforeSnap.pkCols : afterSnap.pkCols,
            beforeSnap ? beforeSnap.rows : [],
            afterSnap.rows
          );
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
        error: explainSqlError(rawMsg, sql, dialect),
      };
    }
  }

  private async executeWithDatabaseCommands(rawSql: string, dialect: SqlDialect): Promise<ExecutionOutcome> {
    const start = performance.now();
    const statements = splitSqlStatements(rawSql);
    const notes: string[] = [];
    const results: QueryResultSet[] = [];
    const diffs: TableRowDiff[] = [];
    let explainPlan: ExplainStep[] = [];
    let totalRowsAffected = 0;
    const executedParts: string[] = [];

    try {
      for (const stmt of statements) {
        const cleanStmt = stmt.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
        if (!cleanStmt) continue;

        // 1. CREATE DATABASE [IF NOT EXISTS] name
        const createDbMatch = cleanStmt.match(
          /^CREATE\s+(?:DATABASE|SCHEMA)\s+(IF\s+NOT\s+EXISTS\s+)?(`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s;()]+)(?:\s+.*)?$/i
        );
        if (createDbMatch) {
          const ifNotExists = Boolean(createDbMatch[1]);
          const dbName = createDbMatch[2];
          const { preset, created } = await this.createCustomDatabase(dbName, ifNotExists);
          executedParts.push(stmt);
          notes.push(
            created
              ? `Создана и выбрана новая база данных «${preset.name}» (эмуляция ${dialect.toUpperCase()} поверх SQLite).`
              : `База данных «${preset.name}» уже существует — выполнено переключение на неё.`
          );
          continue;
        }

        // 2. USE db / \c db
        const useDbMatch = cleanStmt.match(
          /^(?:USE|\\c)\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s;()]+)\s*$/i
        );
        if (useDbMatch) {
          const targetName = useDbMatch[1].replace(/^[`"\[]|[`"\]]$/g, '');
          const found = this.findDatabaseByNameOrId(targetName);
          if (!found) {
            if (dialect === 'mongodb') {
              const { preset } = await this.createCustomDatabase(targetName, true);
              notes.push(`Создана и выбрана база MongoDB «${preset.name}».`);
            } else {
              throw new Error(`unknown database "${targetName}"`);
            }
          } else {
            await this.switchDatabase(found.id);
            notes.push(`Активная база переключена на «${found.name}».`);
          }
          executedParts.push(stmt);
          continue;
        }

        // 3. DROP DATABASE [IF EXISTS] name
        const dropDbMatch = cleanStmt.match(
          /^DROP\s+(?:DATABASE|SCHEMA)\s+(IF\s+EXISTS\s+)?(`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s;()]+)\s*$/i
        );
        if (dropDbMatch) {
          const ifExists = Boolean(dropDbMatch[1]);
          const dbName = dropDbMatch[2];
          const removed = await this.dropCustomDatabase(dbName, ifExists);
          executedParts.push(stmt);
          notes.push(
            removed
              ? `База данных «${dbName.replace(/^[`"\[]|[`"\]]$/g, '')}» удалена.`
              : `База данных «${dbName.replace(/^[`"\[]|[`"\]]$/g, '')}» не найдена (IF EXISTS).`
          );
          continue;
        }

        // 4. SHOW DATABASES / \l / show dbs
        if (
          /^SHOW\s+(?:DATABASES|SCHEMAS)\s*$/i.test(cleanStmt) ||
          /^\\l\s*$/i.test(cleanStmt) ||
          /^show\s+dbs\s*$/i.test(cleanStmt)
        ) {
          results.push(await this.listDatabasesResult());
          executedParts.push(stmt);
          notes.push('Показан список всех доступных баз данных.');
          continue;
        }

        // 5. Regular SQL/MQL statement against the currently active database (allowDbMeta = false prevents recursion)
        const subOutcome = await this.execute(stmt, dialect, false, false);
        if (!subOutcome.ok) {
          return subOutcome;
        }
        executedParts.push(subOutcome.executedSql);
        notes.push(...subOutcome.transpilationNotes);
        results.push(...subOutcome.results);
        diffs.push(...subOutcome.diffs);
        if (subOutcome.explainPlan.length > 0) {
          explainPlan = subOutcome.explainPlan;
        }
        totalRowsAffected += subOutcome.rowsAffected;
      }

      const durationMs = Number((performance.now() - start).toFixed(2));
      return {
        ok: true,
        executedSql: executedParts.join(';\n'),
        transpilationNotes: notes,
        results,
        rowsAffected: totalRowsAffected,
        durationMs,
        inTransaction: this.isInTransaction(),
        diffs,
        explainPlan,
      };
    } catch (err) {
      const durationMs = Number((performance.now() - start).toFixed(2));
      const rawMsg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        executedSql: rawSql,
        transpilationNotes: notes,
        results: [],
        rowsAffected: 0,
        durationMs,
        inTransaction: this.isInTransaction(),
        diffs: [],
        explainPlan: [],
        error: explainSqlError(rawMsg, rawSql, dialect),
      };
    }
  }

  private runExplain(db: Database, sql: string, notes: string[], dialect: SqlDialect): ExecutionOutcome {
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
        error: explainSqlError(rawMsg, targetStmt, dialect),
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
    const extract = (m: RegExpMatchArray) => m[1] || m[2] || m[3] || m[4];

    const insertMatches = sql.matchAll(
      /\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+(?:`([^`]+)`|"([^"]+)"|\[([^\]]+)\]|([^\s(;,]+))/gi
    );
    for (const m of insertMatches) {
      const name = extract(m);
      if (name) tables.add(name);
    }

    const updateMatches = sql.matchAll(
      /\bUPDATE\s+(?:OR\s+\w+\s+)?(?:`([^`]+)`|"([^"]+)"|\[([^\]]+)\]|([^\s(;,]+))/gi
    );
    for (const m of updateMatches) {
      const name = extract(m);
      if (name) tables.add(name);
    }

    const deleteMatches = sql.matchAll(
      /\bDELETE\s+FROM\s+(?:`([^`]+)`|"([^"]+)"|\[([^\]]+)\]|([^\s(;,]+))/gi
    );
    for (const m of deleteMatches) {
      const name = extract(m);
      if (name) tables.add(name);
    }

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

export function hasDatabaseMetaCommand(sql: string): boolean {
  const cleaned = sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  return (
    /\b(?:CREATE|DROP)\s+(?:DATABASE|SCHEMA)\b/i.test(cleaned) ||
    /(?:^|;)\s*(?:USE|\\c)\b/i.test(cleaned) ||
    /(?:^|;)\s*(?:SHOW\s+(?:DATABASES|SCHEMAS)|\\l|show\s+dbs)\s*(?:;|$)/i.test(cleaned)
  );
}

function splitSqlStatements(input: string): string[] {
  const res: string[] = [];
  let cur = '';
  let quote: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inLineComment) {
      cur += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      cur += ch;
      if (ch === '*' && next === '/') {
        cur += '/';
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < input.length) {
        cur += input[++i];
      } else if (ch === quote) {
        if (quote === "'" && next === "'") {
          cur += "'";
          i++;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      cur += ch;
    } else if (ch === '/' && next === '*') {
      inBlockComment = true;
      cur += ch;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      cur += ch;
    } else if (ch === ';') {
      if (cur.trim()) res.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) res.push(cur.trim());
  return res;
}

export const sqliteEngine = new SqliteEngine();
