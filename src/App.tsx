import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  FileCode2,
  FolderOpen,
  GitBranch,
  History,
  KeyRound,
  Link2,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Sun,
  Table2,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import lessonsData from './data/lessons.json';
import { DialectComparisonView } from './components/DialectComparisonView';
import { ErDiagramView } from './components/ErDiagramView';
import { GamificationModal, getDeveloperRank } from './components/GamificationModal';
import { JoinVisualizerView } from './components/JoinVisualizerView';
import { LessonPane } from './components/LessonPane';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ResultsAndDiffView } from './components/ResultsAndDiffView';
import { SqlEditor } from './components/SqlEditor';
import { VisualQueryBuilder } from './components/VisualQueryBuilder';
import { sqliteEngine } from './engine/sqliteEngine';
import { checkLessonTask } from './engine/taskGrader';
import {
  DatabasePreset,
  DatabaseTableMeta,
  ExecutionOutcome,
  Lesson,
  OutputTab,
  QueryHistoryEntry,
  SavedScript,
  SqlDialect,
  TaskCheckResult,
  UserProgress,
  WorkspaceMode,
} from './types/sql';

const LESSONS = lessonsData as Lesson[];

const STORAGE_KEYS = {
  theme: 'sqlstudio_theme',
  history: 'sqlstudio_history_v1',
  scripts: 'sqlstudio_scripts_v1',
  progress: 'sqlstudio_progress_v1',
};

const DEFAULT_PROGRESS: UserProgress = {
  xp: 0,
  completedLessonIds: [],
  unlockedAchievements: [],
  queriesExecuted: 0,
  databasesExplored: ['hr_company'],
  explainUsedCount: 0,
  transactionsCommitted: 0,
};

interface EditorTab {
  id: string;
  title: string;
  sql: string;
  scriptId?: string;
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    return saved ? saved === 'dark' : true;
  });

  const [engineReady, setEngineReady] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [mode, setMode] = useState<WorkspaceMode>('learn');
  const [activeDbId, setActiveDbId] = useState<string>('hr_company');
  const [dialect, setDialect] = useState<SqlDialect>('sqlite');
  const [schema, setSchema] = useState<DatabaseTableMeta[]>([]);
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});
  const [inTransaction, setInTransaction] = useState(false);

  // Editor Tabs
  const [tabs, setTabs] = useState<EditorTab[]>([
    {
      id: 'tab-1',
      title: 'Запрос 1.sql',
      sql: LESSONS[0].exampleSql,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const insertTokenRef = useRef<((text: string) => void) | null>(null);

  // Execution & Output
  const [outputTab, setOutputTab] = useState<OutputTab>('results');
  const [outcome, setOutcome] = useState<ExecutionOutcome | null>(null);

  // Lessons & Grader
  const [activeLesson, setActiveLesson] = useState<Lesson>(LESSONS[0]);
  const [checkingTask, setCheckingTask] = useState(false);
  const [taskCheckResult, setTaskCheckResult] = useState<TaskCheckResult | null>(null);

  // History, Scripts, Progress
  const [history, setHistory] = useState<QueryHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.history);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [savedScripts, setSavedScripts] = useState<SavedScript[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.scripts);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [progress, setProgress] = useState<UserProgress>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.progress);
      return raw ? { ...DEFAULT_PROGRESS, ...JSON.parse(raw) } : DEFAULT_PROGRESS;
    } catch {
      return DEFAULT_PROGRESS;
    }
  });

  // Modals / Popovers
  const [gamificationOpen, setGamificationOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveScriptName, setSaveScriptName] = useState('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const [presets, setPresets] = useState<DatabasePreset[]>(() => sqliteEngine.getPresets());
  const activePreset = useMemo(
    () => sqliteEngine.getPreset(activeDbId),
    [activeDbId, presets]
  );
  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem(STORAGE_KEYS.theme, darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Persist history, scripts, progress
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history.slice(0, 120)));
  }, [history]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.scripts, JSON.stringify(savedScripts));
  }, [savedScripts]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify(progress));
  }, [progress]);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    window.setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const refreshSchema = useCallback(async (overrideDbId?: string) => {
    const currentDbId = overrideDbId ?? sqliteEngine.getActiveDbId();
    setPresets(sqliteEngine.getPresets());
    setActiveDbId(currentDbId);
    const meta = await sqliteEngine.getSchema(currentDbId);
    setSchema(meta);
    setInTransaction(sqliteEngine.isInTransaction(currentDbId));
  }, []);

  // Boot SQLite WASM Engine
  useEffect(() => {
    let mounted = true;
    sqliteEngine
      .init()
      .then(async () => {
        if (!mounted) return;
        await refreshSchema();
        setEngineReady(true);
      })
      .catch((err) => {
        if (!mounted) return;
        setEngineError(err instanceof Error ? err.message : 'Не удалось инициализировать SQLite WASM');
      });
    return () => {
      mounted = false;
    };
  }, [refreshSchema]);

  const unlockAchievements = useCallback((next: UserProgress): UserProgress => {
    const ach = new Set(next.unlockedAchievements);
    if (next.queriesExecuted >= 1) ach.add('first_query');
    if (next.completedLessonIds.length >= 1) ach.add('first_lesson');
    if (next.completedLessonIds.length >= 5) ach.add('five_lessons');
    if (next.completedLessonIds.length >= LESSONS.length) ach.add('all_lessons');
    if (next.databasesExplored.length >= 3) ach.add('db_explorer');
    if (next.explainUsedCount >= 1) ach.add('explain_user');
    if (next.transactionsCommitted >= 1) ach.add('tx_master');
    return { ...next, unlockedAchievements: Array.from(ach) };
  }, []);

  const handleSwitchDatabase = useCallback(
    async (dbId: string) => {
      await sqliteEngine.switchDatabase(dbId);
      setActiveDbId(dbId);
      const meta = await sqliteEngine.getSchema(dbId);
      setSchema(meta);
      setInTransaction(sqliteEngine.isInTransaction(dbId));
      setOutcome(null);
      setProgress((prev) => {
        const explored = prev.databasesExplored.includes(dbId)
          ? prev.databasesExplored
          : [...prev.databasesExplored, dbId];
        return unlockAchievements({ ...prev, databasesExplored: explored });
      });
    },
    [unlockAchievements]
  );

  const handleResetDatabase = async () => {
    await sqliteEngine.resetDatabase(activeDbId);
    await refreshSchema();
    setOutcome(null);
    setResetConfirmOpen(false);
    showToast(`База «${activePreset.name}» полностью сброшена к исходным данным.`);
  };

  const handleExportDatabaseSql = async (includeData: boolean) => {
    const sqlDump = await sqliteEngine.exportDatabaseSql(includeData, activeDbId);
    const blob = new Blob([sqlDump], { type: 'application/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDbId}_${includeData ? 'full' : 'schema'}.sql`;
    a.click();
    URL.revokeObjectURL(url);
    setExportMenuOpen(false);
    showToast(`Экспортирован SQL-файл (${includeData ? 'структура + данные' : 'только структура'}).`);
  };

  const updateActiveTabSql = useCallback(
    (nextSql: string) => {
      setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, sql: nextSql } : t)));
    },
    [activeTab.id]
  );

  const handleRunSql = useCallback(
    async (sqlToRun: string, explainOnly = false) => {
      if (!engineReady) return;
      const res = await sqliteEngine.execute(sqlToRun, dialect, explainOnly);
      setOutcome(res);
      setInTransaction(res.inTransaction);
      const nextDbId = sqliteEngine.getActiveDbId();
      await refreshSchema(nextDbId);

      if (explainOnly) {
        setOutputTab('explain');
      } else if (!res.ok) {
        setOutputTab('results');
      } else if (res.diffs.length > 0 && res.results.length === 0) {
        setOutputTab('diff');
      } else {
        setOutputTab('results');
      }

      if (!explainOnly && sqlToRun.trim()) {
        const entry: QueryHistoryEntry = {
          id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sql: sqlToRun.trim(),
          dbId: activeDbId,
          dbName: activePreset.name,
          dialect,
          ok: res.ok,
          rowCount: res.results[0]?.values.length ?? res.rowsAffected,
          durationMs: res.durationMs,
          timestamp: Date.now(),
          favorite: false,
        };
        setHistory((prev) => [entry, ...prev]);
      }

      const upper = sqlToRun.toUpperCase();
      const committed = res.ok && /\bCOMMIT\b/.test(upper);

      setProgress((prev) =>
        unlockAchievements({
          ...prev,
          queriesExecuted: prev.queriesExecuted + 1,
          explainUsedCount: prev.explainUsedCount + (explainOnly && res.ok ? 1 : 0),
          transactionsCommitted: prev.transactionsCommitted + (committed ? 1 : 0),
        })
      );
    },
    [engineReady, dialect, activeDbId, activePreset.name, refreshSchema, unlockAchievements]
  );

  const handleSelectLesson = async (lesson: Lesson) => {
    setActiveLesson(lesson);
    setTaskCheckResult(null);
    if (lesson.dbId !== activeDbId) {
      await handleSwitchDatabase(lesson.dbId);
    }
    if (lesson.id === 'lesson-13-mongodb') {
      setDialect('mongodb');
    }
    updateActiveTabSql(lesson.exampleSql);
  };

  const handleCheckTask = async () => {
    setCheckingTask(true);
    try {
      const res = await checkLessonTask(activeTab.sql, dialect, activeLesson.dbId, activeLesson.task);
      setTaskCheckResult(res);
      if (res.passed) {
        setProgress((prev) => {
          const already = prev.completedLessonIds.includes(activeLesson.id);
          const nextIds = already ? prev.completedLessonIds : [...prev.completedLessonIds, activeLesson.id];
          const nextXp = already ? prev.xp : prev.xp + activeLesson.task.xp;
          return unlockAchievements({
            ...prev,
            xp: nextXp,
            completedLessonIds: nextIds,
          });
        });
      }
    } finally {
      setCheckingTask(false);
    }
  };

  const handleOpenSaveScript = () => {
    if (activeTab.scriptId) {
      setSavedScripts((prev) =>
        prev.map((s) =>
          s.id === activeTab.scriptId
            ? { ...s, sql: activeTab.sql, dbId: activeDbId, dialect, updatedAt: Date.now() }
            : s
        )
      );
      showToast(`Скрипт «${activeTab.title}» обновлён.`);
      return;
    }
    setSaveScriptName(activeTab.title.replace(/\.sql$/i, ''));
    setSaveModalOpen(true);
  };

  const handleConfirmSaveScript = () => {
    const cleanName = saveScriptName.trim() || `Скрипт ${savedScripts.length + 1}`;
    const newId = `scr-${Date.now()}`;
    const script: SavedScript = {
      id: newId,
      name: cleanName.endsWith('.sql') ? cleanName : `${cleanName}.sql`,
      sql: activeTab.sql,
      dbId: activeDbId,
      dialect,
      updatedAt: Date.now(),
    };
    setSavedScripts((prev) => [script, ...prev]);
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, title: script.name, scriptId: newId } : t))
    );
    setSaveModalOpen(false);
    showToast(`Скрипт «${script.name}» сохранён.`);
  };

  const handleOpenSavedScript = async (script: SavedScript) => {
    if (script.dbId !== activeDbId) {
      await handleSwitchDatabase(script.dbId);
    }
    setDialect(script.dialect);
    const existingTab = tabs.find((t) => t.scriptId === script.id);
    if (existingTab) {
      setActiveTabId(existingTab.id);
    } else {
      const id = `tab-${Date.now()}`;
      setTabs((prev) => [...prev, { id, title: script.name, sql: script.sql, scriptId: script.id }]);
      setActiveTabId(id);
    }
    if (mode === 'dialects' || mode === 'builder') {
      setMode('sandbox');
    }
  };

  const addNewTab = () => {
    const id = `tab-${Date.now()}`;
    const num = tabs.length + 1;
    setTabs((prev) => [...prev, { id, title: `Запрос ${num}.sql`, sql: '' }]);
    setActiveTabId(id);
  };

  const closeTab = (tabId: string) => {
    if (tabs.length <= 1) return;
    const filtered = tabs.filter((t) => t.id !== tabId);
    setTabs(filtered);
    if (activeTabId === tabId) {
      setActiveTabId(filtered[filtered.length - 1].id);
    }
  };

  const rank = getDeveloperRank(progress.xp);

  if (engineError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-[#0D1117]">
        <div className="max-w-md w-full p-6 rounded-xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-[#141A23] space-y-2">
          <h1 className="text-base font-semibold text-rose-700 dark:text-rose-400">
            Ошибка запуска локального движка SQLite
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300">{engineError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="h-12 shrink-0 px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12171F] flex items-center justify-between gap-8">
        {/* Zone 1: Brand Title */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((s) => !s)}
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            title={sidebarOpen ? 'Скрыть проводник' : 'Показать проводник'}
          >
            {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            SQL Studio
          </span>
        </div>

        {/* Zone 2: 4 concise single-line navigation links */}
        <nav className="flex items-center gap-6 text-xs font-medium overflow-x-auto">
          {(
            [
              { id: 'learn', label: 'Обучение' },
              { id: 'sandbox', label: 'Песочница' },
              { id: 'builder', label: 'Конструктор' },
              { id: 'dialects', label: 'Сравнение СУБД' },
            ] as const
          ).map((navItem) => (
            <button
              key={navItem.id}
              type="button"
              onClick={() => setMode(navItem.id)}
              className={`py-3 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === navItem.id
                  ? 'border-blue-600 dark:border-sky-400 text-blue-700 dark:text-sky-300 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {navItem.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Primary Action (Progress + Theme) */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setGamificationOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>{progress.xp} XP · {rank.title}</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            title={darkMode ? 'Светлая тема' : 'Тёмная тема'}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Secondary Desktop Workspace Ribbon Toolbar */}
      <div className="shrink-0 px-4 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#141A23] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {/* Database Switcher */}
          <div className="flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
            <span className="text-slate-500 dark:text-slate-400">База данных:</span>
            <select
              value={activeDbId}
              onChange={(e) => handleSwitchDatabase(e.target.value)}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium text-xs cursor-pointer"
            >
              {presets.map((db) => (
                <option key={db.id} value={db.id}>
                  {db.name} ({db.difficulty})
                </option>
              ))}
            </select>
          </div>

          {/* Dialect Switcher */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">Диалект:</span>
            <select
              value={dialect}
              onChange={(e) => setDialect(e.target.value as SqlDialect)}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium text-xs cursor-pointer"
            >
              <option value="sqlite">SQLite 3 (нативный)</option>
              <option value="postgresql">PostgreSQL</option>
              <option value="mysql">MySQL 8</option>
              <option value="mssql">MS SQL Server (T-SQL)</option>
              <option value="mongodb">MongoDB (MQL / NoSQL)</option>
            </select>
          </div>
        </div>

        {/* DB Reset & SQL Export Controls */}
        <div className="flex items-center gap-2 relative">
          {resetConfirmOpen ? (
            <div className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded px-2 py-1">
              <span className="text-rose-700 dark:text-rose-300">Сбросить БД?</span>
              <button
                type="button"
                onClick={handleResetDatabase}
                className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold cursor-pointer"
              >
                Да
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className="px-1.5 py-0.5 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Нет
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Сброс БД</span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              <span>Экспорт .SQL</span>
              <ChevronDown className="w-3 h-3" />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-1 w-56 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#18202B] shadow-lg py-1 z-40">
                <button
                  type="button"
                  onClick={() => handleExportDatabaseSql(false)}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Только структура (DDL)
                </button>
                <button
                  type="button"
                  onClick={() => handleExportDatabaseSql(true)}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Структура + данные (INSERT)
                </button>
              </div>
            )}
          </div>
          <PWAInstallButton />
        </div>
      </div>

      {/* Main Desktop Body: Explorer Sidebar + Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Explorer Sidebar */}
        {sidebarOpen && (
          <aside className="w-64 lg:w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161E] flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-3 space-y-5">
              {/* Active DB Description */}
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {activePreset.name}
                </div>
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug">
                  {activePreset.description}
                </p>
              </div>

              {/* Schema Explorer */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                  <span>Таблицы и столбцы ({schema.length})</span>
                </div>

                <div className="space-y-1">
                  {schema.map((tbl) => {
                    const expanded = expandedTables[tbl.name] ?? false;
                    return (
                      <div key={tbl.name} className="rounded border border-slate-200/80 dark:border-slate-800/80 overflow-hidden">
                        <div className="flex items-center justify-between px-2 py-1.5 bg-slate-50/70 dark:bg-[#161C26] hover:bg-slate-100 dark:hover:bg-slate-800/70">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTables((prev) => ({ ...prev, [tbl.name]: !expanded }))
                            }
                            className="flex items-center gap-1.5 text-xs font-mono font-medium text-slate-800 dark:text-slate-200 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <Table2 className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                            <span className="truncate">{tbl.name}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const q = `SELECT * FROM ${tbl.name} LIMIT 20;`;
                              updateActiveTabSql(q);
                              handleRunSql(q);
                            }}
                            className="text-[10.5px] font-mono text-slate-400 hover:text-blue-600 dark:hover:text-sky-400 tabular-nums shrink-0 pl-1 cursor-pointer"
                            title="Открыть первые 20 строк таблицы"
                          >
                            {tbl.rowCount}
                          </button>
                        </div>

                        {expanded && (
                          <div className="px-2 py-1 space-y-0.5 bg-white dark:bg-[#0F141B] border-t border-slate-100 dark:border-slate-800/70">
                            {tbl.columns.map((col) => (
                              <button
                                key={col.name}
                                type="button"
                                onClick={() => insertTokenRef.current?.(col.name)}
                                className="w-full flex items-center justify-between gap-1 px-1.5 py-0.5 rounded hover:bg-blue-50 dark:hover:bg-slate-800 text-[11px] font-mono text-left cursor-pointer"
                                title={
                                  col.fk
                                    ? `FK → ${col.fk.table}.${col.fk.to} (клик вставит имя)`
                                    : 'Клик вставит имя столбца'
                                }
                              >
                                <span className="flex items-center gap-1 min-w-0 truncate text-slate-700 dark:text-slate-300">
                                  {col.pk ? (
                                    <KeyRound className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                                  ) : col.fk ? (
                                    <Link2 className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                                  ) : (
                                    <span className="w-2.5 shrink-0" />
                                  )}
                                  <span className="truncate">{col.name}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 shrink-0">{col.type}</span>
                              </button>
                            ))}
                            {tbl.indexes.length > 0 && (
                              <div className="pt-1 mt-1 border-t border-slate-100 dark:border-slate-800/60 text-[10px] text-slate-400 font-mono truncate">
                                Индексы: {tbl.indexes.join(', ')}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Sample Queries for Active DB */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Готовые примеры запросов
                </div>
                <div className="space-y-1">
                  {activePreset.sampleQueries.map((sq, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        updateActiveTabSql(sq.sql);
                        if (mode === 'dialects' || mode === 'builder') setMode('sandbox');
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded border border-slate-200/70 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      {sq.title}
                    </button>
                  ))}
                </div>
              </div>

              {/* Saved User Scripts */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <FolderOpen className="w-3 h-3" />
                    Мои скрипты ({savedScripts.length})
                  </span>
                </div>
                {savedScripts.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    Нажмите «Сохранить» в редакторе, чтобы сохранить свой SQL-скрипт локально.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {savedScripts.map((scr) => (
                      <div
                        key={scr.id}
                        className="flex items-center justify-between gap-1 px-2 py-1 rounded border border-slate-200/70 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenSavedScript(scr)}
                          className="flex items-center gap-1.5 min-w-0 flex-1 text-left truncate cursor-pointer"
                        >
                          <FileCode2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span className="truncate font-mono text-[11.5px]">{scr.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSavedScripts((prev) => prev.filter((s) => s.id !== scr.id))
                          }
                          className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                          title="Удалить скрипт"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}

        {/* Right Main Viewport */}
        <main className="flex-1 flex flex-col overflow-hidden">
          {mode === 'dialects' ? (
            <DialectComparisonView
              activeDialect={dialect}
              onSelectDialect={(d) => {
                setDialect(d);
                showToast(`Активный диалект переключён на ${d.toUpperCase()}.`);
              }}
              onTryInSandbox={(sql, d) => {
                setDialect(d);
                setMode('sandbox');
                handleSwitchDatabase('hr_company').then(() => {
                  updateActiveTabSql(sql);
                  handleRunSql(sql);
                });
              }}
            />
          ) : !engineReady ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
              Загрузка встроенной СУБД SQLite (WebAssembly)...
            </div>
          ) : (
            <div className="flex-1 flex flex-col overflow-hidden p-3 gap-3">
              {/* Top Half: Course/Editor/Builder */}
              {mode === 'builder' ? (
                <div className="h-[52%] min-h-[300px] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <VisualQueryBuilder
                    schema={schema}
                    dialect={dialect}
                    onRunSql={(sql) => {
                      updateActiveTabSql(sql);
                      handleRunSql(sql);
                    }}
                    onSendToEditor={(sql) => {
                      updateActiveTabSql(sql);
                      setMode('sandbox');
                    }}
                  />
                </div>
              ) : (
                <div
                  className={`grid gap-3 ${
                    mode === 'learn' ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1'
                  }`}
                >
                  {mode === 'learn' && (
                    <div className="lg:col-span-5 h-[360px] lg:h-[340px]">
                      <LessonPane
                        lessons={LESSONS}
                        activeLesson={activeLesson}
                        completedIds={progress.completedLessonIds}
                        onSelectLesson={handleSelectLesson}
                        onLoadExample={(sql) => updateActiveTabSql(sql)}
                        onCheckTask={handleCheckTask}
                        checking={checkingTask}
                        checkResult={taskCheckResult}
                      />
                    </div>
                  )}

                  <div className={`${mode === 'learn' ? 'lg:col-span-7' : ''} flex flex-col gap-1.5`}>
                    {/* Multi-tab Script Switcher */}
                    <div className="flex items-center gap-1 overflow-x-auto">
                      {tabs.map((tab) => (
                        <div
                          key={tab.id}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-t-md border text-xs cursor-pointer ${
                            tab.id === activeTab.id
                              ? 'bg-white dark:bg-[#0F141B] border-slate-200 dark:border-slate-800 font-semibold text-slate-900 dark:text-white'
                              : 'bg-slate-100/70 dark:bg-[#141A23] border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveTabId(tab.id)}
                            className="font-mono text-[11.5px] whitespace-nowrap cursor-pointer"
                          >
                            {tab.title}
                          </button>
                          {tabs.length > 1 && (
                            <button
                              type="button"
                              onClick={() => closeTab(tab.id)}
                              className="text-slate-400 hover:text-rose-500 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={addNewTab}
                        className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                        title="Новая вкладка скрипта"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <SqlEditor
                      value={activeTab.sql}
                      onChange={updateActiveTabSql}
                      onRun={(sql) => handleRunSql(sql, false)}
                      onExplain={(sql) => handleRunSql(sql, true)}
                      onSaveScript={handleOpenSaveScript}
                      onBeginTx={() => handleRunSql('BEGIN TRANSACTION;')}
                      onCommitTx={() => handleRunSql('COMMIT;')}
                      onRollbackTx={() => handleRunSql('ROLLBACK;')}
                      inTransaction={inTransaction}
                      schema={schema}
                      dialect={dialect}
                      insertTokenRef={insertTokenRef}
                    />
                  </div>
                </div>
              )}

              {/* Bottom Half: Results, ER Diagram, Step-by-Step JOIN, Before/After Diff, Explain, History */}
              <div className="flex-1 min-h-[240px] flex flex-col border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0F141B] overflow-hidden">
                <div className="px-2 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#141A23] flex items-center gap-1 overflow-x-auto">
                  {(
                    [
                      { id: 'results', label: 'Результаты', icon: Table2 },
                      { id: 'er', label: 'ER-диаграмма', icon: Network },
                      { id: 'join', label: 'Визуализатор JOIN', icon: GitBranch },
                      {
                        id: 'diff',
                        label: outcome?.diffs.length ? `До / После (${outcome.diffs.length})` : 'До / После',
                        icon: RefreshCw,
                      },
                      { id: 'explain', label: 'План (EXPLAIN)', icon: GitBranch },
                      { id: 'history', label: `История (${history.length})`, icon: History },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = outputTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setOutputTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-white dark:bg-[#0F141B] text-blue-700 dark:text-sky-300 shadow-xs border border-slate-200 dark:border-slate-700'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex-1 overflow-hidden">
                  {outputTab === 'er' ? (
                    <ErDiagramView
                      schema={schema}
                      preset={activePreset}
                      onInsertSql={(txt) => {
                        if (txt.startsWith('SELECT ')) {
                          updateActiveTabSql(txt);
                        } else {
                          insertTokenRef.current?.(txt);
                        }
                      }}
                    />
                  ) : outputTab === 'join' ? (
                    <JoinVisualizerView
                      schema={schema}
                      dbId={activeDbId}
                      dialect={dialect}
                      onInsertSql={(sql) => {
                        updateActiveTabSql(sql);
                        if (mode === 'builder') setMode('sandbox');
                      }}
                    />
                  ) : (
                    <ResultsAndDiffView
                      activeTab={outputTab}
                      outcome={outcome}
                      history={history}
                      onToggleFavorite={(id) =>
                        setHistory((prev) =>
                          prev.map((h) => (h.id === id ? { ...h, favorite: !h.favorite } : h))
                        )
                      }
                      onLoadHistorySql={(sql, runNow) => {
                        updateActiveTabSql(sql);
                        if (runNow) handleRunSql(sql);
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Save Script Modal */}
      {saveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141A23] p-4 shadow-xl space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Сохранить SQL-скрипт
            </h3>
            <input
              type="text"
              value={saveScriptName}
              onChange={(e) => setSaveScriptName(e.target.value)}
              placeholder="Название скрипта..."
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmSaveScript();
              }}
              className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
            />
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleConfirmSaveScript}
                className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
              >
                Сохранить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gamification Modal */}
      <GamificationModal
        open={gamificationOpen}
        onClose={() => setGamificationOpen(false)}
        progress={progress}
        totalLessons={LESSONS.length}
      />

      {/* Non-intrusive Toast Notification */}
      {statusToast && (
        <div className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#18202B] shadow-lg text-xs text-slate-800 dark:text-slate-100">
          {statusToast}
        </div>
      )}
      {/* Offline Mode Indicator */}
      <OfflineIndicator />
    </div>
  );
}
