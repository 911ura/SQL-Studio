import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Clock,
  Download,
  GitBranch,
  History,
  MinusCircle,
  Play,
  PlusCircle,
  Search,
  Star,
  Table as TableIcon,
} from 'lucide-react';
import {
  ExecutionOutcome,
  OutputTab,
  QueryHistoryEntry,
  QueryResultSet,
} from '../types/sql';

interface ResultsAndDiffViewProps {
  activeTab: OutputTab;
  outcome: ExecutionOutcome | null;
  history: QueryHistoryEntry[];
  onToggleFavorite: (id: string) => void;
  onLoadHistorySql: (sql: string, runNow: boolean) => void;
}

export const ResultsAndDiffView: React.FC<ResultsAndDiffViewProps> = ({
  activeTab,
  outcome,
  history,
  onToggleFavorite,
  onLoadHistorySql,
}) => {
  const [selectedResultIdx, setSelectedResultIdx] = useState(0);
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [filterText, setFilterText] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const activeResult: QueryResultSet | null = useMemo(() => {
    if (!outcome?.results?.length) return null;
    const idx = Math.min(selectedResultIdx, outcome.results.length - 1);
    return outcome.results[idx];
  }, [outcome, selectedResultIdx]);

  const sortedRows = useMemo(() => {
    if (!activeResult) return [];
    let rows = activeResult.values;
    if (filterText.trim()) {
      const q = filterText.toLowerCase();
      rows = rows.filter((row) => row.some((c) => String(c ?? '').toLowerCase().includes(q)));
    }
    if (sortCol === null) return rows;
    const col = sortCol;
    return [...rows].sort((a, b) => {
      const va = a[col];
      const vb = b[col];
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      return sortDir === 'asc'
        ? String(va).localeCompare(String(vb), 'ru')
        : String(vb).localeCompare(String(va), 'ru');
    });
  }, [activeResult, filterText, sortCol, sortDir]);

  const handleExportResults = (format: 'csv' | 'json' | 'markdown' | 'sql') => {
    if (!activeResult) return;
    const cols = activeResult.columns;
    const rows = sortedRows;
    let content = '';
    let ext = format === 'markdown' ? 'md' : format;

    if (format === 'csv') {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      content = [cols.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    } else if (format === 'json') {
      const objs = rows.map((r) => {
        const o: Record<string, unknown> = {};
        cols.forEach((c, i) => (o[c] = r[i]));
        return o;
      });
      content = JSON.stringify(objs, null, 2);
    } else if (format === 'markdown') {
      const header = `| ${cols.join(' | ')} |`;
      const sep = `| ${cols.map(() => '---').join(' | ')} |`;
      const body = rows.map((r) => `| ${r.map((c) => (c === null ? 'NULL' : String(c))).join(' | ')} |`);
      content = [header, sep, ...body].join('\n');
    } else if (format === 'sql') {
      const colList = cols.map((c) => `"${c}"`).join(', ');
      content = rows
        .map((r) => {
          const vals = r
            .map((v) =>
              v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`
            )
            .join(', ');
          return `INSERT INTO exported_table (${colList}) VALUES (${vals});`;
        })
        .join('\n');
    }

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `query_result.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (activeTab === 'history') {
    const filteredHistory = history.filter((item) => {
      if (onlyFavorites && !item.favorite) return false;
      if (historySearch.trim()) {
        const q = historySearch.toLowerCase();
        return item.sql.toLowerCase().includes(q) || item.dbName.toLowerCase().includes(q);
      }
      return true;
    });

    return (
      <div className="flex flex-col h-full">
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141A23] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Поиск по истории..."
                className="pl-8 pr-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setOnlyFavorites((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${
                onlyFavorites
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-amber-400 text-amber-500' : ''}`} />
              <span>Избранное</span>
            </button>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">Записей: {filteredHistory.length}</span>
        </div>

        <div className="flex-1 overflow-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {filteredHistory.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              <History className="w-6 h-6 mx-auto mb-2 opacity-60" />
              История запросов пуста. Выполните любой SQL-запрос, чтобы он появился здесь.
            </div>
          ) : (
            filteredHistory.map((item) => (
              <div
                key={item.id}
                className="px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    <span className={item.ok ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-rose-600 dark:text-rose-400 font-medium'}>
                      {item.ok ? 'Успешно' : 'Ошибка'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.dbName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.dialect.toUpperCase()}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{item.durationMs} мс</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{new Date(item.timestamp).toLocaleTimeString('ru-RU')}</span>
                  </div>
                  <pre className="font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words line-clamp-2">
                    {item.sql}
                  </pre>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(item.id)}
                    className="p-1.5 rounded hover:bg-slate-200/60 dark:hover:bg-slate-700 cursor-pointer"
                    title="В избранное"
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${
                        item.favorite ? 'fill-amber-400 text-amber-500' : 'text-slate-400'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadHistorySql(item.sql, false)}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    В редактор
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadHistorySql(item.sql, true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs cursor-pointer"
                    title="Повторить выполнение"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Повтор</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (activeTab === 'diff') {
    const diffs = outcome?.diffs ?? [];
    if (!diffs.length) {
      return (
        <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Выполните операцию изменения данных (<span className="font-mono">INSERT</span>,{' '}
          <span className="font-mono">UPDATE</span> или <span className="font-mono">DELETE</span>), чтобы увидеть
          наглядное сравнение строк <strong>До и После</strong>.
        </div>
      );
    }

    return (
      <div className="p-3 overflow-auto space-y-4">
        {diffs.map((tblDiff) => (
          <div
            key={tblDiff.tableName}
            className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#141A23] overflow-hidden"
          >
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19212D] flex items-center justify-between text-xs">
              <span className="font-semibold font-mono text-slate-900 dark:text-white">
                Таблица: {tblDiff.tableName}
              </span>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-emerald-600 dark:text-emerald-400">+{tblDiff.added.length} добавлено</span>
                <span className="text-amber-600 dark:text-amber-400">~{tblDiff.modified.length} изменено</span>
                <span className="text-rose-600 dark:text-rose-400">-{tblDiff.removed.length} удалено</span>
              </div>
            </div>

            <div className="p-3 space-y-3 text-xs">
              {tblDiff.added.map((row, idx) => (
                <div
                  key={`add-${idx}`}
                  className="p-2.5 rounded border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300 mb-1">
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Добавлена новая строка</span>
                  </div>
                  <div className="font-mono text-[11px] flex flex-wrap gap-x-4 gap-y-1 text-slate-700 dark:text-slate-200">
                    {Object.entries(row).map(([k, v]) => (
                      <span key={k}>
                        <span className="text-slate-400">{k}:</span>{' '}
                        <strong>{v === null ? 'NULL' : String(v)}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              ))}

              {tblDiff.modified.map((mod, idx) => (
                <div
                  key={`mod-${idx}`}
                  className="p-2.5 rounded border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20"
                >
                  <div className="font-semibold text-amber-800 dark:text-amber-300 mb-1.5 font-mono">
                    Изменена запись ({mod.keyLabel})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {mod.changes.map((ch) => (
                      <div
                        key={ch.column}
                        className="px-2.5 py-1.5 rounded bg-white dark:bg-[#0F141B] border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                      >
                        <span className="text-slate-500">{ch.column}: </span>
                        <span className="line-through text-rose-600 dark:text-rose-400">
                          {ch.before === null ? 'NULL' : String(ch.before)}
                        </span>
                        <span className="mx-1.5 text-slate-400">→</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {ch.after === null ? 'NULL' : String(ch.after)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {tblDiff.removed.map((row, idx) => (
                <div
                  key={`del-${idx}`}
                  className="p-2.5 rounded border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/25"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300 mb-1">
                    <MinusCircle className="w-3.5 h-3.5" />
                    <span>Удалена строка</span>
                  </div>
                  <div className="font-mono text-[11px] flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300 line-through">
                    {Object.entries(row).map(([k, v]) => (
                      <span key={k}>
                        {k}: {v === null ? 'NULL' : String(v)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (activeTab === 'explain') {
    const plan = outcome?.explainPlan ?? [];
    if (!plan.length) {
      return (
        <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Нажмите кнопку <strong>«План (Explain)»</strong> в редакторе, чтобы увидеть, как планировщик SQLite
          выполняет запрос (использует ли индексы или делает полный перебор таблицы).
        </div>
      );
    }

    return (
      <div className="p-3 overflow-auto space-y-2.5">
        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 mb-1">
          <GitBranch className="w-3.5 h-3.5 text-amber-500" />
          <span>План выполнения (EXPLAIN QUERY PLAN) для последнего запроса</span>
        </div>
        {plan.map((step) => {
          const badgeColor =
            step.operationType === 'index'
              ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
              : step.operationType === 'scan'
                ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';

          return (
            <div
              key={`${step.id}-${step.detail}`}
              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141A23]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {step.detail}
                </span>
                <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${badgeColor}`}>
                  {step.operationType === 'index'
                    ? 'Поиск по индексу'
                    : step.operationType === 'scan'
                      ? 'Полное сканирование'
                      : step.operationType === 'temp_btree'
                        ? 'Временная сортировка'
                        : 'Операция'}
                </span>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">{step.explanation}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{step.performanceHint}</p>
            </div>
          );
        })}
      </div>
    );
  }

  // Default: Results tab
  if (!outcome) {
    return (
      <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
        <TableIcon className="w-6 h-6 mx-auto mb-2 opacity-50" />
        Нажмите <strong>Выполнить (F5)</strong>, чтобы увидеть результаты запроса в таблице.
      </div>
    );
  }

  if (!outcome.ok && outcome.error) {
    return (
      <div className="p-4 overflow-auto">
        <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 p-4 space-y-2.5 max-w-3xl">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                {outcome.error.title}
              </h4>
              <p className="text-xs font-mono text-rose-700/80 dark:text-rose-300/80 mt-0.5">
                {outcome.error.rawMessage}
              </p>
            </div>
          </div>
          <div className="text-xs text-slate-800 dark:text-slate-200 space-y-1.5 pt-1">
            <p>
              <strong>Почему так нельзя:</strong> {outcome.error.whyWrong}
            </p>
            <p>
              <strong>Как исправить:</strong> {outcome.error.howToFix}
            </p>
            {outcome.error.example && (
              <pre className="mt-2 p-2.5 rounded bg-white dark:bg-[#0F141B] border border-rose-200 dark:border-rose-900/60 font-mono text-xs overflow-x-auto">
                {outcome.error.example}
              </pre>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Metrics + Transpilation Notes + Export Bar */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141A23] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300 tabular-nums">
          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Выполнено
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            {outcome.durationMs} мс
          </span>
          <span aria-hidden="true">·</span>
          {activeResult ? (
            <span>Строк: {sortedRows.length}</span>
          ) : (
            <span>Изменено строк: {outcome.rowsAffected}</span>
          )}
          {outcome.results.length > 1 && (
            <div className="flex items-center gap-1 ml-2">
              {outcome.results.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setSelectedResultIdx(i)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                    i === selectedResultIdx
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Набор #{i + 1}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeResult && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Фильтр..."
                className="pl-6 pr-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 w-36 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-1">
              <Download className="w-3.5 h-3.5 text-slate-400 mr-0.5" />
              {(['csv', 'json', 'markdown', 'sql'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => handleExportResults(fmt)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-mono uppercase cursor-pointer"
                >
                  {fmt === 'markdown' ? 'MD' : fmt}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Dialect Translation Notes */}
      {outcome.transpilationNotes.length > 0 && (
        <div className="px-3 py-1.5 bg-blue-50/70 dark:bg-sky-950/30 border-b border-blue-200/70 dark:border-sky-900/60 text-[11.5px] text-blue-800 dark:text-sky-200 flex flex-wrap gap-x-4 gap-y-1">
          <span className="font-semibold">Адаптация диалекта:</span>
          {outcome.transpilationNotes.map((n, i) => (
            <span key={i}>{n}</span>
          ))}
        </div>
      )}

      {/* Result Table or Non-Select Confirmation */}
      {activeResult ? (
        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-[#19212D] border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-2.5 py-2 text-right text-[11px] font-mono text-slate-400 w-10 border-r border-slate-200/70 dark:border-slate-800">
                  #
                </th>
                {activeResult.columns.map((col, idx) => (
                  <th
                    key={`${col}-${idx}`}
                    onClick={() => {
                      if (sortCol === idx) {
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      } else {
                        setSortCol(idx);
                        setSortDir('asc');
                      }
                    }}
                    className="px-3 py-2 text-left font-mono font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-200/60 dark:hover:bg-slate-800 whitespace-nowrap select-none"
                  >
                    <span className="inline-flex items-center gap-1">
                      <span>{col}</span>
                      <ArrowDownUp className="w-3 h-3 text-slate-400" />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono tabular-nums">
              {sortedRows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="hover:bg-blue-50/40 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="px-2.5 py-1.5 text-right text-[11px] text-slate-400 border-r border-slate-100 dark:border-slate-800/60">
                    {rIdx + 1}
                  </td>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`px-3 py-1.5 whitespace-nowrap max-w-[320px] truncate ${
                        typeof cell === 'number' ? 'text-right text-blue-700 dark:text-sky-300' : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {cell === null ? (
                        <span className="text-slate-400 dark:text-slate-500 italic">NULL</span>
                      ) : cell instanceof Uint8Array ? (
                        '[BLOB]'
                      ) : (
                        String(cell)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-6 text-xs text-slate-600 dark:text-slate-300 space-y-2">
          <p>
            Команда успешно выполнена (затронуто строк: <strong className="tabular-nums">{outcome.rowsAffected}</strong>).
          </p>
          {outcome.diffs.length > 0 && (
            <p className="text-blue-600 dark:text-sky-400">
              Переключитесь на вкладку <strong>«До / После»</strong>, чтобы посмотреть изменённые строки.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
