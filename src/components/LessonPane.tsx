import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Lesson, TaskCheckResult } from '../types/sql';

interface LessonPaneProps {
  lessons: Lesson[];
  activeLesson: Lesson;
  completedIds: string[];
  onSelectLesson: (lesson: Lesson) => void;
  onLoadExample: (sql: string) => void;
  onCheckTask: () => Promise<void>;
  checking: boolean;
  checkResult: TaskCheckResult | null;
}

export const LessonPane: React.FC<LessonPaneProps> = ({
  lessons,
  activeLesson,
  completedIds,
  onSelectLesson,
  onLoadExample,
  onCheckTask,
  checking,
  checkResult,
}) => {
  const [showHint, setShowHint] = useState(false);

  const currentIndex = lessons.findIndex((l) => l.id === activeLesson.id);
  const isCompleted = completedIds.includes(activeLesson.id);

  return (
    <div className="flex flex-col h-full border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0F141B] overflow-hidden">
      {/* Lesson Header + Selector */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#141A23] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
          <select
            value={activeLesson.id}
            onChange={(e) => {
              const found = lessons.find((l) => l.id === e.target.value);
              if (found) {
                setShowHint(false);
                onSelectLesson(found);
              }
            }}
            className="text-xs font-semibold bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none truncate max-w-[260px] cursor-pointer"
          >
            {lessons.map((l) => (
              <option key={l.id} value={l.id} className="bg-white dark:bg-slate-900">
                {completedIds.includes(l.id) ? '✓ ' : ''}{l.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={currentIndex <= 0}
            onClick={() => {
              setShowHint(false);
              onSelectLesson(lessons[currentIndex - 1]);
            }}
            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
            title="Предыдущий урок"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono text-slate-500 px-1 tabular-nums">
            {currentIndex + 1}/{lessons.length}
          </span>
          <button
            type="button"
            disabled={currentIndex >= lessons.length - 1}
            onClick={() => {
              setShowHint(false);
              onSelectLesson(lessons[currentIndex + 1]);
            }}
            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
            title="Следующий урок"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Theory + Task Body */}
      <div className="flex-1 overflow-auto p-4 space-y-4">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>{activeLesson.module}</span>
          <span aria-hidden="true">·</span>
          <span>{activeLesson.level}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{activeLesson.durationMin} мин</span>
          {isCompleted && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Пройдено
              </span>
            </>
          )}
        </div>

        {/* Rendered Markdown Theory */}
        <div className="space-y-2.5 text-[13px] leading-relaxed text-slate-700 dark:text-slate-300">
          {renderLessonMarkdown(activeLesson.markdownContent)}
        </div>

        {/* Example Action */}
        <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141A23] p-3">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Пример запроса из урока
            </span>
            <button
              type="button"
              onClick={() => onLoadExample(activeLesson.exampleSql)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              <Play className="w-3 h-3" />
              <span>Подставить в редактор</span>
            </button>
          </div>
          <pre className="font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap overflow-x-auto">
            {activeLesson.exampleSql}
          </pre>
        </div>

        {/* Practical Task Box */}
        <div className="rounded-lg border border-blue-200 dark:border-sky-900/70 bg-blue-50/50 dark:bg-sky-950/20 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-blue-900 dark:text-sky-200 inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
              Практическое задание
            </span>
            <span className="text-[11px] font-mono font-semibold text-blue-700 dark:text-sky-300 tabular-nums">
              +{activeLesson.task.xp} XP
            </span>
          </div>

          <p className="text-[13px] text-slate-800 dark:text-slate-100 leading-relaxed">
            {renderInlineCode(activeLesson.task.prompt)}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checking}
              onClick={onCheckTask}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{checking ? 'Проверка...' : 'Проверить задание'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowHint((h) => !h)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{showHint ? 'Скрыть подсказку' : 'Подсказка'}</span>
            </button>

            <button
              type="button"
              onClick={() => onLoadExample(activeLesson.task.solutionSql)}
              className="ml-auto text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 underline cursor-pointer"
            >
              Показать решение
            </button>
          </div>

          {showHint && (
            <div className="p-2.5 rounded bg-white dark:bg-[#0F141B] border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              {activeLesson.task.hint}
            </div>
          )}

          {checkResult && (
            <div
              className={`p-3 rounded-md border text-xs space-y-2 ${
                checkResult.passed
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                  : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 text-rose-900 dark:text-rose-200'
              }`}
            >
              <div className="flex items-start gap-2 font-semibold">
                {checkResult.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                )}
                <span>{checkResult.message}</span>
              </div>
              {checkResult.details && <p className="text-xs opacity-90">{checkResult.details}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function renderLessonMarkdown(md: string): React.ReactNode[] {
  const blocks = md.split(/\n\n+/);
  return blocks.map((block, idx) => {
    const trimmed = block.trim();
    if (trimmed.startsWith('```')) {
      const code = trimmed.replace(/^```sql?\n?/i, '').replace(/```$/, '');
      return (
        <pre
          key={idx}
          className="p-2.5 rounded bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto"
        >
          {code}
        </pre>
      );
    }
    if (trimmed.startsWith('### ')) {
      return (
        <h3 key={idx} className="text-sm font-semibold text-slate-900 dark:text-white pt-1">
          {renderInlineCode(trimmed.slice(4))}
        </h3>
      );
    }
    if (trimmed.startsWith('- ') || /^\d+\.\s/.test(trimmed)) {
      const lines = trimmed.split('\n');
      return (
        <ul key={idx} className="list-disc pl-5 space-y-1">
          {lines.map((line, i) => (
            <li key={i}>{renderInlineCode(line.replace(/^(?:-\s|\d+\.\s)/, ''))}</li>
          ))}
        </ul>
      );
    }
    return <p key={idx}>{renderInlineCode(trimmed)}</p>;
  });
}

function renderInlineCode(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith('`') && p.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-mono text-[12px] text-slate-900 dark:text-sky-300"
        >
          {p.slice(1, -1)}
        </code>
      );
    }
    if (p.startsWith('**') && p.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900 dark:text-white">
          {p.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{p}</React.Fragment>;
  });
}
