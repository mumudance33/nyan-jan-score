import type { PlayerCount } from '../types/mahjong';

const CENTER_SEATS = {
  3: [
    { position: 'bottom', rotation: 0 },
    { position: 'right', rotation: 270 },
    { position: 'left', rotation: 90 },
  ],
  4: [
    { position: 'bottom', rotation: 0 },
    { position: 'right', rotation: 270 },
    { position: 'top', rotation: 180 },
    { position: 'left', rotation: 90 },
  ],
} as const;

export function centerSeat(playerCount: PlayerCount, index: number) {
  const seat = CENTER_SEATS[playerCount][index];
  if (!seat) throw new Error('卓中央表示の席が正しくありません。');
  return seat;
}
