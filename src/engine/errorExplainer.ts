import { ExplainedError, SqlDialect } from '../types/sql';

export function explainSqlError(
  rawMessage: string,
  sql = '',
  dialect: SqlDialect = 'sqlite'
): ExplainedError {
  const msg = rawMessage.trim();
  const lower = msg.toLowerCase();
  const sqlClean = sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();

  if (
    dialect === 'sqlite' &&
    ((lower.includes('near "database"') && /\b(?:CREATE|DROP)\s+DATABASE\b/i.test(sqlClean)) ||
      (lower.includes('near "use"') && /(?:^|;)\s*USE\s+\S+/i.test(sqlClean)))
  ) {
    return {
      rawMessage: msg,
      title: 'Команда CREATE DATABASE / USE не поддерживается в SQLite',
      whyWrong:
        'В диалекте SQLite вся база данных уже открыта как единый файл — отдельных серверных баз внутри неё нет. Команды CREATE DATABASE / USE работают в серверных СУБД (переключите диалект вверху на MySQL, PostgreSQL или MS SQL, если хотите эмулировать создание новой БД).',
      howToFix:
        'Для создания новой таблицы в текущей базе SQLite используйте CREATE TABLE имя_таблицы (...), либо выберите диалект MySQL / PostgreSQL в верхней панели.',
      example: `CREATE TABLE my_first_table (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  title TEXT NOT NULL,\n  created_at TEXT DEFAULT CURRENT_TIMESTAMP\n);`,
    };
  }

  if (
    dialect !== 'sqlite' &&
    ((lower.includes('near "database"') && /\b(?:CREATE|DROP)\s+DATABASE\b/i.test(sqlClean)) ||
      (lower.includes('near "use"') && /(?:^|;)\s*USE\b/i.test(sqlClean)))
  ) {
    return {
      rawMessage: msg,
      title: 'Некорректный синтаксис команды управления базой данных',
      whyWrong:
        'В команде CREATE DATABASE / DROP DATABASE / USE не указано корректное имя базы данных или присутствуют лишние символы.',
      howToFix:
        'Укажите имя базы данных сразу после ключевого слова, например CREATE DATABASE my_db; или USE my_db;.',
      example: `CREATE DATABASE my_db;\nUSE my_db;`,
    };
  }

  if (lower.includes('database') && lower.includes('already exists')) {
    return {
      rawMessage: msg,
      title: 'База данных уже существует',
      whyWrong: `База данных с таким именем уже создана (${msg}).`,
      howToFix: 'Используйте CREATE DATABASE IF NOT EXISTS имя_бд; или переключитесь на неё командой USE имя_бд;.',
    };
  }

  if (lower.includes('unknown database')) {
    return {
      rawMessage: msg,
      title: 'База данных не найдена',
      whyWrong: `Указанная база данных не существует (${msg}).`,
      howToFix: 'Выполните SHOW DATABASES; для просмотра доступных баз или создайте её через CREATE DATABASE имя_бд;.',
    };
  }

  if (lower.includes('cannot drop built-in')) {
    return {
      rawMessage: msg,
      title: 'Встроенную учебную базу нельзя удалить',
      whyWrong: 'Учебные базы курса защищены от удаления командой DROP DATABASE.',
      howToFix: 'Если вы хотите очистить внесённые изменения в учебной базе, нажмите кнопку «Сброс БД» на верхней панели.',
    };
  }

  if (lower.includes('already exists') && lower.includes('table')) {
    const match = msg.match(/table\s+([^\s;]+)\s+already exists/i);
    const tbl = match ? match[1] : 'таблица';
    return {
      rawMessage: msg,
      title: `Таблица «${tbl}» уже существует`,
      whyWrong: `В текущей базе данных уже есть таблица с таким именем (${tbl}).`,
      howToFix: `Используйте CREATE TABLE IF NOT EXISTS ${tbl} (...) или выберите другое имя (либо удалите старую через DROP TABLE ${tbl};).`,
    };
  }

  const createTableNoColsMatch = sqlClean.match(
    /(?:^|;)\s*CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(;]+)\s*(?:;|$)/i
  );
  if ((lower.includes('syntax error') || lower.includes('incomplete input')) && createTableNoColsMatch) {
    const tblName = createTableNoColsMatch[1];
    const exampleDdl =
      dialect === 'mysql'
        ? `CREATE TABLE ${tblName} (\n  id INT AUTO_INCREMENT PRIMARY KEY,\n  name VARCHAR(100) NOT NULL,\n  position VARCHAR(100)\n);`
        : dialect === 'postgresql'
          ? `CREATE TABLE ${tblName} (\n  id SERIAL PRIMARY KEY,\n  name TEXT NOT NULL,\n  position TEXT\n);`
          : dialect === 'mssql'
            ? `CREATE TABLE ${tblName} (\n  id INT IDENTITY(1,1) PRIMARY KEY,\n  name NVARCHAR(100) NOT NULL,\n  position NVARCHAR(100)\n);`
            : `CREATE TABLE ${tblName} (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  name TEXT NOT NULL,\n  position TEXT\n);`;

    return {
      rawMessage: msg,
      title: 'В команде CREATE TABLE не указаны столбцы',
      whyWrong:
        `Вы указали только имя таблицы «${tblName}», но в SQL нельзя создать таблицу совсем без столбцов — обязательно нужно описать хотя бы один столбец и его тип в круглых скобках (...).`,
      howToFix:
        'Добавьте список столбцов с типами данных в круглых скобках после имени таблицы.',
      example: exampleDdl,
    };
  }

  if (lower.includes('no such table')) {
    const match = msg.match(/no such table:\s*([^\s;]+)/i);
    const tbl = match ? match[1] : 'указанная таблица';
    return {
      rawMessage: msg,
      title: `Таблица «${tbl}» не найдена`,
      whyWrong: `В текущей выбранной базе данных нет таблицы с именем «${tbl}». Возможно, допущена опечатка, неверно выбран регистр/пробел, либо сейчас открыта другая база данных.`,
      howToFix: `Проверьте список таблиц в левой панели «Структура БД» или выполните SHOW TABLES; (в SQLite: SELECT name FROM sqlite_master WHERE type='table';).`,
      example: `SELECT name FROM sqlite_master WHERE type = 'table';`,
    };
  }

  if (lower.includes('no such column')) {
    const match = msg.match(/no such column:\s*([^\s;]+)/i);
    const col = match ? match[1] : 'указанный столбец';
    return {
      rawMessage: msg,
      title: `Столбец «${col}» не существует`,
      whyWrong: `В таблице(ах) из секции FROM/JOIN отсутствует столбец «${col}». Частая причина — двойные кавычки вместо одинарных для текстового значения (в SQL "текст" трактуется как имя столбца!).`,
      howToFix: `Проверьте точное имя столбца в схеме слева. Если «${col}» — это текстовое значение для сравнения, используйте одинарные кавычки '${col}'.`,
      example: `SELECT * FROM employees WHERE position = 'Разработчик'; -- одинарные кавычки!`,
    };
  }

  if (lower.includes('ambiguous column name')) {
    const match = msg.match(/ambiguous column name:\s*([^\s;]+)/i);
    const col = match ? match[1] : 'id';
    return {
      rawMessage: msg,
      title: `Неоднозначное имя столбца «${col}»`,
      whyWrong: `В запросе с JOIN участвуют две или более таблиц, и у нескольких из них есть столбец «${col}» (например, id или name). СУБД не может угадать, из какой таблицы его брать.`,
      howToFix: `Укажите префикс имени таблицы или её псевдонима перед столбцом: например, e.${col} или d.${col}.`,
      example: `SELECT e.id, e.full_name, d.name\nFROM employees e\nJOIN departments d ON e.department_id = d.id;`,
    };
  }

  if (lower.includes('unique constraint failed')) {
    const match = msg.match(/UNIQUE constraint failed:\s*(.+)/i);
    const field = match ? match[1] : 'поле';
    return {
      rawMessage: msg,
      title: `Нарушение уникальности (${field})`,
      whyWrong: `Вы пытаетесь вставить или изменить строку так, что значение в уникальном столбце (${field}) дублирует уже существующую запись. Первичные ключи (PRIMARY KEY) и поля UNIQUE запрещают повторы.`,
      howToFix: `Используйте другое уникальное значение, опустите автоинкрементный id при INSERT или обновите существующую строку через UPDATE.`,
    };
  }

  if (lower.includes('foreign key constraint failed')) {
    return {
      rawMessage: msg,
      title: 'Нарушение внешнего ключа (FOREIGN KEY)',
      whyWrong: `Операция нарушает ссылочную целостность: либо вы пытаетесь вставить ID родительской записи, которого не существует в связанной таблице, либо удаляете запись, на которую ссылаются дочерние строки.`,
      howToFix: `Сначала убедитесь, что родительская запись с таким id существует. При удалении сначала удалите зависимые строки (или используйте ON DELETE CASCADE в схеме).`,
    };
  }

  if (lower.includes('not null constraint failed')) {
    const match = msg.match(/NOT NULL constraint failed:\s*(.+)/i);
    const field = match ? match[1] : 'обязательное поле';
    return {
      rawMessage: msg,
      title: `Обязательное поле не заполнено (${field})`,
      whyWrong: `Столбец ${field} объявлен с ограничением NOT NULL, поэтому база данных запрещает сохранять в него пустое значение (NULL).`,
      howToFix: `Передайте корректное значение для ${field} в списке столбцов INSERT или в SET при UPDATE.`,
    };
  }

  if (lower.includes('check constraint failed')) {
    return {
      rawMessage: msg,
      title: 'Нарушено правило проверки CHECK',
      whyWrong: `Значение не прошло бизнес-ограничение таблицы (например, отрицательная цена/зарплата, рейтинг вне диапазона 1..5 или недопустимый статус).`,
      howToFix: `Откройте DDL таблицы (или ER-диаграмму) и проверьте допустимые значения в условии CHECK (...).`,
    };
  }

  if (lower.includes('misuse of aggregate')) {
    return {
      rawMessage: msg,
      title: 'Некорректное использование агрегатной функции',
      whyWrong: `Агрегатные функции (COUNT, SUM, AVG, MIN, MAX) нельзя вызывать внутри WHERE, потому что WHERE выполняется ДО группировки строк.`,
      howToFix: `Перенесите условие с агрегатом в секцию HAVING (после GROUP BY), либо используйте подзапрос / CTE.`,
      example: `SELECT city, COUNT(*) AS cnt\nFROM customers\nGROUP BY city\nHAVING COUNT(*) > 1;`,
    };
  }

  if (lower.includes('cannot start a transaction within a transaction')) {
    return {
      rawMessage: msg,
      title: 'Транзакция уже открыта',
      whyWrong: `Вы вызвали BEGIN, пока предыдущая транзакция ещё не завершена. SQLite не поддерживает вложенные BEGIN (для вложенных точек отката используется SAVEPOINT).`,
      howToFix: `Завершите текущую транзакцию кнопкой COMMIT или ROLLBACK (либо используйте SAVEPOINT sp1;).`,
    };
  }

  if (lower.includes('cannot commit') || lower.includes('cannot rollback')) {
    return {
      rawMessage: msg,
      title: 'Нет активной транзакции',
      whyWrong: `Команда COMMIT или ROLLBACK возможна только после открытия транзакции через BEGIN. Сейчас все запросы выполняются в режиме автофиксации (autocommit).`,
      howToFix: `Сначала выполните BEGIN TRANSACTION;, внесите изменения, и затем примените COMMIT; или отмените ROLLBACK;.`,
    };
  }

  if (lower.includes('syntax error')) {
    const near = msg.match(/near\s+"([^"]+)"/i);
    const token = near ? near[1] : '';
    return {
      rawMessage: msg,
      title: token ? `Синтаксическая ошибка рядом с «${token}»` : 'Синтаксическая ошибка в SQL-запросе',
      whyWrong: `Парсер SQL не смог разобрать конструкцию${token ? ` возле «${token}»` : ''}. Частые причины: пропущенная запятая, незакрытая скобка/кавычка, неверный порядок ключевых слов (SELECT → FROM → WHERE → GROUP BY → HAVING → ORDER BY → LIMIT) или зарезервированное слово в качестве имени.`,
      howToFix: `Проверьте запятые между столбцами, парность скобок и порядок секций запроса. Если используете синтаксис PostgreSQL/MySQL/MS SQL — проверьте выбранный диалект вверху.`,
    };
  }

  if (lower.includes('incomplete input')) {
    return {
      rawMessage: msg,
      title: 'Незавершённый SQL-запрос',
      whyWrong: `Запрос обрывается до логического конца — вероятно, не закрыта строковая кавычка '...' или круглая скобка (...).`,
      howToFix: `Проверьте, что все открытые кавычки и скобки закрыты.`,
    };
  }

  const dialectLabel =
    dialect === 'mysql'
      ? 'эмулятор MySQL'
      : dialect === 'postgresql'
        ? 'эмулятор PostgreSQL'
        : dialect === 'mssql'
          ? 'эмулятор MS SQL'
          : dialect === 'mongodb'
            ? 'эмулятор MongoDB'
            : 'СУБД SQLite';

  return {
    rawMessage: msg,
    title: 'Ошибка выполнения SQL-запроса',
    whyWrong: `${dialectLabel} отклонил запрос с сообщением: ${msg}`,
    howToFix: `Проверьте имена таблиц и столбцов в левой панели, а также корректность выражений и типов данных.`,
  };
}
