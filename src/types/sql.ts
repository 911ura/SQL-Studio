export type SqlDialect = 'sqlite' | 'postgresql' | 'mysql' | 'mssql' | 'mongodb';

export type WorkspaceMode = 'learn' | 'sandbox' | 'builder' | 'dialects';

export type OutputTab = 'results' | 'er' | 'join' | 'diff' | 'explain' | 'history';

export interface DatabaseColumnMeta {
  name: string;
  type: string;
  pk: boolean;
  notnull: boolean;
  dflt_value: string | null;
  fk?: {
    table: string;
    to: string;
  };
}

export interface DatabaseTableMeta {
  name: string;
  columns: DatabaseColumnMeta[];
  indexes: string[];
  rowCount: number;
}

export interface DatabasePreset {
  id: string;
  name: string;
  subtitle: string;
  difficulty: 'Базовый' | 'Средний' | 'Продвинутый';
  description: string;
  normalizationLevel: string;
  schemaSql: string;
  seedSql: string;
  sampleQueries: { title: string; sql: string }[];
  layoutPositions?: Record<string, { x: number; y: number }>;
}

export interface QueryResultSet {
  columns: string[];
  values: (string | number | null | Uint8Array)[][];
}

export interface DiffCellChange {
  column: string;
  before: string | number | null;
  after: string | number | null;
}

export interface TableRowDiff {
  tableName: string;
  added: Record<string, string | number | null>[];
  removed: Record<string, string | number | null>[];
  modified: {
    keyLabel: string;
    before: Record<string, string | number | null>;
    after: Record<string, string | number | null>;
    changes: DiffCellChange[];
  }[];
}

export interface ExplainStep {
  id: number;
  parent: number;
  detail: string;
  operationType: 'scan' | 'index' | 'temp_btree' | 'subquery' | 'join' | 'other';
  explanation: string;
  performanceHint: string;
}

export interface ExplainedError {
  rawMessage: string;
  title: string;
  whyWrong: string;
  howToFix: string;
  example?: string;
}

export interface ExecutionOutcome {
  ok: boolean;
  executedSql: string;
  transpilationNotes: string[];
  results: QueryResultSet[];
  rowsAffected: number;
  durationMs: number;
  inTransaction: boolean;
  diffs: TableRowDiff[];
  explainPlan: ExplainStep[];
  error?: ExplainedError;
}

export interface QueryHistoryEntry {
  id: string;
  sql: string;
  dbId: string;
  dbName: string;
  dialect: SqlDialect;
  ok: boolean;
  rowCount: number;
  durationMs: number;
  timestamp: number;
  favorite: boolean;
}

export interface SavedScript {
  id: string;
  name: string;
  sql: string;
  dbId: string;
  dialect: SqlDialect;
  updatedAt: number;
}

export interface LessonTask {
  id: string;
  prompt: string;
  hint: string;
  solutionSql: string;
  checkType: 'result_set' | 'table_state';
  orderMatters?: boolean;
  targetTable?: string;
  xp: number;
}

export interface Lesson {
  id: string;
  order: number;
  module: string;
  title: string;
  level: 'Начальный' | 'Средний' | 'Продвинутый';
  dbId: string;
  durationMin: number;
  markdownContent: string;
  exampleSql: string;
  task: LessonTask;
}

export interface DialectComparisonFeature {
  feature: string;
  category: string;
  sqlite: string;
  postgresql: string;
  mysql: string;
  mssql: string;
  mongodb: string;
  notes: string;
  trySql?: Partial<Record<SqlDialect, string>>;
}

export interface DialectProfile {
  id: SqlDialect;
  name: string;
  shortName: string;
  tagline: string;
  architecture: string;
  strengths: string[];
  limitations: string[];
  bestFor: string;
}

export interface TaskCheckResult {
  passed: boolean;
  message: string;
  details?: string;
  expectedColumns?: string[];
  expectedPreview?: (string | number | null)[][];
  actualColumns?: string[];
  actualPreview?: (string | number | null)[][];
}

export interface UserProgress {
  xp: number;
  completedLessonIds: string[];
  unlockedAchievements: string[];
  queriesExecuted: number;
  databasesExplored: string[];
  explainUsedCount: number;
  transactionsCommitted: number;
}
