export function swapSeat(order: string[], seat: number, playerId: string): string[] {
  const previousSeat = order.indexOf(playerId);
  if (seat < 0 || seat >= order.length || previousSeat < 0) throw new Error('席順の指定が正しくありません。');
  const next = [...order];
  [next[seat], next[previousSeat]] = [next[previousSeat], next[seat]];
  return next;
}

export function initialWindLabel(seat: number, dealerSeat: number, playerCount: number): string {
  const winds = ['東', '南', '西', '北'];
  return `${winds[(seat - dealerSeat + playerCount) % playerCount]}家`;
}
