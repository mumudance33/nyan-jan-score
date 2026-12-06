import type { Match } from '../types/mahjong';

export function matchSummary(match: Match): string {
  const lines = [
    'にゃん雀スコア 対局結果',
    `対局: ${match.title}`,
    `日時: ${new Date(match.createdAt).toLocaleString('ja-JP')}`,
    `登録メンバー: ${match.players.map((player) => player.name).join('、')}`,
  ];
  for (const half of match.halfGames) {
    lines.push(`第${half.number}半荘${half.settlement ? '' : '（進行中）'}`);
    if (half.settlement) {
      for (const result of half.settlement.results) {
        lines.push(`${result.rank}位 ${result.name}: ${result.finalScore.toLocaleString('ja-JP')}点 (${result.totalPoints > 0 ? '+' : ''}${result.totalPoints}pt)`);
      }
    } else {
      for (const player of half.state.players) {
        lines.push(`${player.name}: ${player.score.toLocaleString('ja-JP')}点`);
      }
    }
  }
  return lines.join('\n');
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Older Safari versions can require the synchronous selection fallback.
    }
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.focus();
  field.select();
  field.setSelectionRange(0, text.length);
  try {
    if (!document.execCommand('copy')) throw new Error('コピーできませんでした。表示されたテキストを手動でコピーしてください。');
  } finally {
    field.remove();
  }
}
