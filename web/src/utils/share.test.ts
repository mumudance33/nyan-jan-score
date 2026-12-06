import { describe, expect, it } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { Match } from '../types/mahjong';
import { matchSummary } from './share';

describe('対局共有', () => {
  it('日時・参加者・半荘の順位と点数を表示する', () => {
    const players = ['A', 'B', 'C'].map((name) => ({ id: name, name }));
    const match: Match = {
      id: 'm', title: '対局名', status: 'FINISHED',
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      rules: getDefaultRules(3), players,
      halfGames: [{
        id: 'h', number: 1, startedAt: '2026-01-01T00:00:00.000Z', status: 'SETTLED',
        state: { playerCount: 3, players: players.map((player) => ({ ...player, score: 35000 })),
          dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: true },
        settlement: { results: [{ playerId: 'A', name: 'A', rank: 1, finalScore: 40000,
          scoreDiffPoints: 5, roundingAdjustment: 0, okaPoints: 0, umaPoints: 0, totalPoints: 5 }],
          remainingKyotaku: 0, totalPointsBeforeZeroAdjustment: 5, zeroSumAdjustment: 0 },
      }],
    };
    const text = matchSummary(match);
    expect(text).toContain('対局名');
    expect(text).toContain('日時:');
    expect(text).toContain('A、B、C');
    expect(text).toContain('第1半荘');
    expect(text).toContain('1位 A: 40,000点 (+5pt)');
  });
});
