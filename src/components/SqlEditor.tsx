import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  PlaySquare,
  GitBranch,
  Save,
  Sparkles,
  CheckCircle2,
  RotateCcw,
  CornerDownLeft,
  Wand2,
} from 'lucide-react';
import { DatabaseTableMeta, SqlDialect } from '../types/sql';

interface SqlEditorProps {
  value: string;
  onChange: (val: string) => void;
  onRun: (sqlToRun: string) => void;
  onExplain: (sqlToExplain: string) => void;
  onSaveScript: () => void;
  onBeginTx: () => void;
  onCommitTx: () => void;
  onRollbackTx: () => void;
  inTransaction: boolean;
  schema: DatabaseTableMeta[];
  dialect: SqlDialect;
  insertTokenRef?: React.MutableRefObject<((text: string) => void) | null>;
}

interface AutocompleteItem {
  label: string;
  kind: 'table' | 'column' | 'keyword' | 'function';
  detail: string;
}

const SQL_KEYWORDS = [
  'SELECT', 'FROM', 'WHERE', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN',
  'CROSS JOIN', 'ON', 'AS', 'GROUP BY', 'HAVING', 'ORDER BY', 'ASC', 'DESC', 'LIMIT',
  'OFFSET', 'DISTINCT', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM',
  'BEGIN TRANSACTION', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'WITH', 'OVER', 'PARTITION BY',
  'AND', 'OR', 'NOT', 'IN', 'BETWEEN', 'LIKE', 'IS NULL', 'IS NOT NULL', 'CASE',
  'WHEN', 'THEN', 'ELSE', 'END', 'UNION', 'UNION ALL', 'CREATE TABLE', 'CREATE INDEX',
  'DROP TABLE', 'ALTER TABLE', 'PRAGMA',
];

const SQL_FUNCTIONS = [
  'COUNT(*)', 'SUM()', 'AVG()', 'MIN()', 'MAX()', 'ROUND()', 'COALESCE()',
  'IFNULL()', 'GROUP_CONCAT()', 'ROW_NUMBER()', 'RANK()', 'DENSE_RANK()',
  'LOWER()', 'UPPER()', 'LENGTH()', 'SUBSTR()', 'DATE()', 'DATETIME()',
];

const MONGO_SNIPPETS = [
  'db.', 'find({})', 'findOne({})', 'insertOne({})', 'updateOne({}, { $set: {} })',
  'updateMany({}, { $set: {} })', 'deleteOne({})', 'deleteMany({})', 'countDocuments({})',
  'aggregate([])', 'sort({ id: -1 })', 'limit(5)', 'skip(0)', 'show collections;',
  '$gt', '$gte', '$lt', '$lte', '$ne', '$in', '$regex', '$set', '$match', '$group', '$sort', '$limit', '$sum', '$avg',
];

const KEYWORD_SET = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS',
  'ON', 'AS', 'GROUP', 'BY', 'HAVING', 'ORDER', 'ASC', 'DESC', 'LIMIT', 'OFFSET',
  'DISTINCT', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'BEGIN',
  'TRANSACTION', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'WITH', 'OVER', 'PARTITION',
  'AND', 'OR', 'NOT', 'IN', 'BETWEEN', 'LIKE', 'ILIKE', 'IS', 'NULL', 'CASE', 'WHEN',
  'THEN', 'ELSE', 'END', 'UNION', 'ALL', 'CREATE', 'TABLE', 'INDEX', 'DROP', 'ALTER',
  'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'UNIQUE', 'CHECK', 'DEFAULT', 'AUTOINCREMENT',
  'SERIAL', 'AUTO_INCREMENT', 'IDENTITY', 'TOP', 'FETCH', 'NEXT', 'ROWS', 'ONLY',
  'PRAGMA', 'EXPLAIN', 'QUERY', 'PLAN', 'EXISTS', 'CAST', 'SHOW', 'TABLES', 'DESCRIBE',
  'COLLECTIONS', 'DB',
]);

const FUNCTION_SET = new Set([
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'ROUND', 'COALESCE', 'IFNULL', 'ISNULL', 'NVL',
  'GROUP_CONCAT', 'STRING_AGG', 'CONCAT', 'ROW_NUMBER', 'RANK', 'DENSE_RANK',
  'LOWER', 'UPPER', 'LENGTH', 'SUBSTR', 'DATE', 'DATETIME', 'NOW', 'GETDATE', 'CURDATE',
  'FIND', 'FINDONE', 'INSERTONE', 'UPDATEONE', 'UPDATEMANY', 'DELETEONE', 'DELETEMANY',
  'AGGREGATE', 'SORT', 'SKIP', 'COUNTDOCUMENTS', 'GETCOLLECTIONNAMES',
]);

export const SqlEditor: React.FC<SqlEditorProps> = ({
  value,
  onChange,
  onRun,
  onExplain,
  onSaveScript,
  onBeginTx,
  onCommitTx,
  onRollbackTx,
  inTransaction,
  schema,
  dialect,
  insertTokenRef,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLPreElement | null>(null);
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const [acOpen, setAcOpen] = useState(false);
  const [acPrefix, setAcPrefix] = useState('');
  const [acIndex, setAcIndex] = useState(0);
  const [acCoords, setAcCoords] = useState<{ top: number; left: number }>({ top: 40, left: 60 });

  const selectedText = useMemo(() => {
    if (selectionRange.end > selectionRange.start) {
      return value.slice(selectionRange.start, selectionRange.end).trim();
    }
    return '';
  }, [value, selectionRange]);

  const autocompleteItems = useMemo<AutocompleteItem[]>(() => {
    const items: AutocompleteItem[] = [];
    for (const t of schema) {
      items.push({ label: t.name, kind: 'table', detail: `Таблица (${t.rowCount} стр.)` });
      for (const col of t.columns) {
        items.push({
          label: col.name,
          kind: 'column',
          detail: `${t.name}.${col.name} · ${col.type}`,
        });
      }
    }
    if (dialect === 'mongodb') {
      for (const t of schema) {
        items.push({ label: `db.${t.name}.find({})`, kind: 'function', detail: `Коллекция ${t.name}` });
      }
      for (const m of MONGO_SNIPPETS) {
        items.push({ label: m, kind: 'keyword', detail: 'MongoDB MQL' });
      }
    }
    for (const fn of SQL_FUNCTIONS) {
      items.push({ label: fn, kind: 'function', detail: 'Функция' });
    }
    for (const kw of SQL_KEYWORDS) {
      items.push({ label: kw, kind: 'keyword', detail: 'SQL' });
    }
    return items;
  }, [schema, dialect]);

  const filteredAc = useMemo(() => {
    if (!acPrefix) return autocompleteItems.slice(0, 12);
    const q = acPrefix.toLowerCase();
    return autocompleteItems
      .filter((i) => i.label.toLowerCase().startsWith(q) || i.label.toLowerCase().includes(q))
      .sort((a, b) => {
        const aStarts = a.label.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.label.toLowerCase().startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        const order = { table: 0, column: 1, function: 2, keyword: 3 };
        return order[a.kind] - order[b.kind];
      })
      .slice(0, 10);
  }, [autocompleteItems, acPrefix]);

  useEffect(() => {
    if (insertTokenRef) {
      insertTokenRef.current = (token: string) => {
        const el = textareaRef.current;
        if (!el) {
          onChange(value ? `${value}\n${token}` : token);
          return;
        }
        const start = el.selectionStart ?? value.length;
        const end = el.selectionEnd ?? value.length;
        const next = value.slice(0, start) + token + value.slice(end);
        onChange(next);
        requestAnimationFrame(() => {
          el.focus();
          const pos = start + token.length;
          el.setSelectionRange(pos, pos);
          setSelectionRange({ start: pos, end: pos });
        });
      };
    }
  }, [insertTokenRef, value, onChange]);

  const syncScroll = () => {
    if (textareaRef.current && highlightRef.current) {
      highlightRef.current.scrollTop = textareaRef.current.scrollTop;
      highlightRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  };

  const updateSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    setSelectionRange({ start: el.selectionStart, end: el.selectionEnd });
  };

  const detectWordAtCursor = (text: string, cursorPos: number) => {
    const left = text.slice(0, cursorPos);
    const match = left.match(/([a-zA-Z_][a-zA-Z0-9_]*)$/);
    return match ? match[1] : '';
  };

  const computePopupCoords = (text: string, cursorPos: number) => {
    const before = text.slice(0, cursorPos);
    const lines = before.split('\n');
    const lineIdx = lines.length - 1;
    const colIdx = lines[lines.length - 1].length;
    const scrollTop = textareaRef.current?.scrollTop ?? 0;
    const top = Math.min(Math.max(28, (lineIdx + 1) * 21 - scrollTop + 8), 180);
    const left = Math.min(Math.max(52, 48 + colIdx * 7.8), 420);
    return { top, left };
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    const cursor = e.target.selectionStart;
    onChange(nextVal);
    setSelectionRange({ start: cursor, end: e.target.selectionEnd });

    const word = detectWordAtCursor(nextVal, cursor);
    if (word.length >= 2) {
      setAcPrefix(word);
      setAcIndex(0);
      setAcCoords(computePopupCoords(nextVal, cursor));
      setAcOpen(true);
    } else {
      setAcOpen(false);
    }
  };

  const applyAutocomplete = (item: AutocompleteItem) => {
    const el = textareaRef.current;
    if (!el) return;
    const cursor = el.selectionStart;
    const word = detectWordAtCursor(value, cursor);
    const start = cursor - word.length;
    const next = value.slice(0, start) + item.label + value.slice(cursor);
    onChange(next);
    setAcOpen(false);
    requestAnimationFrame(() => {
      el.focus();
      const newPos = item.label.endsWith('()')
        ? start + item.label.length - 1
        : start + item.label.length;
      el.setSelectionRange(newPos, newPos);
      setSelectionRange({ start: newPos, end: newPos });
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (acOpen && filteredAc.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex((prev) => (prev + 1) % filteredAc.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex((prev) => (prev - 1 + filteredAc.length) % filteredAc.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applyAutocomplete(filteredAc[acIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAcOpen(false);
        return;
      }
    }

    // Ctrl+Space opens autocomplete
    if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
      e.preventDefault();
      const el = textareaRef.current;
      const cursor = el?.selectionStart ?? value.length;
      const word = detectWordAtCursor(value, cursor);
      setAcPrefix(word);
      setAcIndex(0);
      setAcCoords(computePopupCoords(value, cursor));
      setAcOpen(true);
      return;
    }

    // F5 executes all SQL
    if (e.key === 'F5') {
      e.preventDefault();
      onRun(selectedText || value);
      return;
    }

    // Ctrl+Enter / Cmd+Enter executes selected or all
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      onRun(selectedText || value);
      return;
    }

    // Ctrl+S saves script
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSaveScript();
      return;
    }

    // Tab inserts 2 spaces
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = textareaRef.current;
      if (!el) return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = value.slice(0, start) + '  ' + value.slice(end);
      onChange(next);
      requestAnimationFrame(() => {
        el.setSelectionRange(start + 2, start + 2);
      });
    }
  };

  const formatSql = () => {
    const clauses = [
      'SELECT', 'FROM', 'WHERE', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN',
      'FULL OUTER JOIN', 'CROSS JOIN', 'GROUP BY', 'HAVING', 'ORDER BY',
      'LIMIT', 'VALUES', 'SET',
    ];
    let formatted = value.replace(/\s+/g, ' ').trim();
    for (const c of clauses) {
      const re = new RegExp(`\\s+(${c})\\b`, 'gi');
      formatted = formatted.replace(re, `\n$1`);
    }
    formatted = formatted.replace(/;\s*/g, ';\n\n').trim();
    onChange(formatted);
  };

  const lineCount = Math.max(1, value.split('\n').length);

  return (
    <div className="flex flex-col border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0F141B] overflow-hidden">
      {/* Editor Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#141A23]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => onRun(value)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Выполнить весь скрипт (F5)"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Выполнить</span>
            <span className="text-[11px] opacity-80 font-mono">F5</span>
          </button>

          {selectedText && (
            <button
              type="button"
              onClick={() => onRun(selectedText)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Выполнить только выделенный фрагмент (Ctrl+Enter)"
            >
              <PlaySquare className="w-3.5 h-3.5" />
              <span>Выделенное</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onExplain(selectedText || value)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Показать план выполнения запроса (EXPLAIN QUERY PLAN)"
          >
            <GitBranch className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>План (Explain)</span>
          </button>

          <button
            type="button"
            onClick={formatSql}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Отформатировать SQL"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Формат</span>
          </button>

          <button
            type="button"
            onClick={onSaveScript}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Сохранить скрипт (Ctrl+S)"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Сохранить</span>
          </button>
        </div>

        {/* Transaction Controls */}
        <div className="flex items-center gap-1.5">
          {inTransaction ? (
            <>
              <span className="text-xs font-medium text-amber-700 dark:text-amber-300 px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 whitespace-nowrap">
                Активная транзакция
              </span>
              <button
                type="button"
                onClick={onCommitTx}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>COMMIT</span>
              </button>
              <button
                type="button"
                onClick={onRollbackTx}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>ROLLBACK</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onBeginTx}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium whitespace-nowrap cursor-pointer"
              title="Начать явную транзакцию (BEGIN TRANSACTION)"
            >
              <span>BEGIN транзакция</span>
            </button>
          )}
        </div>
      </div>

      {/* Code Area */}
      <div className="relative flex h-56 md:h-64 font-mono text-[13px] leading-[21px]">
        {/* Line Numbers */}
        <div
          aria-hidden="true"
          className="w-11 shrink-0 py-3 pr-2.5 text-right select-none bg-slate-50 dark:bg-[#12171F] border-r border-slate-200 dark:border-slate-800/80 text-slate-400 dark:text-slate-600 tabular-nums overflow-hidden"
        >
          {Array.from({ length: lineCount }).map((_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>

        {/* Highlighted Overlay + Transparent Textarea */}
        <div className="relative flex-1 overflow-hidden">
          <pre
            ref={highlightRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 m-0 p-3 overflow-auto whitespace-pre-wrap break-words font-mono text-[13px] leading-[21px] text-slate-800 dark:text-slate-100"
          >
            {highlightSqlTokens(value)}
            {'\n'}
          </pre>

          <textarea
            ref={textareaRef}
            value={value}
            onChange={handleChange}
            onScroll={syncScroll}
            onKeyDown={handleKeyDown}
            onClick={updateSelection}
            onKeyUp={updateSelection}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            placeholder="-- Введите SQL-запрос (Ctrl+Space для автодополнения, F5 для запуска)..."
            className="sql-editor-input relative z-10 w-full h-full p-3 bg-transparent text-transparent caret-slate-900 dark:caret-white resize-none focus:outline-none whitespace-pre-wrap break-words font-mono text-[13px] leading-[21px] selection:bg-blue-500/25"
          />

          {/* Autocomplete Dropdown */}
          {acOpen && filteredAc.length > 0 && (
            <div
              style={{ top: acCoords.top, left: acCoords.left }}
              className="absolute z-30 w-72 max-h-56 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#18202B] shadow-lg py-1"
            >
              <div className="px-2.5 py-1 text-[11px] text-slate-400 dark:text-slate-500 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span>Подсказки ({dialect.toUpperCase()})</span>
                <span className="inline-flex items-center gap-0.5">
                  <CornerDownLeft className="w-3 h-3" /> Tab / Enter
                </span>
              </div>
              {filteredAc.map((item, idx) => (
                <button
                  key={`${item.kind}-${item.label}-${idx}`}
                  type="button"
                  onMouseDown={(ev) => {
                    ev.preventDefault();
                    applyAutocomplete(item);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs cursor-pointer ${
                    idx === acIndex
                      ? 'bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-200'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="font-mono font-medium truncate">{item.label}</span>
                  <span className="text-[11px] text-slate-400 dark:text-slate-400 truncate shrink-0">
                    {item.detail}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Subtle Bottom Editor Hints */}
      <div className="px-3 py-1.5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-[#12171F] flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-3">
          <span>Автодополнение: Ctrl + Пробел</span>
          <span aria-hidden="true">·</span>
          <span>Запуск: F5 / Ctrl + Enter</span>
          {selectedText && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                Выделено {selectedText.length} симв.
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 tabular-nums">
          <Sparkles className="w-3 h-3 text-slate-400" />
          <span>Строк: {lineCount}</span>
        </div>
      </div>
    </div>
  );
};

function highlightSqlTokens(sql: string): React.ReactNode[] {
  // Tokenize comments, single-quoted strings, numbers, words, punctuation
  const tokenRegex = /(--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_][a-zA-Z0-9_]*\b)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(sql)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={key++}>{sql.slice(lastIndex, match.index)}</span>);
    }
    const token = match[0];
    if (token.startsWith('--') || token.startsWith('/*')) {
      parts.push(
        <span key={key++} className="text-slate-400 dark:text-slate-500 italic">
          {token}
        </span>
      );
    } else if (token.startsWith("'")) {
      parts.push(
        <span key={key++} className="text-emerald-700 dark:text-emerald-400">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      parts.push(
        <span key={key++} className="text-amber-600 dark:text-amber-300">
          {token}
        </span>
      );
    } else if (KEYWORD_SET.has(token.toUpperCase())) {
      parts.push(
        <span key={key++} className="text-blue-700 dark:text-sky-400 font-semibold">
          {token}
        </span>
      );
    } else if (FUNCTION_SET.has(token.toUpperCase())) {
      parts.push(
        <span key={key++} className="text-violet-700 dark:text-violet-400 font-medium">
          {token}
        </span>
      );
    } else {
      parts.push(<span key={key++}>{token}</span>);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < sql.length) {
    parts.push(<span key={key++}>{sql.slice(lastIndex)}</span>);
  }
  return parts;
}
