import { describe, expect, it } from 'vitest';
import { rollDice } from './dice';

describe('サイコロ', () => {
  it('余りの偏りを生む値を捨て、各目に均等に割り当てる', () => {
    let value = 0;
    const counts = Array(6).fill(0) as number[];
    for (let i = 0; i < 3000; i += 1) {
      const dice = rollDice((values) => {
        for (let index = 0; index < values.length; index += 1) values[index] = value++;
        return values;
      });
      for (const die of dice) counts[die - 1] += 1;
    }
    expect(counts).toEqual([1000, 1000, 1000, 1000, 1000, 1000]);
    let calls = 0;
    expect(rollDice((values) => {
      calls += 1;
      values.fill(calls === 1 ? 4_294_967_295 : 5);
      return values;
    })).toEqual([6, 6]);
    expect(calls).toBe(2);
  });

  it('実際の乱数で各目と出目の組み合わせに大きな偏りがない', () => {
    const counts = Array(36).fill(0) as number[];
    let invalid = 0;
    for (let i = 0; i < 72_000; i += 1) {
      const [a, b] = rollDice();
      if (!Number.isInteger(a) || a < 1 || a > 6 || !Number.isInteger(b) || b < 1 || b > 6) {
        invalid += 1;
      } else {
        counts[(a - 1) * 6 + b - 1] += 1;
      }
    }
    expect(invalid).toBe(0);
    for (const count of counts) {
      expect(count).toBeGreaterThan(1600);
      expect(count).toBeLessThan(2400);
    }
  });
});
