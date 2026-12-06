import { describe, expect, it } from 'vitest';
import { centerSeat } from './centerSeats';

describe('卓中央表示の席', () => {
  it('四麻の全席を各プレイヤーの方向に向ける', () => {
    expect([0, 1, 2, 3].map((index) => centerSeat(4, index))).toEqual([
      { position: 'bottom', rotation: 0 },
      { position: 'right', rotation: 270 },
      { position: 'top', rotation: 180 },
      { position: 'left', rotation: 90 },
    ]);
  });

  it('三麻は奥を空け、左右を各プレイヤーの方向に向ける', () => {
    expect([0, 1, 2].map((index) => centerSeat(3, index))).toEqual([
      { position: 'bottom', rotation: 0 },
      { position: 'right', rotation: 270 },
      { position: 'left', rotation: 90 },
    ]);
    expect(() => centerSeat(3, 3)).toThrow();
  });
});
