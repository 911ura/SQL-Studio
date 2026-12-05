import { LessonTask, SqlDialect, TaskCheckResult } from '../types/sql';
import { transpileSqlForDialect } from './dialectTranspiler';
import { explainSqlError } from './errorExplainer';
import { getSqlJs, sqliteEngine } from './sqliteEngine';

export async function checkLessonTask(
  userSql: string,
  dialect: SqlDialect,
  dbId: string,
  task: LessonTask
): Promise<TaskCheckResult> {
  const trimmed = userSql.trim();
  if (!trimmed) {
    return {
      passed: false,
      message: 'Напишите SQL-запрос в редакторе перед проверкой.',
    };
  }

  const SQL = await getSqlJs();
  const preset = sqliteEngine.getPreset(dbId);

  const createFreshDb = () => {
    const db = new SQL.Database();
    db.run('PRAGMA foreign_keys = ON;');
    db.run(preset.schemaSql);
    db.run(preset.seedSql);
    return db;
  };

  const userDb = createFreshDb();
  const expectedDb = createFreshDb();

  try {
    const { sql: translatedUserSql } = transpileSqlForDialect(trimmed, dialect);

    let userExec;
    try {
      userExec = userDb.exec(translatedUserSql);
    } catch (err) {
      const explained = explainSqlError(
        err instanceof Error ? err.message : String(err),
        translatedUserSql,
        dialect
      );
      return {
        passed: false,
        message: explained.title,
        details: explained.whyWrong,
      };
    }

    const expectedExec = expectedDb.exec(task.solutionSql);

    if (task.checkType === 'table_state') {
      const targetTable = task.targetTable;
      if (!targetTable) {
        return { passed: false, message: 'Ошибка конфигурации задания.' };
      }
      const uTable = userDb.exec(`SELECT * FROM "${targetTable}" ORDER BY 1;`);
      const eTable = expectedDb.exec(`SELECT * FROM "${targetTable}" ORDER BY 1;`);

      const uRows = uTable[0]?.values ?? [];
      const eRows = eTable[0]?.values ?? [];
      const uCols = uTable[0]?.columns ?? [];
      const eCols = eTable[0]?.columns ?? [];

      const match = compareRows(uRows, eRows, true);
      if (match) {
        return {
          passed: true,
          message: `Отлично! Состояние таблицы «${targetTable}» полностью совпадает с эталонным (+${task.xp} XP).`,
          expectedColumns: eCols,
          expectedPreview: normalizePreview(eRows),
          actualColumns: uCols,
          actualPreview: normalizePreview(uRows),
        };
      }

      return {
        passed: false,
        message: `Состояние таблицы «${targetTable}» отличается от ожидаемого.`,
        details: `Ожидалось строк: ${eRows.length}, получено: ${uRows.length}. Проверьте условие WHERE и обновляемые поля.`,
        expectedColumns: eCols,
        expectedPreview: normalizePreview(eRows),
        actualColumns: uCols,
        actualPreview: normalizePreview(uRows),
      };
    }

    // result_set check
    if (!userExec.length) {
      return {
        passed: false,
        message: 'Запрос выполнился, но не вернул результирующую таблицу (SELECT).',
      };
    }

    const uRes = userExec[userExec.length - 1];
    const eRes = expectedExec[expectedExec.length - 1];

    if (uRes.columns.length !== eRes.columns.length) {
      return {
        passed: false,
        message: `Количество столбцов не совпадает: ожидалось ${eRes.columns.length} (${eRes.columns.join(', ')}), получено ${uRes.columns.length} (${uRes.columns.join(', ')}).`,
        expectedColumns: eRes.columns,
        expectedPreview: normalizePreview(eRes.values),
        actualColumns: uRes.columns,
        actualPreview: normalizePreview(uRes.values),
      };
    }

    const rowsMatch = compareRows(uRes.values, eRes.values, Boolean(task.orderMatters));
    if (rowsMatch) {
      return {
        passed: true,
        message: `Задание выполнено верно! (+${task.xp} XP)`,
        expectedColumns: eRes.columns,
        expectedPreview: normalizePreview(eRes.values),
        actualColumns: uRes.columns,
        actualPreview: normalizePreview(uRes.values),
      };
    }

    return {
      passed: false,
      message: task.orderMatters
        ? 'Данные или их порядок сортировки не совпадают с эталонным результатом.'
        : 'Набор строк отличается от ожидаемого результата.',
      details: `Ожидалось строк: ${eRes.values.length}, получено: ${uRes.values.length}.`,
      expectedColumns: eRes.columns,
      expectedPreview: normalizePreview(eRes.values),
      actualColumns: uRes.columns,
      actualPreview: normalizePreview(uRes.values),
    };
  } finally {
    userDb.close();
    expectedDb.close();
  }
}

function normalizeCell(v: string | number | null | Uint8Array): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(4);
  return String(v).trim();
}

function serializeRow(row: (string | number | null | Uint8Array)[]): string {
  return row.map(normalizeCell).join('\u0001');
}

function compareRows(
  actual: (string | number | null | Uint8Array)[][],
  expected: (string | number | null | Uint8Array)[][],
  orderMatters: boolean
): boolean {
  if (actual.length !== expected.length) return false;
  const aList = actual.map(serializeRow);
  const eList = expected.map(serializeRow);
  if (!orderMatters) {
    aList.sort();
    eList.sort();
  }
  return aList.every((val, idx) => val === eList[idx]);
}

function normalizePreview(rows: (string | number | null | Uint8Array)[][]): (string | number | null)[][] {
  return rows.slice(0, 6).map((r) =>
    r.map((c) => (c instanceof Uint8Array ? '[BLOB]' : c))
  );
}
