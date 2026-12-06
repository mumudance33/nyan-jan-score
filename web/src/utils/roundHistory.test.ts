import { describe, expect, it } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { RoundEvent, RoundState } from '../types/mahjong';
import { applyManualCorrection, applyRoundAction } from './mahjongEngine';
import { filterHistory, historyDetails } from './roundHistory';

const state: RoundState = {
  playerCount: 4,
  players: ['A', 'B', 'C', 'D'].map((name) => ({ id: name, name, score: 25000 })),
  dealerIndex: 0, roundWind: 0, roundNumber: 2, honba: 1, kyotaku: 2, ended: false,
};
const metadata = { id: 'win', matchId: 'match', halfGameId: 'half', occurredAt: '2026-01-01T10:00:00Z' };
const ron = applyRoundAction(state, getDefaultRules(4), {
  type: 'WIN', method: 'RON', loserId: 'C',
  winners: [{ playerId: 'B', value: { kind: 'HAN_FU', han: 1, fu: 30 } }],
  riichiPlayerIds: ['D'],
}, metadata).event;
const correction = applyManualCorrection(state, { scores: { A: 100 }, honba: 1 }, {
  ...metadata, id: 'correction', occurredAt: '2026-01-01T10:01:00Z',
}).event;

describe('半荘の記録', () => {
  it('半荘と種類で絞り、全件を新しい順に返す', () => {
    const older = Array.from({ length: 8 }, (_, index): RoundEvent => ({
      ...ron, id: `old-${index}`, occurredAt: `2026-01-01T09:00:0${index}Z`,
    }));
    const otherHalf = { ...ron, id: 'other', halfGameId: 'other' };
    const events = [ron, correction, ...older, otherHalf];
    expect(filterHistory(events, 'half', 'ALL')).toHaveLength(10);
    expect(filterHistory(events, 'half', 'ALL')[0].id).toBe('correction');
    expect(filterHistory(events, 'half', 'WIN')).toHaveLength(9);
    expect(filterHistory(events, 'half', 'MANUAL_CORRECTION').map((event) => event.id)).toEqual(['correction']);
    expect(filterHistory(events, 'new-half', 'ALL')).toEqual([]);
  });

  it('ロンのアガリ者・放銃者・供託と実際の点数変動を表示する', () => {
    const result = historyDetails(ron);
    expect(result.title).toBe('ロン');
    expect(result.details).toContain('東2局・1本場・供託 2本');
    expect(result.details).toContain('アガリ：B（1翻30符） +4,300点（点数変動）');
    expect(result.details).toContain('放銃：C');
    expect(result.details).toContain('供託：入力前 2本 → アガリ時 3本 → 結果 0本');
    expect(result.details).toContain('この局のリーチ：D');
  });

  it('ツモ、手動補正と旧データの詳細不足を表示する', () => {
    const tsumo = applyRoundAction(state, getDefaultRules(4), {
      type: 'WIN', method: 'TSUMO',
      winners: [{ playerId: 'A', value: { kind: 'LIMIT', limit: 'MANGAN' } }],
    }, metadata).event;
    expect(historyDetails(tsumo).title).toBe('ツモ');
    expect(historyDetails(tsumo).details.some((detail) => detail.includes('A（満貫）'))).toBe(true);
    expect(historyDetails(correction).details).toContain('本場：1本 → 2本');
    expect(historyDetails(correction).details).toContain('点数変動：A +100点');
    expect(historyDetails({ ...ron, action: undefined }).details).toContain('アガリの詳細は記録されていません。');
  });

  it('親と局の補正を履歴に表示する', () => {
    const event = applyManualCorrection(state, { dealerIndex: 1, roundWind: 1, roundNumber: 3 }, {
      ...metadata, id: 'position',
    }).event;
    expect(historyDetails(event).details).toContain('親：A → B');
    expect(historyDetails(event).details).toContain('局：東2局 → 南3局');
  });
});
