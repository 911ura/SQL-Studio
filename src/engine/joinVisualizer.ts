export type JoinKind = 'INNER' | 'LEFT' | 'RIGHT' | 'FULL' | 'CROSS';

export interface JoinStepFrame {
  stepIndex: number;
  phase: 'pair' | 'unmatched_left' | 'unmatched_right' | 'done';
  leftIndex: number | null;
  rightIndex: number | null;
  matched: boolean;
  description: string;
  accumulatedRows: {
    left: Record<string, string | number | null> | null;
    right: Record<string, string | number | null> | null;
    kind: 'match' | 'left_only' | 'right_only';
  }[];
}

export interface JoinSimulationData {
  leftTable: string;
  rightTable: string;
  leftKey: string;
  rightKey: string;
  joinType: JoinKind;
  leftColumns: string[];
  rightColumns: string[];
  leftRows: Record<string, string | number | null>[];
  rightRows: Record<string, string | number | null>[];
  frames: JoinStepFrame[];
}

export function buildJoinSimulation(
  leftTable: string,
  rightTable: string,
  leftKey: string,
  rightKey: string,
  joinType: JoinKind,
  leftColumns: string[],
  rightColumns: string[],
  leftRows: Record<string, string | number | null>[],
  rightRows: Record<string, string | number | null>[]
): JoinSimulationData {
  // Keep simulation focused & crisp on up to 8 rows per table so steps are digestible
  const lRows = leftRows.slice(0, 8);
  const rRows = rightRows.slice(0, 8);

  const frames: JoinStepFrame[] = [];
  const accumulated: JoinStepFrame['accumulatedRows'] = [];
  const matchedLeftIdx = new Set<number>();
  const matchedRightIdx = new Set<number>();

  let stepCounter = 0;

  for (let li = 0; li < lRows.length; li++) {
    const lRow = lRows[li];
    const lVal = lRow[leftKey];

    for (let ri = 0; ri < rRows.length; ri++) {
      const rRow = rRows[ri];
      const rVal = rRow[rightKey];

      const isMatch =
        joinType === 'CROSS'
          ? true
          : lVal !== null && rVal !== null && String(lVal) === String(rVal);

      if (isMatch) {
        matchedLeftIdx.add(li);
        matchedRightIdx.add(ri);
        accumulated.push({ left: lRow, right: rRow, kind: 'match' });
      }

      frames.push({
        stepIndex: stepCounter++,
        phase: 'pair',
        leftIndex: li,
        rightIndex: ri,
        matched: isMatch,
        description:
          joinType === 'CROSS'
            ? `CROSS JOIN: строка L#${li + 1} соединяется с R#${ri + 1}`
            : isMatch
              ? `Совпадение: ${leftTable}.${leftKey} (${String(lVal)}) = ${rightTable}.${rightKey} (${String(rVal)}) — строка добавлена в результат`
              : `Проверка: ${leftTable}.${leftKey} (${lVal === null ? 'NULL' : String(lVal)}) ≠ ${rightTable}.${rightKey} (${rVal === null ? 'NULL' : String(rVal)})`,
        accumulatedRows: [...accumulated],
      });
    }

    if ((joinType === 'LEFT' || joinType === 'FULL') && !matchedLeftIdx.has(li)) {
      accumulated.push({ left: lRow, right: null, kind: 'left_only' });
      frames.push({
        stepIndex: stepCounter++,
        phase: 'unmatched_left',
        leftIndex: li,
        rightIndex: null,
        matched: false,
        description: `${joinType} JOIN: для L#${li + 1} (${leftKey}=${lVal === null ? 'NULL' : String(lVal)}) не нашлось пары справа — дополняем правые поля NULL`,
        accumulatedRows: [...accumulated],
      });
    }
  }

  if (joinType === 'RIGHT' || joinType === 'FULL') {
    for (let ri = 0; ri < rRows.length; ri++) {
      if (!matchedRightIdx.has(ri)) {
        const rRow = rRows[ri];
        accumulated.push({ left: null, right: rRow, kind: 'right_only' });
        frames.push({
          stepIndex: stepCounter++,
          phase: 'unmatched_right',
          leftIndex: null,
          rightIndex: ri,
          matched: false,
          description: `${joinType} JOIN: для R#${ri + 1} (${rightKey}=${rRow[rightKey] === null ? 'NULL' : String(rRow[rightKey])}) не нашлось пары слева — дополняем левые поля NULL`,
          accumulatedRows: [...accumulated],
        });
      }
    }
  }

  frames.push({
    stepIndex: stepCounter,
    phase: 'done',
    leftIndex: null,
    rightIndex: null,
    matched: true,
    description: `Готово! Итоговых строк: ${accumulated.length}`,
    accumulatedRows: [...accumulated],
  });

  return {
    leftTable,
    rightTable,
    leftKey,
    rightKey,
    joinType,
    leftColumns,
    rightColumns,
    leftRows: lRows,
    rightRows: rRows,
    frames,
  };
}
