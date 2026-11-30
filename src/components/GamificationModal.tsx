import React from 'react';
import { Award, CheckCircle2, Trophy, X } from 'lucide-react';
import { UserProgress } from '../types/sql';

interface GamificationModalProps {
  open: boolean;
  onClose: () => void;
  progress: UserProgress;
  totalLessons: number;
}

export const ACHIEVEMENTS = [
  { id: 'first_query', title: 'Первый запрос', desc: 'Выполните свой первый SQL-запрос в песочнице.' },
  { id: 'first_lesson', title: 'Ученик SQL', desc: 'Успешно пройдите первый практический урок.' },
  { id: 'five_lessons', title: 'Уверенный практик', desc: 'Завершите 5 интерактивных заданий.' },
  { id: 'all_lessons', title: 'Мастер курса', desc: 'Пройдите все уроки учебного курса.' },
  { id: 'db_explorer', title: 'Исследователь схем', desc: 'Поработайте минимум с 3 разными базами данных.' },
  { id: 'explain_user', title: 'Оптимизатор', desc: 'Изучите план выполнения запроса через EXPLAIN.' },
  { id: 'tx_master', title: 'Хранитель ACID', desc: 'Зафиксируйте явную транзакцию через COMMIT.' },
];

export function getDeveloperRank(xp: number): { title: string; nextXp: number } {
  if (xp < 150) return { title: 'Стажёр SQL', nextXp: 150 };
  if (xp < 400) return { title: 'Джуниор аналитик', nextXp: 400 };
  if (xp < 800) return { title: 'Мидл разработчик БД', nextXp: 800 };
  return { title: 'Архитектор данных', nextXp: 1200 };
}

export const GamificationModal: React.FC<GamificationModalProps> = ({
  open,
  onClose,
  progress,
  totalLessons,
}) => {
  if (!open) return null;

  const rank = getDeveloperRank(progress.xp);
  const pct = Math.min(100, Math.round((progress.xp / rank.nextXp) * 100));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141A23] shadow-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Прогресс обучения и достижения
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Rank & XP Bar */}
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141B] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900 dark:text-white">{rank.title}</span>
              <span className="font-mono text-blue-600 dark:text-sky-400 font-semibold tabular-nums">
                {progress.xp} / {rank.nextXp} XP
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-blue-600 dark:bg-sky-400 transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums pt-1">
              <span>Уроков пройдено: {progress.completedLessonIds.length} / {totalLessons}</span>
              <span>Запросов выполнено: {progress.queriesExecuted}</span>
            </div>
          </div>

          {/* Achievements */}
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {ACHIEVEMENTS.map((ach) => {
              const unlocked = progress.unlockedAchievements.includes(ach.id);
              return (
                <div
                  key={ach.id}
                  className={`p-2.5 rounded-lg border flex items-start gap-3 ${
                    unlocked
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25'
                      : 'border-slate-200 dark:border-slate-800 opacity-60'
                  }`}
                >
                  {unlocked ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Award className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{ach.title}</div>
                    <div className="text-slate-500 dark:text-slate-400">{ach.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
