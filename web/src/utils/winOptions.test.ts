import { describe, expect, it } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import { calculateRuleWinPayment } from './mahjongEngine';
import { COMMON_FU_VALUES, FU_VALUES, handOptions, LIMITS, OTHER_FU_VALUES } from './winOptions';

describe('アガリ点数表', () => {
  it('通常の符とその他の符ですべての符を重複なく表示する', () => {
    expect(COMMON_FU_VALUES).toEqual([20, 30, 40, 50]);
    expect(OTHER_FU_VALUES).toEqual([25, 60, 70, 80, 90, 100, 110]);
    expect([...COMMON_FU_VALUES, ...OTHER_FU_VALUES].sort((a, b) => a - b)).toEqual(FU_VALUES);
  });
  it.each(['RON', 'TSUMO'] as const)('%s の全候補が点数計算に使える', (method) => {
    const options = handOptions(method);
    expect(options.filter((option) => option.value.kind === 'LIMIT')).toEqual(LIMITS);
    for (const option of options) {
      for (const dealer of [false, true]) {
        expect(() => calculateRuleWinPayment(option.value, method, dealer, getDefaultRules(4))).not.toThrow();
      }
    }
    for (const han of [1, 2, 3, 4]) {
      for (const fu of FU_VALUES) {
        const valid = !((fu === 20 || fu === 25) && han === 1) && !(method === 'RON' && fu === 20);
        expect(options.some((option) => option.label === `${fu}符${han}翻`)).toBe(valid);
      }
    }
  });
});
