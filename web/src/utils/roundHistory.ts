import type { RoundEvent, WinHandValue } from '../types/mahjong';

export type HistoryFilter = 'ALL' | 'WIN' | 'MANUAL_CORRECTION';

const WINDS = ['東', '南', '西'];
const LIMIT_NAMES: Record<NonNullable<WinHandValue['limit']>, string> = {
  MANGAN: '満貫', HANEMAN: '跳満', BAIMAN: '倍満', SANBAIMAN: '三倍満', YAKUMAN: '役満',
};

function handLabel(value: WinHandValue): string {
  if (value.kind === 'HAN_FU') return `${value.han}翻${value.fu}符`;
  if (!value.limit) return '点数情報なし';
  if (value.limit === 'YAKUMAN' && (value.yakumanMultiplier ?? 1) > 1) {
    return `${value.yakumanMultiplier}倍役満`;
  }
  return LIMIT_NAMES[value.limit];
}

function playerName(event: RoundEvent, playerId: string): string {
  return event.before.players.find((player) => player.id === playerId)?.name ?? playerId;
}

function deltaLabel(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toLocaleString('ja-JP')}点`;
}

export function filterHistory(events: RoundEvent[], halfGameId: string, filter: HistoryFilter): RoundEvent[] {
  return events.filter((event) => event.halfGameId === halfGameId && (filter === 'ALL' || event.type === filter))
    .slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

export function historyDetails(event: RoundEvent): { title: string; details: string[] } {
  const before = event.before;
  const details = [`${WINDS[before.roundWind] ?? '?'}${before.roundNumber}局・${before.honba}本場・供託 ${before.kyotaku}本`];
  const action = event.action;
  let title = event.type === 'UNDO' ? '1手戻す' : event.description;
  if (event.type === 'WIN' && action?.type === 'WIN') {
    title = action.method === 'RON' ? 'ロン' : 'ツモ';
    const wins = action.winners.map((winner) => {
      const delta = event.scoreDeltas[winner.playerId];
      return `${playerName(event, winner.playerId)}（${handLabel(winner.value)}）${delta === undefined ? '' : ` ${deltaLabel(delta)}`}`;
    });
    details.push(`アガリ：${wins.join('、')}（点数変動）`);
    if (action.method === 'RON' && action.loserId) details.push(`放銃：${playerName(event, action.loserId)}`);
    const riichiIds = [...(before.declaredRiichiPlayerIds ?? []), ...(action.riichiPlayerIds ?? [])];
    if (riichiIds.length) {
      details.push(`この局のリーチ：${riichiIds.map((id) => playerName(event, id)).join('、')}`);
    }
    const total = before.kyotaku + (action.riichiPlayerIds?.length ?? 0);
    details.push(`供託：入力前 ${before.kyotaku}本 → アガリ時 ${total}本 → 結果 ${event.after.kyotaku}本`);
  } else if (event.type === 'WIN') {
    details.push('アガリの詳細は記録されていません。');
  }
  const changes = before.players.flatMap((player) => {
    const delta = event.scoreDeltas[player.id];
    return delta ? [`${player.name} ${deltaLabel(delta)}`] : [];
  });
  if (changes.length) details.push(`点数変動：${changes.join('、')}`);
  if (event.type === 'WIN' && action?.type === 'WIN') {
    details.push('点数変動には本場・供託・この局のリーチ料を含みます。');
  }
  if (event.type === 'MANUAL_CORRECTION') {
    if (event.honbaDelta) details.push(`本場：${before.honba}本 → ${event.after.honba}本`);
    if (event.kyotakuDelta) details.push(`供託：${before.kyotaku}本 → ${event.after.kyotaku}本`);
    if (before.dealerIndex !== event.after.dealerIndex) {
      details.push(`親：${before.players[before.dealerIndex]?.name ?? '不明'} → ${event.after.players[event.after.dealerIndex]?.name ?? '不明'}`);
    }
    if (before.roundWind !== event.after.roundWind || before.roundNumber !== event.after.roundNumber) {
      details.push(`局：${WINDS[before.roundWind]}${before.roundNumber}局 → ${WINDS[event.after.roundWind]}${event.after.roundNumber}局`);
    }
  }
  return { title, details };
}
