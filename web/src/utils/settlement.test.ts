import { describe, expect, it } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { RoundPlayer, RoundState } from '../types/mahjong';
import { calculateSettlement } from './settlement';

function settlementState(scores: number[], kyotaku = 0): RoundState {
  const players: RoundPlayer[] = scores.map((score, index) => ({
    id: `p${index}`,
    name: `Player ${index}`,
    score,
  }));
  return {
    playerCount: scores.length as 3 | 4,
    players,
    dealerIndex: 0,
    roundWind: 2,
    roundNumber: 1,
    honba: 0,
    kyotaku,
    ended: true,
  };
}

describe('半荘精算', () => {
  it('初期ルールでオカ・ウマを反映し、合計を0にする', () => {
    const result = calculateSettlement(settlementState([35_000, 25_000, 25_000, 15_000]), getDefaultRules(4));
    expect(result.results.map((player) => player.totalPoints)).toEqual([40, 0, -10, -30]);
    expect(result.results.map((player) => player.rank)).toEqual([1, 2, 3, 4]);
    expect(result.results.reduce((sum, player) => sum + player.totalPoints, 0)).toBeCloseTo(0, 10);
  });

  it('五捨六入は差分の絶対値で端数処理する', () => {
    const rules = { ...getDefaultRules(4), hasOka: false, uma: [0, 0, 0, 0] };
    const result = calculateSettlement(settlementState([30_500, 29_500, 30_600, 29_400]), rules);
    expect(result.results.map((player) => player.scoreDiffPoints)).toEqual([1, 0, 0, -1]);
    expect(result.results.reduce((sum, player) => sum + player.totalPoints, 0)).toBe(0);
  });

  it('0.1ポイント計算では100点差を0.1ポイントとして保持する', () => {
    const rules = {
      ...getDefaultRules(4),
      hasOka: false,
      uma: [0, 0, 0, 0],
      pointRounding: 'TENTH_POINT' as const,
    };
    const result = calculateSettlement(settlementState([30_400, 29_800, 29_900, 29_900]), rules);
    expect(result.results.map((player) => player.scoreDiffPoints)).toEqual([0.4, -0.1, -0.1, -0.2]);
    expect(result.results.reduce((sum, player) => sum + player.totalPoints, 0)).toBeCloseTo(0, 10);
  });

  it('同点上家取りは親から近い席を優先し、同着設定はウマを均等配分する', () => {
    const tied = settlementState([30_000, 30_000, 20_000, 20_000]);
    const headBump = calculateSettlement(tied, {
      ...getDefaultRules(4),
      hasOka: false,
      uma: [20, 10, -10, -20],
      tieRule: 'ATAMAHANE',
    });
    expect(headBump.results.filter((player) => player.rank === 1).map((player) => player.playerId)).toEqual(['p0']);

    const split = calculateSettlement(tied, {
      ...getDefaultRules(4),
      hasOka: false,
      uma: [20, 10, -10, -20],
      tieRule: 'SPLIT',
    });
    expect(split.results.slice(0, 2).map((player) => player.umaPoints)).toEqual([15, 15]);
    expect(split.results.slice(2).map((player) => player.umaPoints)).toEqual([-15, -15]);
  });

  it('残存供託をトップ取得または100点単位で均等分配する', () => {
    const state = settlementState([30_000, 30_000, 20_000, 20_000], 1);
    const takeAll = calculateSettlement(state, {
      ...getDefaultRules(4),
      hasOka: false,
      uma: [0, 0, 0, 0],
    });
    expect(takeAll.results[0].finalScore).toBe(31_000);
    expect(takeAll.remainingKyotaku).toBe(0);

    const split = calculateSettlement(state, {
      ...getDefaultRules(4),
      hasOka: false,
      uma: [0, 0, 0, 0],
      kyotakuSettlement: 'DISTRIBUTE_EVENLY',
    });
    expect(split.results.map((player) => player.finalScore)).toEqual([30_300, 30_300, 20_200, 20_200]);
  });
});
