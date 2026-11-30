import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { buildJoinSimulation, JoinKind, JoinSimulationData } from '../engine/joinVisualizer';
import { sqliteEngine } from '../engine/sqliteEngine';
import { DatabaseTableMeta, SqlDialect } from '../types/sql';

interface JoinVisualizerViewProps {
  schema: DatabaseTableMeta[];
  dbId: string;
  dialect: SqlDialect;
  onInsertSql: (sql: string) => void;
}

const JOIN_KINDS: { id: JoinKind; label: string; desc: string }[] = [
  { id: 'INNER', label: 'INNER JOIN', desc: 'Только строки, у которых есть совпадение в обеих таблицах.' },
  { id: 'LEFT', label: 'LEFT JOIN', desc: 'Все строки левой таблицы + совпадения справа (иначе NULL).' },
  { id: 'RIGHT', label: 'RIGHT JOIN', desc: 'Все строки правой таблицы + совпадения слева (иначе NULL).' },
  { id: 'FULL', label: 'FULL OUTER JOIN', desc: 'Все строки обеих таблиц; отсутствующие пары дополняются NULL.' },
  { id: 'CROSS', label: 'CROSS JOIN', desc: 'Декартово произведение: каждая строка слева сопоставляется с каждой справа.' },
];

export const JoinVisualizerView: React.FC<JoinVisualizerViewProps> = ({
  schema,
  dbId,
  onInsertSql,
}) => {
  const [leftTable, setLeftTable] = useState<string>('');
  const [rightTable, setRightTable] = useState<string>('');
  const [leftKey, setLeftKey] = useState<string>('');
  const [rightKey, setRightKey] = useState<string>('');
  const [joinType, setJoinType] = useState<JoinKind>('LEFT');
  const [simData, setSimData] = useState<JoinSimulationData | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  // Auto-pick sensible pair of tables with FK relationship when DB/schema changes
  useEffect(() => {
    if (!schema.length) return;
    let pickedLeft = schema[0].name;
    let pickedRight = schema[Math.min(1, schema.length - 1)].name;
    let pickedLKey = schema[0].columns[0]?.name ?? 'id';
    let pickedRKey = schema[Math.min(1, schema.length - 1)].columns[0]?.name ?? 'id';

    for (const tbl of schema) {
      const fkCol = tbl.columns.find((c) => c.fk && c.fk.table !== tbl.name);
      if (fkCol && fkCol.fk) {
        pickedLeft = tbl.name;
        pickedLKey = fkCol.name;
        pickedRight = fkCol.fk.table;
        pickedRKey = fkCol.fk.to;
        break;
      }
    }

    setLeftTable(pickedLeft);
    setRightTable(pickedRight);
    setLeftKey(pickedLKey);
    setRightKey(pickedRKey);
  }, [schema, dbId]);

  const leftMeta = useMemo(() => schema.find((t) => t.name === leftTable), [schema, leftTable]);
  const rightMeta = useMemo(() => schema.find((t) => t.name === rightTable), [schema, rightTable]);

  // Run simulation builder whenever selection changes
  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!leftTable || !rightTable || !leftKey || !rightKey) return;
      const lRes = await sqliteEngine.execute(`SELECT * FROM "${leftTable}" LIMIT 8;`, 'sqlite');
      const rRes = await sqliteEngine.execute(`SELECT * FROM "${rightTable}" LIMIT 8;`, 'sqlite');
      if (cancelled || !lRes.ok || !rRes.ok) return;

      const lCols = lRes.results[0]?.columns ?? [];
      const rCols = rRes.results[0]?.columns ?? [];
      const lRows = (lRes.results[0]?.values ?? []).map((vals) => {
        const o: Record<string, string | number | null> = {};
        lCols.forEach((c, i) => (o[c] = vals[i] instanceof Uint8Array ? '[BLOB]' : (vals[i] as string | number | null)));
        return o;
      });
      const rRows = (rRes.results[0]?.values ?? []).map((vals) => {
        const o: Record<string, string | number | null> = {};
        rCols.forEach((c, i) => (o[c] = vals[i] instanceof Uint8Array ? '[BLOB]' : (vals[i] as string | number | null)));
        return o;
      });

      const data = buildJoinSimulation(
        leftTable,
        rightTable,
        leftKey,
        rightKey,
        joinType,
        lCols,
        rCols,
        lRows,
        rRows
      );
      setSimData(data);
      setStepIdx(0);
      setPlaying(false);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [leftTable, rightTable, leftKey, rightKey, joinType, dbId]);

  // Playback timer
  useEffect(() => {
    if (!playing || !simData) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= simData.frames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 320);
    return () => window.clearInterval(timer);
  }, [playing, simData]);

  const currentFrame = simData?.frames[stepIdx] ?? null;

  const generatedSql =
    joinType === 'CROSS'
      ? `SELECT *\nFROM ${leftTable} l\nCROSS JOIN ${rightTable} r;`
      : `SELECT *\nFROM ${leftTable} l\n${joinType} JOIN ${rightTable} r ON l.${leftKey} = r.${rightKey};`;

  // Pick compact display columns (up to 3 per side so UI stays crisp)
  const displayLeftCols = useMemo(() => {
    if (!simData) return [];
    const cols = simData.leftColumns;
    const picked = [leftKey, ...cols.filter((c) => c !== leftKey)].slice(0, 3);
    return picked;
  }, [simData, leftKey]);

  const displayRightCols = useMemo(() => {
    if (!simData) return [];
    const cols = simData.rightColumns;
    const picked = [rightKey, ...cols.filter((c) => c !== rightKey)].slice(0, 3);
    return picked;
  }, [simData, rightKey]);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Configuration Controls */}
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#141A23] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">Левая:</span>
            <select
              value={leftTable}
              onChange={(e) => {
                const name = e.target.value;
                setLeftTable(name);
                const m = schema.find((t) => t.name === name);
                if (m?.columns[0]) setLeftKey(m.columns[0].name);
              }}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
            >
              {schema.map((t) => (
                <option key={t.name} value={t.name}>{t.name}</option>
              ))}
            </select>
            {joinType !== 'CROSS' && (
              <select
                value={leftKey}
                onChange={(e) => setLeftKey(e.target.value)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
              >
                {(leftMeta?.columns ?? []).map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800">
            {JOIN_KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setJoinType(k.id)}
                className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  joinType === k.id
                    ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-sky-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {k.id}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">Правая:</span>
            <select
              value={rightTable}
              onChange={(e) => {
                const name = e.target.value;
                setRightTable(name);
                const m = schema.find((t) => t.name === name);
                if (m?.columns[0]) setRightKey(m.columns[0].name);
              }}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
            >
              {schema.map((t) => (
                <option key={t.name} value={t.name}>{t.name}</option>
              ))}
            </select>
            {joinType !== 'CROSS' && (
              <select
                value={rightKey}
                onChange={(e) => setRightKey(e.target.value)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
              >
                {(rightMeta?.columns ?? []).map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onInsertSql(generatedSql)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 text-blue-700 dark:text-sky-300 text-xs font-medium hover:bg-blue-100 dark:hover:bg-sky-900/50 cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Вставить этот JOIN в редактор</span>
        </button>
      </div>

      {/* Step Playback Bar + Venn */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F141B] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <JoinVennDiagram kind={joinType} />
          <div className="text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-100">
              {JOIN_KINDS.find((k) => k.id === joinType)?.label}
            </div>
            <div className="text-slate-500 dark:text-slate-400">
              {currentFrame?.description ?? 'Подготовка шагов...'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx((p) => Math.max(0, p - 1));
            }}
            disabled={stepIdx === 0}
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            title="Шаг назад"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!simData) return;
              if (stepIdx >= simData.frames.length - 1) setStepIdx(0);
              setPlaying((p) => !p);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{playing ? 'Пауза' : 'Анимация'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              if (simData) setStepIdx((p) => Math.min(simData.frames.length - 1, p + 1));
            }}
            disabled={!simData || stepIdx >= simData.frames.length - 1}
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            title="Шаг вперёд"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(simData ? simData.frames.length - 1 : 0);
            }}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            В конец
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Сброс к шагу 1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <span className="ml-1 text-xs font-mono text-slate-500 tabular-nums">
            {simData ? `${stepIdx + 1}/${simData.frames.length}` : '0/0'}
          </span>
        </div>
      </div>

      {/* 3-Column Visual Stage: Left Table | Right Table | Result Table */}
      <div className="flex-1 overflow-auto p-3 grid grid-cols-1 lg:grid-cols-12 gap-3 bg-[#F8FAFC] dark:bg-[#0B0F15]">
        {/* Left Table */}
        <div className="lg:col-span-3 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#141A23] overflow-hidden flex flex-col">
          <div className="px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19212D] text-xs font-semibold flex justify-between">
            <span className="font-mono">{leftTable} (L)</span>
            <span className="text-slate-400 tabular-nums">{simData?.leftRows.length ?? 0}</span>
          </div>
          <div className="overflow-auto flex-1">
            <table className="w-full text-[11px] font-mono">
              <thead className="bg-slate-50/70 dark:bg-slate-900/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  {displayLeftCols.map((c) => (
                    <th key={c} className="px-2 py-1 text-left font-medium truncate">
                      {c === leftKey ? `${c}*` : c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {(simData?.leftRows ?? []).map((row, idx) => {
                  const isActive = currentFrame?.leftIndex === idx;
                  const isMatched = isActive && currentFrame?.matched;
                  return (
                    <tr
                      key={idx}
                      className={
                        isMatched
                          ? 'bg-emerald-100/90 dark:bg-emerald-900/40 text-emerald-950 dark:text-emerald-100'
                          : isActive
                            ? 'bg-amber-100/80 dark:bg-amber-900/35'
                            : ''
                      }
                    >
                      {displayLeftCols.map((c) => (
                        <td key={c} className="px-2 py-1 truncate max-w-[100px]">
                          {row[c] === null ? <span className="text-slate-400 italic">NULL</span> : String(row[c])}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Table */}
        <div className="lg:col-span-3 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#141A23] overflow-hidden flex flex-col">
          <div className="px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19212D] text-xs font-semibold flex justify-between">
            <span className="font-mono">{rightTable} (R)</span>
            <span className="text-slate-400 tabular-nums">{simData?.rightRows.length ?? 0}</span>
          </div>
          <div className="overflow-auto flex-1">
            <table className="w-full text-[11px] font-mono">
              <thead className="bg-slate-50/70 dark:bg-slate-900/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  {displayRightCols.map((c) => (
                    <th key={c} className="px-2 py-1 text-left font-medium truncate">
                      {c === rightKey ? `${c}*` : c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {(simData?.rightRows ?? []).map((row, idx) => {
                  const isActive = currentFrame?.rightIndex === idx;
                  const isMatched = isActive && currentFrame?.matched;
                  return (
                    <tr
                      key={idx}
                      className={
                        isMatched
                          ? 'bg-emerald-100/90 dark:bg-emerald-900/40 text-emerald-950 dark:text-emerald-100'
                          : isActive
                            ? 'bg-amber-100/80 dark:bg-amber-900/35'
                            : ''
                      }
                    >
                      {displayRightCols.map((c) => (
                        <td key={c} className="px-2 py-1 truncate max-w-[100px]">
                          {row[c] === null ? <span className="text-slate-400 italic">NULL</span> : String(row[c])}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Accumulated Output Table */}
        <div className="lg:col-span-6 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#141A23] overflow-hidden flex flex-col">
          <div className="px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19212D] text-xs font-semibold flex justify-between">
            <span>Промежуточный результат соединения</span>
            <span className="font-mono text-blue-600 dark:text-sky-400 tabular-nums">
              Строк: {currentFrame?.accumulatedRows.length ?? 0}
            </span>
          </div>
          <div className="overflow-auto flex-1">
            <table className="w-full text-[11px] font-mono">
              <thead className="bg-slate-50/70 dark:bg-slate-900/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  {displayLeftCols.map((c) => (
                    <th key={`l-${c}`} className="px-2 py-1 text-left font-medium">L.{c}</th>
                  ))}
                  {displayRightCols.map((c) => (
                    <th key={`r-${c}`} className="px-2 py-1 text-left font-medium">R.{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {(currentFrame?.accumulatedRows ?? []).map((item, idx) => (
                  <tr
                    key={idx}
                    className={
                      item.kind === 'match'
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                        : 'bg-amber-50/50 dark:bg-amber-950/20'
                    }
                  >
                    {displayLeftCols.map((c) => (
                      <td key={`vl-${c}`} className="px-2 py-1 truncate max-w-[95px]">
                        {item.left === null || item.left[c] === null ? (
                          <span className="text-rose-500 dark:text-rose-400 italic">NULL</span>
                        ) : (
                          String(item.left[c])
                        )}
                      </td>
                    ))}
                    {displayRightCols.map((c) => (
                      <td key={`vr-${c}`} className="px-2 py-1 truncate max-w-[95px]">
                        {item.right === null || item.right[c] === null ? (
                          <span className="text-rose-500 dark:text-rose-400 italic">NULL</span>
                        ) : (
                          String(item.right[c])
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {(currentFrame?.accumulatedRows.length ?? 0) === 0 && (
                  <tr>
                    <td
                      colSpan={displayLeftCols.length + displayRightCols.length || 1}
                      className="px-3 py-6 text-center text-slate-400 font-sans text-xs"
                    >
                      Нажмите «Анимация» или «Шаг вперёд», чтобы увидеть сопоставление строк.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

const JoinVennDiagram: React.FC<{ kind: JoinKind }> = ({ kind }) => {
  const fillL = kind === 'LEFT' || kind === 'FULL' || kind === 'CROSS';
  const fillR = kind === 'RIGHT' || kind === 'FULL' || kind === 'CROSS';
  const fillCenter = true;

  return (
    <svg width="46" height="28" viewBox="0 0 46 28" className="shrink-0">
      <circle
        cx="17"
        cy="14"
        r="11"
        className={fillL ? 'fill-blue-500/35 stroke-blue-600 dark:stroke-sky-400' : 'fill-transparent stroke-slate-400 dark:stroke-slate-600'}
        strokeWidth="1.4"
      />
      <circle
        cx="29"
        cy="14"
        r="11"
        className={fillR ? 'fill-blue-500/35 stroke-blue-600 dark:stroke-sky-400' : 'fill-transparent stroke-slate-400 dark:stroke-slate-600'}
        strokeWidth="1.4"
      />
      {fillCenter && (
        <path
          d="M23 4.8 A11 11 0 0 1 23 23.2 A11 11 0 0 1 23 4.8 Z"
          className="fill-blue-600/65 dark:fill-sky-400/65"
        />
      )}
    </svg>
  );
};
