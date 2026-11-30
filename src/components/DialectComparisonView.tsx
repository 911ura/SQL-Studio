import React from 'react';
import { Check, Play, Scale } from 'lucide-react';
import dialectsData from '../data/dialects.json';
import { DialectComparisonFeature, DialectProfile, SqlDialect } from '../types/sql';

interface DialectComparisonViewProps {
  activeDialect: SqlDialect;
  onSelectDialect: (d: SqlDialect) => void;
  onTryInSandbox: (sql: string, dialect: SqlDialect) => void;
}

const PROFILES = dialectsData.profiles as DialectProfile[];
const MATRIX = dialectsData.matrix as DialectComparisonFeature[];

export const DialectComparisonView: React.FC<DialectComparisonViewProps> = ({
  activeDialect,
  onSelectDialect,
  onTryInSandbox,
}) => {
  return (
    <div className="flex-1 overflow-auto p-4 md:p-6 space-y-6 bg-[#F8FAFC] dark:bg-[#0B0F15]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Scale className="w-5 h-5 text-blue-600 dark:text-sky-400" />
            <span>Сравнение СУБД и диалектов SQL</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Изучите отличия SQLite, PostgreSQL, MySQL и MS SQL Server — выбирайте активный диалект и запускайте примеры в один клик.
          </p>
        </div>
      </div>

      {/* 5 DBMS Architecture Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {PROFILES.map((p) => {
          const isCurrent = p.id === activeDialect;
          return (
            <div
              key={p.id}
              className={`rounded-lg border p-4 flex flex-col justify-between bg-white dark:bg-[#141A23] transition-colors ${
                isCurrent
                  ? 'border-blue-500 dark:border-sky-400 ring-1 ring-blue-500/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</h3>
                  <button
                    type="button"
                    onClick={() => onSelectDialect(p.id)}
                    className={`px-2 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                      isCurrent
                        ? 'bg-blue-600 text-white'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isCurrent && <Check className="w-3 h-3" />}
                    <span>{isCurrent ? 'Выбран' : 'Выбрать'}</span>
                  </button>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300">{p.tagline}</p>

                <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                  <strong className="text-slate-700 dark:text-slate-200">Архитектура:</strong> {p.architecture}
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                    Сильные стороны
                  </div>
                  <ul className="text-[11.5px] text-slate-600 dark:text-slate-300 space-y-1 list-disc pl-4">
                    {p.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mb-1">
                    Ограничения
                  </div>
                  <ul className="text-[11.5px] text-slate-600 dark:text-slate-300 space-y-1 list-disc pl-4">
                    {p.limitations.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <strong className="text-slate-700 dark:text-slate-200">Где применяют:</strong> {p.bestFor}
              </div>
            </div>
          );
        })}
      </div>

      {/* Syntax Matrix Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141A23] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19212D]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Матрица различий SQL-синтаксиса (с интерактивным запуском)
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-slate-50 dark:bg-[#141A23] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Возможность</th>
                <th className="px-3.5 py-2.5 font-semibold">SQLite</th>
                <th className="px-3.5 py-2.5 font-semibold">PostgreSQL</th>
                <th className="px-3.5 py-2.5 font-semibold">MySQL</th>
                <th className="px-3.5 py-2.5 font-semibold">MS SQL (T-SQL)</th>
                <th className="px-3.5 py-2.5 font-semibold">MongoDB (MQL)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {MATRIX.map((row) => (
                <tr key={row.feature} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 align-top">
                  <td className="px-3.5 py-3 min-w-[200px]">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{row.feature}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{row.notes}</div>
                  </td>
                  {(['sqlite', 'postgresql', 'mysql', 'mssql', 'mongodb'] as const).map((d) => {
                    const tryCode = row.trySql?.[d];
                    return (
                      <td key={d} className="px-3.5 py-3 font-mono text-[11.5px] text-slate-700 dark:text-slate-300">
                        <div className="mb-1.5">{row[d]}</div>
                        {tryCode && (
                          <button
                            type="button"
                            onClick={() => onTryInSandbox(tryCode, d)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 dark:bg-sky-950/50 text-blue-700 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/60 font-sans text-[11px] font-medium cursor-pointer"
                          >
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>Проверить</span>
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
