import React, { useEffect, useMemo, useState } from 'react';
import { Code2, Play, Plus, Trash2 } from 'lucide-react';
import { DatabaseTableMeta, SqlDialect } from '../types/sql';

interface VisualQueryBuilderProps {
  schema: DatabaseTableMeta[];
  dialect: SqlDialect;
  onRunSql: (sql: string) => void;
  onSendToEditor: (sql: string) => void;
}

interface JoinClause {
  id: string;
  type: 'INNER JOIN' | 'LEFT JOIN' | 'RIGHT JOIN';
  table: string;
  leftExpr: string;
  rightCol: string;
}

interface WhereClause {
  id: string;
  column: string;
  operator: '=' | '!=' | '>' | '<' | '>=' | '<=' | 'LIKE' | 'IS NULL' | 'IS NOT NULL';
  value: string;
}

interface SelectedColumn {
  expr: string;
  aggregate: '' | 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';
  alias: string;
}

export const VisualQueryBuilder: React.FC<VisualQueryBuilderProps> = ({
  schema,
  dialect,
  onRunSql,
  onSendToEditor,
}) => {
  const [baseTable, setBaseTable] = useState<string>('');
  const [joins, setJoins] = useState<JoinClause[]>([]);
  const [selectedCols, setSelectedCols] = useState<SelectedColumn[]>([]);
  const [wheres, setWheres] = useState<WhereClause[]>([]);
  const [groupByCols, setGroupByCols] = useState<string[]>([]);
  const [orderByCol, setOrderByCol] = useState<string>('');
  const [orderDir, setOrderDir] = useState<'ASC' | 'DESC'>('ASC');
  const [limit, setLimit] = useState<string>('25');

  useEffect(() => {
    if (!schema.length) return;
    const first = schema[0];
    setBaseTable(first.name);
    setJoins([]);
    setSelectedCols(
      first.columns.slice(0, 4).map((c) => ({
        expr: `${first.name}.${c.name}`,
        aggregate: '',
        alias: '',
      }))
    );
    setWheres([]);
    setGroupByCols([]);
    setOrderByCol('');
  }, [schema]);

  const activeTables = useMemo(() => {
    const names = [baseTable, ...joins.map((j) => j.table)].filter(Boolean);
    return Array.from(new Set(names));
  }, [baseTable, joins]);

  const availableColumns = useMemo(() => {
    const list: string[] = [];
    for (const tName of activeTables) {
      const t = schema.find((m) => m.name === tName);
      if (t) {
        for (const c of t.columns) {
          list.push(`${t.name}.${c.name}`);
        }
      }
    }
    return list;
  }, [activeTables, schema]);

  const addJoin = () => {
    const unused = schema.find((t) => !activeTables.includes(t.name)) ?? schema[0];
    if (!unused) return;

    // Try to auto-match a foreign key between active tables and unused table
    let leftExpr = `${baseTable}.id`;
    let rightCol = unused.columns[0]?.name ?? 'id';

    for (const tName of activeTables) {
      const tMeta = schema.find((m) => m.name === tName);
      const fk = tMeta?.columns.find((c) => c.fk?.table === unused.name);
      if (fk && fk.fk) {
        leftExpr = `${tName}.${fk.name}`;
        rightCol = fk.fk.to;
        break;
      }
      const reverseFk = unused.columns.find((c) => c.fk?.table === tName);
      if (reverseFk && reverseFk.fk) {
        leftExpr = `${tName}.${reverseFk.fk.to}`;
        rightCol = reverseFk.name;
        break;
      }
    }

    setJoins((prev) => [
      ...prev,
      {
        id: `j-${Date.now()}`,
        type: 'INNER JOIN',
        table: unused.name,
        leftExpr,
        rightCol,
      },
    ]);
  };

  const toggleColumn = (colExpr: string) => {
    setSelectedCols((prev) => {
      const exists = prev.find((c) => c.expr === colExpr && !c.aggregate);
      if (exists) {
        return prev.filter((c) => !(c.expr === colExpr && !c.aggregate));
      }
      return [...prev, { expr: colExpr, aggregate: '', alias: '' }];
    });
  };

  const generatedSql = useMemo(() => {
    if (!baseTable) return '';
    const limitNum = Number(limit);

    if (dialect === 'mongodb') {
      const stripTbl = (expr: string) => expr.includes('.') ? expr.split('.').slice(1).join('.') : expr;

      const filterParts: string[] = [];
      for (const w of wheres) {
        const col = stripTbl(w.column);
        if (w.operator === 'IS NULL') filterParts.push(`${col}: null`);
        else if (w.operator === 'IS NOT NULL') filterParts.push(`${col}: { $ne: null }`);
        else {
          const trimmedVal = w.value.trim();
          const isNum = trimmedVal !== '' && !Number.isNaN(Number(trimmedVal));
          const lit = isNum ? trimmedVal : `'${trimmedVal.replace(/'/g, "\\'")}'`;
          const opMap: Record<string, string> = {
            '=': lit,
            '!=': `{ $ne: ${lit} }`,
            '>': `{ $gt: ${lit} }`,
            '<': `{ $lt: ${lit} }`,
            '>=': `{ $gte: ${lit} }`,
            '<=': `{ $lte: ${lit} }`,
            LIKE: `{ $regex: '${trimmedVal.replace(/%/g, '').replace(/'/g, "\\'")}' }`,
          };
          filterParts.push(`${col}: ${opMap[w.operator] ?? lit}`);
        }
      }
      const filterStr = filterParts.length ? `{ ${filterParts.join(', ')} }` : '{}';

      if (groupByCols.length > 0 || selectedCols.some((c) => c.aggregate)) {
        const stages: string[] = [];
        if (filterParts.length) stages.push(`  { $match: ${filterStr} }`);
        const grpId = groupByCols.length ? `'$${stripTbl(groupByCols[0])}'` : 'null';
        const grpFields = [`_id: ${grpId}`];
        for (const sc of selectedCols) {
          if (!sc.aggregate) continue;
          const col = stripTbl(sc.expr);
          const alias = sc.alias.trim() || `${sc.aggregate.toLowerCase()}_${col}`;
          if (sc.aggregate === 'COUNT') grpFields.push(`${alias}: { $sum: 1 }`);
          else grpFields.push(`${alias}: { $${sc.aggregate.toLowerCase()}: '$${col}' }`);
        }
        stages.push(`  { $group: { ${grpFields.join(', ')} } }`);
        if (orderByCol) {
          stages.push(`  { $sort: { ${stripTbl(orderByCol)}: ${orderDir === 'DESC' ? -1 : 1} } }`);
        }
        if (limitNum > 0) stages.push(`  { $limit: ${limitNum} }`);
        return `db.${baseTable}.aggregate([\n${stages.join(',\n')}\n]);`;
      }

      const projFields = selectedCols.map((c) => `${stripTbl(c.expr)}: 1`).join(', ');
      const projArg = projFields ? `, { ${projFields} }` : '';
      let query = `db.${baseTable}.find(${filterStr}${projArg})`;
      if (orderByCol) {
        query += `\n  .sort({ ${stripTbl(orderByCol)}: ${orderDir === 'DESC' ? -1 : 1} })`;
      }
      if (limitNum > 0) query += `\n  .limit(${limitNum})`;
      return `${query};`;
    }

    const selectList =
      selectedCols.length > 0
        ? selectedCols
            .map((c) => {
              const core = c.aggregate ? `${c.aggregate}(${c.expr})` : c.expr;
              return c.alias.trim() ? `${core} AS ${c.alias.trim()}` : core;
            })
            .join(',\n  ')
        : '*';

    const useTop = dialect === 'mssql' && limitNum > 0;
    const selectClause = useTop ? `SELECT TOP ${limitNum}\n  ${selectList}` : `SELECT\n  ${selectList}`;

    const lines = [selectClause, `FROM ${baseTable}`];

    for (const j of joins) {
      lines.push(`${j.type} ${j.table} ON ${j.leftExpr} = ${j.table}.${j.rightCol}`);
    }

    if (wheres.length > 0) {
      const conds = wheres.map((w) => {
        if (w.operator === 'IS NULL' || w.operator === 'IS NOT NULL') {
          return `${w.column} ${w.operator}`;
        }
        const trimmedVal = w.value.trim();
        const isNum = trimmedVal !== '' && !Number.isNaN(Number(trimmedVal));
        const formattedVal = isNum ? trimmedVal : `'${trimmedVal.replace(/'/g, "''")}'`;
        return `${w.column} ${w.operator} ${formattedVal}`;
      });
      lines.push(`WHERE ${conds.join('\n  AND ')}`);
    }

    if (groupByCols.length > 0) {
      lines.push(`GROUP BY ${groupByCols.join(', ')}`);
    }

    if (orderByCol) {
      lines.push(`ORDER BY ${orderByCol} ${orderDir}`);
    }

    if (!useTop && limitNum > 0) {
      lines.push(`LIMIT ${limitNum}`);
    }

    return `${lines.join('\n')};`;
  }, [baseTable, selectedCols, joins, wheres, groupByCols, orderByCol, orderDir, limit, dialect]);

  return (
    <div className="flex flex-col h-full overflow-auto p-4 gap-4 bg-[#F8FAFC] dark:bg-[#0B0F15]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Визуальный конструктор SQL-запросов
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Собирайте SELECT, JOIN, WHERE, GROUP BY и сортировку без ручного ввода — SQL обновляется мгновенно.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSendToEditor(generatedSql)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Открыть в редакторе</span>
          </button>
          <button
            type="button"
            onClick={() => onRunSql(generatedSql)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Выполнить запрос</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Configuration Column */}
        <div className="lg:col-span-7 space-y-4">
          {/* 1. Base Table & Joins */}
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141A23] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                1. Источник данных (FROM и JOIN)
              </span>
              <button
                type="button"
                onClick={addJoin}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Добавить JOIN</span>
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono text-blue-600 dark:text-sky-400 font-semibold w-12">FROM</span>
              <select
                value={baseTable}
                onChange={(e) => {
                  const tbl = e.target.value;
                  setBaseTable(tbl);
                  setJoins([]);
                  const m = schema.find((t) => t.name === tbl);
                  setSelectedCols(
                    (m?.columns ?? []).slice(0, 4).map((c) => ({
                      expr: `${tbl}.${c.name}`,
                      aggregate: '',
                      alias: '',
                    }))
                  );
                }}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs flex-1"
              >
                {schema.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({t.rowCount} стр.)
                  </option>
                ))}
              </select>
            </div>

            {joins.map((j) => {
              const jMeta = schema.find((t) => t.name === j.table);
              return (
                <div key={j.id} className="flex flex-wrap items-center gap-2 text-xs pl-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <select
                    value={j.type}
                    onChange={(e) =>
                      setJoins((prev) =>
                        prev.map((x) => (x.id === j.id ? { ...x, type: e.target.value as JoinClause['type'] } : x))
                      )
                    }
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                  >
                    <option value="INNER JOIN">INNER JOIN</option>
                    <option value="LEFT JOIN">LEFT JOIN</option>
                    <option value="RIGHT JOIN">RIGHT JOIN</option>
                  </select>

                  <select
                    value={j.table}
                    onChange={(e) => {
                      const nextTbl = e.target.value;
                      const m = schema.find((t) => t.name === nextTbl);
                      setJoins((prev) =>
                        prev.map((x) =>
                          x.id === j.id
                            ? { ...x, table: nextTbl, rightCol: m?.columns[0]?.name ?? 'id' }
                            : x
                        )
                      );
                    }}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                  >
                    {schema.map((t) => (
                      <option key={t.name} value={t.name}>{t.name}</option>
                    ))}
                  </select>

                  <span className="font-mono text-slate-400">ON</span>

                  <select
                    value={j.leftExpr}
                    onChange={(e) =>
                      setJoins((prev) =>
                        prev.map((x) => (x.id === j.id ? { ...x, leftExpr: e.target.value } : x))
                      )
                    }
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                  >
                    {availableColumns.map((col) => (
                      <option key={col} value={col}>{col}</option>
                    ))}
                  </select>

                  <span>=</span>

                  <select
                    value={j.rightCol}
                    onChange={(e) =>
                      setJoins((prev) =>
                        prev.map((x) => (x.id === j.id ? { ...x, rightCol: e.target.value } : x))
                      )
                    }
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                  >
                    {(jMeta?.columns ?? []).map((c) => (
                      <option key={c.name} value={c.name}>{j.table}.{c.name}</option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setJoins((prev) => prev.filter((x) => x.id !== j.id))}
                    className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* 2. Columns & Aggregates */}
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141A23] space-y-2.5">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 block">
              2. Столбцы и агрегаты (SELECT)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {availableColumns.map((col) => {
                const active = selectedCols.some((c) => c.expr === col && !c.aggregate);
                return (
                  <button
                    key={col}
                    type="button"
                    onClick={() => toggleColumn(col)}
                    className={`px-2 py-1 rounded font-mono text-[11px] border transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-sky-600 text-blue-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {col}
                  </button>
                );
              })}
            </div>

            {selectedCols.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                {selectedCols.map((sc, idx) => (
                  <div key={`${sc.expr}-${idx}`} className="flex items-center gap-2 text-xs">
                    <select
                      value={sc.aggregate}
                      onChange={(e) =>
                        setSelectedCols((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, aggregate: e.target.value as SelectedColumn['aggregate'] } : item
                          )
                        )
                      }
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[11px]"
                    >
                      <option value="">Значение</option>
                      <option value="COUNT">COUNT</option>
                      <option value="SUM">SUM</option>
                      <option value="AVG">AVG</option>
                      <option value="MIN">MIN</option>
                      <option value="MAX">MAX</option>
                    </select>
                    <span className="font-mono text-slate-700 dark:text-slate-200 truncate flex-1">
                      {sc.expr}
                    </span>
                    <input
                      type="text"
                      value={sc.alias}
                      onChange={(e) =>
                        setSelectedCols((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, alias: e.target.value } : item))
                        )
                      }
                      placeholder="AS псевдоним"
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px] w-32"
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedCols((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. WHERE + GROUP BY + ORDER BY */}
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141A23] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                3. Фильтры, группировка и сортировка
              </span>
              <button
                type="button"
                onClick={() => {
                  if (!availableColumns.length) return;
                  setWheres((prev) => [
                    ...prev,
                    { id: `w-${Date.now()}`, column: availableColumns[0], operator: '=', value: '' },
                  ]);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Условие WHERE</span>
              </button>
            </div>

            {wheres.map((w) => (
              <div key={w.id} className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={w.column}
                  onChange={(e) =>
                    setWheres((prev) => prev.map((x) => (x.id === w.id ? { ...x, column: e.target.value } : x)))
                  }
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                >
                  {availableColumns.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={w.operator}
                  onChange={(e) =>
                    setWheres((prev) =>
                      prev.map((x) =>
                        x.id === w.id ? { ...x, operator: e.target.value as WhereClause['operator'] } : x
                      )
                    )
                  }
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                >
                  {['=', '!=', '>', '<', '>=', '<=', 'LIKE', 'IS NULL', 'IS NOT NULL'].map((op) => (
                    <option key={op} value={op}>{op}</option>
                  ))}
                </select>
                {w.operator !== 'IS NULL' && w.operator !== 'IS NOT NULL' && (
                  <input
                    type="text"
                    value={w.value}
                    onChange={(e) =>
                      setWheres((prev) => prev.map((x) => (x.id === w.id ? { ...x, value: e.target.value } : x)))
                    }
                    placeholder="Значение..."
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs flex-1 min-w-[110px]"
                  />
                )}
                <button
                  type="button"
                  onClick={() => setWheres((prev) => prev.filter((x) => x.id !== w.id))}
                  className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">GROUP BY</label>
                <select
                  value={groupByCols[0] ?? ''}
                  onChange={(e) => setGroupByCols(e.target.value ? [e.target.value] : [])}
                  className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                >
                  <option value="">Без группировки</option>
                  {availableColumns.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">ORDER BY</label>
                <div className="flex gap-1">
                  <select
                    value={orderByCol}
                    onChange={(e) => setOrderByCol(e.target.value)}
                    className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                  >
                    <option value="">Без сортировки</option>
                    {availableColumns.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setOrderDir((d) => (d === 'ASC' ? 'DESC' : 'ASC'))}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 font-mono text-[11px] cursor-pointer"
                  >
                    {orderDir}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  {dialect === 'mssql' ? 'TOP' : 'LIMIT'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                  className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs tabular-nums"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Live SQL Preview */}
        <div className="lg:col-span-5 flex flex-col border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#141A23] overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19212D] flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Сгенерированный SQL ({dialect.toUpperCase()})
            </span>
          </div>
          <pre className="p-3.5 font-mono text-xs leading-relaxed text-slate-800 dark:text-sky-200 whitespace-pre-wrap flex-1 overflow-auto">
            {generatedSql}
          </pre>
        </div>
      </div>
    </div>
  );
};
