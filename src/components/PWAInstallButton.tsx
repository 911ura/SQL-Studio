import React, { useState } from 'react';
import { Check, Copy, MonitorDown, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isElectron, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  if (isInstalled || isElectron) {
    return null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) setShowGuide(true);
    } else {
      setShowGuide(true);
    }
  };

  const electronCmd = 'npm install && npm install -D electron electron-builder && npm run electron:build';

  const copyCommand = () => {
    navigator.clipboard?.writeText(electronCmd);
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 2000);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleAction}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/50 hover:bg-blue-100 dark:hover:bg-sky-900/60 text-blue-700 dark:text-sky-300 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
        title="Установить SQL Studio на компьютер (PWA / Windows)"
      >
        <MonitorDown className="w-3.5 h-3.5" />
        <span>Установить на ПК</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141A23] shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MonitorDown className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Установка SQL Studio на ПК (оффлайн)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-xs text-slate-700 dark:text-slate-300">
              {isIOS ? (
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141B] space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Установка на iPhone / iPad (Safari)
                  </div>
                  <p>1. Нажмите кнопку «Поделиться» в панели Safari.</p>
                  <p>2. Выберите «На экран Домой».</p>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141B] space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Способ 1 — PWA-приложение Windows (Edge / Chrome)
                  </div>
                  <p>
                    Откройте прямую ссылку приложения в отдельной вкладке браузера (не во встроенном фрейме) и
                    нажмите значок установки в адресной строке или:
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Edge: ⋯ → Приложения → Установить этот сайт как приложение
                    <br />
                    Chrome: ⋮ → Сохранить и поделиться → Установить страницу как приложение
                  </p>
                </div>
              )}

              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141B] space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Способ 2 — Локальный запуск без интернета
                </div>
                <p>
                  Скачайте архив проекта, установите Node.js и выполните в папке проекта{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono">
                    npm install && npm run dev
                  </code>
                  . Весь SQLite WASM кешируется локально.
                </p>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141B] space-y-2">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Способ 3 — Сборка нативного .EXE (Electron)
                </div>
                <p>В проекте подготовлена конфигурация Electron (`electron/main.cjs` и `electron-builder.json`):</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 rounded bg-slate-900 text-sky-300 font-mono text-[11px] overflow-x-auto whitespace-nowrap">
                    {electronCmd}
                  </code>
                  <button
                    type="button"
                    onClick={copyCommand}
                    className="p-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    title="Скопировать команду"
                  >
                    {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
