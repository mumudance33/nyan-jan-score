import type { Match } from '../types/mahjong';
import type { PlayerStatistics } from './statistics';

function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function csv(rows: (string | number)[][]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

export function buildMatchResultsCsv(matches: Match[]): string {
  const rows: (string | number)[][] = [[
    '日時', '対局名', '半荘番号', '人数', '順位', 'プレイヤー名', '最終持ち点', '合計精算ポイント',
  ]];
  for (const match of matches) {
    for (const halfGame of match.halfGames) {
      if (halfGame.status !== 'SETTLED' || !halfGame.settlement) continue;
      for (const result of halfGame.settlement.results) {
        rows.push([
          halfGame.startedAt,
          match.title,
          halfGame.number,
          match.rules.playerCount,
          result.rank,
          result.name,
          result.finalScore,
          result.totalPoints,
        ]);
      }
    }
  }
  return csv(rows);
}

export function buildPlayerStatisticsCsv(statistics: PlayerStatistics[]): string {
  const rows: (string | number)[][] = [[
    'プレイヤー名', '対局数', '平均順位', '通算ポイント', '総参加局数', '平均アガリ点', '放銃回数', '放銃率', 'リーチ率',
  ]];
  for (const player of statistics) {
    rows.push([
      player.name,
      player.games,
      player.averageRank.toFixed(2),
      player.totalPoints.toFixed(1),
      player.rounds,
      !player.agariDataComplete ? '記録不足' : player.averageAgariPoints === null ? '' : Math.round(player.averageAgariPoints),
      player.dealIns,
      `${(player.dealInRate * 100).toFixed(1)}%`,
      `${(player.riichiRate * 100).toFixed(1)}%`,
    ]);
  }
  return csv(rows);
}
