import { SqlDialect } from '../types/sql';
import { transpileMongoToSqlite } from './mongoTranspiler';

export interface TranspileResult {
  sql: string;
  notes: string[];
}

/**
 * Lightweight deterministic SQL dialect adapter that translates common
 * PostgreSQL, MySQL, MS SQL Server (T-SQL), and MongoDB (MQL) idioms into SQLite SQL
 * while reporting educational notes about every translation performed.
 */
export function transpileSqlForDialect(rawSql: string, dialect: SqlDialect): TranspileResult {
  let sql = rawSql;
  const notes: string[] = [];

  if (dialect === 'mongodb') {
    return transpileMongoToSqlite(rawSql);
  }

  if (dialect === 'sqlite') {
    // Still support convenience meta commands gently if typed
    if (/^\s*SHOW\s+TABLES\s*;?\s*$/i.test(sql)) {
      sql = "SELECT name AS table_name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;";
      notes.push('SHOW TABLES заменено на системный запрос к sqlite_master.');
    }
    return { sql, notes };
  }

  // Common meta-commands across server DBMS
  if (/^\s*SHOW\s+TABLES\s*;?\s*$/i.test(sql)) {
    sql = "SELECT name AS table_name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;";
    notes.push('SHOW TABLES (MySQL) → запрос к sqlite_master.');
    return { sql, notes };
  }

  if (/^\s*\\dt\s*;?\s*$/i.test(sql)) {
    sql = "SELECT name AS table_name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;";
    notes.push('\\dt (PostgreSQL psql) → запрос к sqlite_master.');
    return { sql, notes };
  }

  const descMatch = sql.match(/^\s*(?:DESCRIBE|DESC)\s+(?:`([^`]+)`|"([^"]+)"|([^\s;]+))\s*;?\s*$/i);
  if (descMatch) {
    const tbl = (descMatch[1] || descMatch[2] || descMatch[3]).replace(/"/g, '""');
    sql = `PRAGMA table_info("${tbl}");`;
    notes.push(`DESCRIBE ${tbl} → PRAGMA table_info("${tbl}").`);
    return { sql, notes };
  }

  // NOW() / GETDATE() / SYSDATETIME() / CURDATE()
  if (/\bNOW\s*\(\s*\)/i.test(sql)) {
    sql = sql.replace(/\bNOW\s*\(\s*\)/gi, "datetime('now')");
    notes.push("NOW() → datetime('now') в SQLite.");
  }
  if (/\b(?:GETDATE|SYSDATETIME)\s*\(\s*\)/i.test(sql)) {
    sql = sql.replace(/\b(?:GETDATE|SYSDATETIME)\s*\(\s*\)/gi, "datetime('now')");
    notes.push("GETDATE() (T-SQL) → datetime('now').");
  }
  if (/\bCURDATE\s*\(\s*\)/i.test(sql)) {
    sql = sql.replace(/\bCURDATE\s*\(\s*\)/gi, "date('now')");
    notes.push("CURDATE() (MySQL) → date('now').");
  }

  // ISNULL(a, b) / NVL(a, b) -> IFNULL(a, b)
  if (/\b(?:ISNULL|NVL)\s*\(/i.test(sql)) {
    sql = sql.replace(/\b(?:ISNULL|NVL)\s*\(/gi, 'IFNULL(');
    notes.push('ISNULL/NVL → IFNULL() (в ANSI SQL также используется COALESCE).');
  }

  // STRING_AGG(expr, sep) -> GROUP_CONCAT(expr, sep)
  if (/\bSTRING_AGG\s*\(/i.test(sql)) {
    sql = sql.replace(/\bSTRING_AGG\s*\(/gi, 'GROUP_CONCAT(');
    notes.push('STRING_AGG() (PG/MS SQL) → GROUP_CONCAT() в SQLite.');
  }

  // CONCAT(a, b, c) -> (a || b || c)
  if (/\bCONCAT\s*\(/i.test(sql)) {
    sql = replaceConcatCalls(sql);
    notes.push('CONCAT(a, b, ...) → конкатенация (a || b || ...) для SQLite.');
  }

  // PostgreSQL specifics
  if (dialect === 'postgresql') {
    if (/\bILIKE\b/i.test(sql)) {
      sql = sql.replace(/\bILIKE\b/gi, 'LIKE');
      notes.push('ILIKE (PostgreSQL) → LIKE (в SQLite LIKE регистронезависим для ASCII).');
    }
    if (/::[a-zA-Z_][a-zA-Z0-9_]*/.test(sql)) {
      sql = sql.replace(/([a-zA-Z0-9_.)'"`]+)::([a-zA-Z_][a-zA-Z0-9_]*)/g, (_m, expr, typ) => {
        const mapped = mapPgType(typ);
        return `CAST(${expr} AS ${mapped})`;
      });
      notes.push('Оператор приведения типов ::TYPE (PostgreSQL) → CAST(... AS ...).');
    }
    if (/\b(?:BIG)?SERIAL\s+PRIMARY\s+KEY\b/i.test(sql)) {
      sql = sql.replace(/\b(?:BIG)?SERIAL\s+PRIMARY\s+KEY\b/gi, 'INTEGER PRIMARY KEY AUTOINCREMENT');
      notes.push('SERIAL PRIMARY KEY (PostgreSQL) → INTEGER PRIMARY KEY AUTOINCREMENT.');
    }
  }

  // MySQL specifics
  if (dialect === 'mysql') {
    if (/\bAUTO_INCREMENT\b/i.test(sql)) {
      sql = sql.replace(/\b(?:BIG|SMALL|TINY|MEDIUM)?INT(?:EGER)?(?:\(\d+\))?\s+(?:UNSIGNED\s+)?(?:NOT\s+NULL\s+)?PRIMARY\s+KEY\s+AUTO_INCREMENT\b/gi, 'INTEGER PRIMARY KEY AUTOINCREMENT');
      sql = sql.replace(/\b(?:BIG|SMALL|TINY|MEDIUM)?INT(?:EGER)?(?:\(\d+\))?\s+(?:UNSIGNED\s+)?(?:NOT\s+NULL\s+)?AUTO_INCREMENT\s+PRIMARY\s+KEY\b/gi, 'INTEGER PRIMARY KEY AUTOINCREMENT');
      sql = sql.replace(/\bAUTO_INCREMENT\b/gi, '');
      notes.push('AUTO_INCREMENT (MySQL) адаптировано для SQLite.');
    }
    if (/\bUNSIGNED\b/i.test(sql)) {
      sql = sql.replace(/\bUNSIGNED\b/gi, '');
      notes.push('Модификатор UNSIGNED (MySQL) опущен для SQLite.');
    }
    if (/\b(?:ENGINE\s*=|DEFAULT\s+CHARSET\s*=|CHARSET\s*=|COLLATE\s*=)/i.test(sql)) {
      sql = sql
        .replace(/\bENGINE\s*=\s*[a-zA-Z0-9_]+/gi, '')
        .replace(/\b(?:DEFAULT\s+)?(?:CHARACTER\s+SET|CHARSET)\s*=?\s*[a-zA-Z0-9_]+/gi, '')
        .replace(/\bCOLLATE\s*=?\s*[a-zA-Z0-9_]+/gi, '');
      notes.push('Параметры таблицы MySQL (ENGINE / CHARSET / COLLATE) адаптированы для SQLite.');
    }
    if (/\bGROUP_CONCAT\s*\([^)]+\bSEPARATOR\b/i.test(sql)) {
      sql = sql.replace(/\bGROUP_CONCAT\s*\(([^)]+?)\s+SEPARATOR\s+('[^']*')\s*\)/gi, 'GROUP_CONCAT($1, $2)');
      notes.push('GROUP_CONCAT(x SEPARATOR s) (MySQL) → GROUP_CONCAT(x, s).');
    }
  }

  // MS SQL Server (T-SQL) specifics
  if (dialect === 'mssql') {
    if (/\bIDENTITY\s*\(\s*\d+\s*,\s*\d+\s*\)/i.test(sql)) {
      sql = sql.replace(/\bINT(?:EGER)?\s+IDENTITY\s*\(\s*\d+\s*,\s*\d+\s*\)\s+PRIMARY\s+KEY\b/gi, 'INTEGER PRIMARY KEY AUTOINCREMENT');
      sql = sql.replace(/\bIDENTITY\s*\(\s*\d+\s*,\s*\d+\s*\)/gi, 'AUTOINCREMENT');
      notes.push('IDENTITY(1,1) (T-SQL) → AUTOINCREMENT.');
    }
    // SELECT TOP N ... -> SELECT ... LIMIT N (per statement)
    if (/\bSELECT\s+(?:DISTINCT\s+)?TOP\s+\d+\b/i.test(sql)) {
      sql = translateMssqlTop(sql);
      notes.push('SELECT TOP N (T-SQL) → LIMIT N в конце запроса.');
    }
    // OFFSET x ROWS FETCH NEXT y ROWS ONLY -> LIMIT y OFFSET x
    if (/\bOFFSET\s+\d+\s+ROWS\s+FETCH\s+(?:NEXT|FIRST)\s+\d+\s+ROWS\s+ONLY\b/i.test(sql)) {
      sql = sql.replace(
        /\bOFFSET\s+(\d+)\s+ROWS\s+FETCH\s+(?:NEXT|FIRST)\s+(\d+)\s+ROWS\s+ONLY\b/gi,
        'LIMIT $2 OFFSET $1'
      );
      notes.push('OFFSET ... FETCH NEXT ... ONLY (T-SQL) → LIMIT ... OFFSET ...');
    }
  }

  return { sql, notes };
}

function mapPgType(typ: string): string {
  const upper = typ.toUpperCase();
  if (upper === 'INT' || upper === 'INT4' || upper === 'BIGINT') return 'INTEGER';
  if (upper === 'VARCHAR' || upper === 'CHAR') return 'TEXT';
  if (upper === 'NUMERIC' || upper === 'DECIMAL' || upper === 'FLOAT8') return 'REAL';
  return upper;
}

function replaceConcatCalls(sql: string): string {
  let result = '';
  let i = 0;
  while (i < sql.length) {
    const rest = sql.slice(i);
    const match = rest.match(/^CONCAT\s*\(/i);
    if (match && (i === 0 || !/[a-zA-Z0-9_]/.test(sql[i - 1]))) {
      let depth = 1;
      let j = i + match[0].length;
      let current = '';
      const args: string[] = [];
      let inSingle = false;
      let inDouble = false;
      while (j < sql.length && depth > 0) {
        const ch = sql[j];
        if (ch === "'" && !inDouble) inSingle = !inSingle;
        else if (ch === '"' && !inSingle) inDouble = !inDouble;
        else if (!inSingle && !inDouble) {
          if (ch === '(') depth++;
          else if (ch === ')') {
            depth--;
            if (depth === 0) break;
          } else if (ch === ',' && depth === 1) {
            args.push(current.trim());
            current = '';
            j++;
            continue;
          }
        }
        current += ch;
        j++;
      }
      if (current.trim()) args.push(current.trim());
      result += `(${args.join(' || ')})`;
      i = j + 1;
    } else {
      result += sql[i];
      i++;
    }
  }
  return result;
}

function translateMssqlTop(sql: string): string {
  const statements = sql.split(';');
  const translated = statements.map((stmt) => {
    const match = stmt.match(/(\bSELECT\s+(?:DISTINCT\s+)?)TOP\s+(\d+)\s+/i);
    if (!match) return stmt;
    const limitNum = match[2];
    let updated = stmt.replace(/(\bSELECT\s+(?:DISTINCT\s+)?)TOP\s+\d+\s+/i, '$1');
    if (!/\bLIMIT\s+\d+/i.test(updated)) {
      updated = `${updated.trimEnd()} LIMIT ${limitNum}`;
    }
    return updated;
  });
  return translated.join(';');
}
