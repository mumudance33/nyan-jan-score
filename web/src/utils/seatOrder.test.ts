import { describe, expect, it } from 'vitest';
import { initialWindLabel, swapSeat } from './seatOrder';

describe('次の半荘の席順', () => {
  it('選んだ人と元の席を入れ替え、全員を一度ずつ残す', () => {
    const order = ['a', 'b', 'c', 'd'];
    expect(swapSeat(order, 0, 'c')).toEqual(['c', 'b', 'a', 'd']);
    expect(swapSeat(order, 1, 'b')).toEqual(order);
    expect(order).toEqual(['a', 'b', 'c', 'd']);
    expect(() => swapSeat(order, 0, 'missing')).toThrow();
  });

  it('起家の位置から人数に応じた席風を示す', () => {
    expect([0, 1, 2, 3].map((seat) => initialWindLabel(seat, 2, 4))).toEqual(['西家', '北家', '東家', '南家']);
    expect([0, 1, 2].map((seat) => initialWindLabel(seat, 1, 3))).toEqual(['西家', '東家', '南家']);
  });
});
