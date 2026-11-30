import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, Link2, RotateCcw, Table2 } from 'lucide-react';
import { DatabasePreset, DatabaseTableMeta } from '../types/sql';

interface ErDiagramViewProps {
  schema: DatabaseTableMeta[];
  preset: DatabasePreset;
  onInsertSql: (sql: string) => void;
}

interface NodePos {
  x: number;
  y: number;
}

const CARD_WIDTH = 246;
const HEADER_HEIGHT = 36;
const ROW_HEIGHT = 24;

export const ErDiagramView: React.FC<ErDiagramViewProps> = ({ schema, preset, onInsertSql }) => {
  const [positions, setPositions] = useState<Record<string, NodePos>>({});
  const [hoveredTable, setHoveredTable] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{
    table: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const computeDefaultPositions = useMemo(() => {
    return () => {
      const next: Record<string, NodePos> = {};
      schema.forEach((tbl, idx) => {
        const presetPos = preset.layoutPositions?.[tbl.name];
        if (presetPos) {
          next[tbl.name] = { ...presetPos };
        } else {
          const col = idx % 3;
          const row = Math.floor(idx / 3);
          next[tbl.name] = { x: 36 + col * 290, y: 36 + row * 250 };
        }
      });
      return next;
    };
  }, [schema, preset]);

  useEffect(() => {
    setPositions(computeDefaultPositions());
  }, [computeDefaultPositions]);

  const edges = useMemo(() => {
    const list: {
      id: string;
      fromTable: string;
      fromCol: string;
      fromColIdx: number;
      toTable: string;
      toCol: string;
      toColIdx: number;
    }[] = [];

    schema.forEach((tbl) => {
      tbl.columns.forEach((col, colIdx) => {
        if (col.fk) {
          const targetTable = schema.find((t) => t.name === col.fk!.table);
          const toColIdx = targetTable
            ? Math.max(0, targetTable.columns.findIndex((c) => c.name === col.fk!.to))
            : 0;
          list.push({
            id: `${tbl.name}.${col.name}->${col.fk.table}.${col.fk.to}`,
            fromTable: tbl.name,
            fromCol: col.name,
            fromColIdx: colIdx,
            toTable: col.fk.table,
            toCol: col.fk.to,
            toColIdx,
          });
        }
      });
    });
    return list;
  }, [schema]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragging || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(12, e.clientX - rect.left + containerRef.current.scrollLeft - dragging.offsetX);
    const y = Math.max(12, e.clientY - rect.top + containerRef.current.scrollTop - dragging.offsetY);
    setPositions((prev) => ({
      ...prev,
      [dragging.table]: { x, y },
    }));
  };

  const handleMouseUp = () => setDragging(null);

  const canvasHeight = useMemo(() => {
    let maxY = 520;
    schema.forEach((tbl) => {
      const p = positions[tbl.name];
      if (p) {
        const bottom = p.y + HEADER_HEIGHT + tbl.columns.length * ROW_HEIGHT + 40;
        if (bottom > maxY) maxY = bottom;
      }
    });
    return maxY;
  }, [schema, positions]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141A23]">
        <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            Схема: {preset.name}
          </span>
          <span aria-hidden="true">·</span>
          <span>{preset.normalizationLevel}</span>
          <span aria-hidden="true">·</span>
          <span className="text-slate-500">Перетаскивайте таблицы · клик по столбцу вставит имя в редактор</span>
        </div>
        <button
          type="button"
          onClick={() => setPositions(computeDefaultPositions())}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Сбросить макет</span>
        </button>
      </div>

      <div
        ref={containerRef}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className="relative flex-1 overflow-auto bg-[#F8FAFC] dark:bg-[#0B0F15] select-none"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(148,163,184,0.22) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        <div className="relative min-w-[960px]" style={{ height: canvasHeight }}>
          {/* SVG Relationship Lines */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none">
            <defs>
              <marker
                id="fk-arrow"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0,1 L7,4 L0,7 Z" className="fill-blue-500 dark:fill-sky-400" />
              </marker>
              <marker
                id="fk-arrow-muted"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0,1 L7,4 L0,7 Z" className="fill-slate-400 dark:fill-slate-600" />
              </marker>
            </defs>

            {edges.map((edge) => {
              const fromPos = positions[edge.fromTable];
              const toPos = positions[edge.toTable];
              if (!fromPos || !toPos) return null;

              const isHighlighted =
                hoveredTable === edge.fromTable || hoveredTable === edge.toTable;

              const y1 = fromPos.y + HEADER_HEIGHT + edge.fromColIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
              const y2 = toPos.y + HEADER_HEIGHT + edge.toColIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

              // Self-referencing loop
              if (edge.fromTable === edge.toTable) {
                const xStart = fromPos.x + CARD_WIDTH;
                const d = `M ${xStart} ${y1} C ${xStart + 48} ${y1}, ${xStart + 48} ${y2}, ${xStart} ${y2}`;
                return (
                  <path
                    key={edge.id}
                    d={d}
                    fill="none"
                    strokeWidth={isHighlighted ? 2.2 : 1.5}
                    className={
                      isHighlighted
                        ? 'stroke-blue-500 dark:stroke-sky-400'
                        : 'stroke-slate-400/70 dark:stroke-slate-600'
                    }
                    markerEnd={isHighlighted ? 'url(#fk-arrow)' : 'url(#fk-arrow-muted)'}
                  />
                );
              }

              const fromCenter = fromPos.x + CARD_WIDTH / 2;
              const toCenter = toPos.x + CARD_WIDTH / 2;
              const x1 = fromCenter <= toCenter ? fromPos.x + CARD_WIDTH : fromPos.x;
              const x2 = fromCenter <= toCenter ? toPos.x : toPos.x + CARD_WIDTH;
              const dx = Math.max(45, Math.abs(x2 - x1) * 0.45);
              const cx1 = fromCenter <= toCenter ? x1 + dx : x1 - dx;
              const cx2 = fromCenter <= toCenter ? x2 - dx : x2 + dx;

              const d = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;

              return (
                <g key={edge.id}>
                  <path
                    d={d}
                    fill="none"
                    strokeWidth={isHighlighted ? 2.2 : 1.4}
                    strokeDasharray={isHighlighted ? undefined : '4 3'}
                    className={
                      isHighlighted
                        ? 'stroke-blue-500 dark:stroke-sky-400'
                        : 'stroke-slate-400/70 dark:stroke-slate-600'
                    }
                    markerEnd={isHighlighted ? 'url(#fk-arrow)' : 'url(#fk-arrow-muted)'}
                  />
                  <circle
                    cx={x1}
                    cy={y1}
                    r={3}
                    className={
                      isHighlighted
                        ? 'fill-blue-500 dark:fill-sky-400'
                        : 'fill-slate-400 dark:fill-slate-600'
                    }
                  />
                </g>
              );
            })}
          </svg>

          {/* Table Cards */}
          {schema.map((tbl) => {
            const pos = positions[tbl.name] ?? { x: 40, y: 40 };
            const isRelated =
              hoveredTable === tbl.name ||
              edges.some(
                (e) =>
                  (e.fromTable === hoveredTable && e.toTable === tbl.name) ||
                  (e.toTable === hoveredTable && e.fromTable === tbl.name)
              );

            return (
              <div
                key={tbl.name}
                style={{ left: pos.x, top: pos.y, width: CARD_WIDTH }}
                onMouseEnter={() => setHoveredTable(tbl.name)}
                onMouseLeave={() => setHoveredTable(null)}
                className={`absolute rounded-lg border bg-white dark:bg-[#141A23] shadow-sm transition-colors ${
                  isRelated
                    ? 'border-blue-500 dark:border-sky-400 ring-1 ring-blue-500/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Drag Handle Header */}
                <div
                  onMouseDown={(e) => {
                    if (!containerRef.current) return;
                    const rect = containerRef.current.getBoundingClientRect();
                    const pointerX = e.clientX - rect.left + containerRef.current.scrollLeft;
                    const pointerY = e.clientY - rect.top + containerRef.current.scrollTop;
                    setDragging({
                      table: tbl.name,
                      offsetX: pointerX - pos.x,
                      offsetY: pointerY - pos.y,
                    });
                  }}
                  className="h-9 px-3 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19212D] rounded-t-lg cursor-grab active:cursor-grabbing"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Table2 className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {tbl.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onInsertSql(`SELECT * FROM ${tbl.name} LIMIT 20;`);
                    }}
                    className="text-[11px] font-mono text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-400 tabular-nums cursor-pointer"
                    title="Вставить SELECT * FROM таблицу"
                  >
                    {tbl.rowCount} стр.
                  </button>
                </div>

                {/* Columns */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {tbl.columns.map((col) => (
                    <button
                      key={col.name}
                      type="button"
                      onClick={() => onInsertSql(`${tbl.name}.${col.name}`)}
                      className="w-full h-6 px-2.5 flex items-center justify-between gap-2 text-left hover:bg-blue-50/70 dark:hover:bg-blue-950/30 transition-colors cursor-pointer"
                      title={
                        col.fk
                          ? `Внешний ключ → ${col.fk.table}.${col.fk.to}`
                          : `Вставить ${tbl.name}.${col.name}`
                      }
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {col.pk ? (
                          <KeyRound className="w-3 h-3 text-amber-500 shrink-0" />
                        ) : col.fk ? (
                          <Link2 className="w-3 h-3 text-blue-500 dark:text-sky-400 shrink-0" />
                        ) : (
                          <span className="w-3 shrink-0" />
                        )}
                        <span
                          className={`font-mono text-[11.5px] truncate ${
                            col.pk
                              ? 'font-semibold text-slate-900 dark:text-white'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {col.name}
                        </span>
                      </div>
                      <span className="font-mono text-[10.5px] text-slate-400 dark:text-slate-500 shrink-0">
                        {col.type}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
