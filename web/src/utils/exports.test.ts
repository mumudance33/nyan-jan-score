import { describe, expect, it } from 'vitest';
import type { HalfGame, Match } from '../types/mahjong';
import { getDefaultRules } from '../constants/rules';
import type { PlayerStatistics } from './statistics';
import { buildMatchResultsCsv, buildPlayerStatisticsCsv } from './exports';

describe('CSV出力', () => {
  it('UTF-8 BOM、引用符と数式として扱われる文字列への対策を含める', () => {
    const player: PlayerStatistics = {
      playerId: 'p1',
      name: '=HYPERLINK("https://example.invalid")',
      games: 1,
      averageRank: 1,
      totalPoints: -2,
      topRate: 1,
      lastRate: 0,
      rounds: 2,
      rateRounds: 2,
      wins: 1,
      tsumos: 0,
      dealIns: 1,
      riichis: 0,
      winRate: 0.5,
      dealInRate: 0.5,
      riichiRate: 0,
      averageAgariPoints: null,
      agariDataComplete: false,
    };
    const output = buildPlayerStatisticsCsv([player]);
    expect(output.charCodeAt(0)).toBe(0xfeff);
    expect(output).toContain(`"'=HYPERLINK(""https://example.invalid"")"`);
    expect(output).toContain('"記録不足"');
    expect(output).toContain("'-2.0");
  });

  it('対局結果CSVをBOM付きで出力し、名前や対局名の式を無害化する', () => {
    const players = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id }));
    const halfGame: HalfGame = {
      id: 'half',
      number: 1,
      startedAt: '2026-01-01T00:00:00.000Z',
      status: 'SETTLED',
      state: {
        playerCount: 4,
        players: players.map((player) => ({ ...player, score: 25_000 })),
        dealerIndex: 0,
        roundWind: 0,
        roundNumber: 1,
        honba: 0,
        kyotaku: 0,
        ended: true,
      },
      settlement: {
        results: players.map((player, index) => ({
          playerId: player.id,
          name: index === 0 ? '+cmd' : player.name,
          finalScore: 25_000,
          rank: index + 1,
          scoreDiffPoints: 0,
          roundingAdjustment: 0,
          okaPoints: 0,
          umaPoints: 0,
          totalPoints: 0,
        })),
        remainingKyotaku: 0,
        totalPointsBeforeZeroAdjustment: 0,
        zeroSumAdjustment: 0,
      },
    };
    const match: Match = {
      id: 'match',
      title: '=Danger',
      status: 'FINISHED',
      createdAt: halfGame.startedAt,
      updatedAt: halfGame.startedAt,
      rules: getDefaultRules(4),
      players,
      halfGames: [halfGame],
    };
    const output = buildMatchResultsCsv([match]);
    expect(output.charCodeAt(0)).toBe(0xfeff);
    expect(output).toContain("'+cmd");
    expect(output).toContain("'=Danger");
  });
});
