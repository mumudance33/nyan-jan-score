export function swapSeat(order: string[], seat: number, playerId: string): string[] {
  const previousSeat = order.indexOf(playerId);
  if (seat < 0 || seat >= order.length || previousSeat < 0) throw new Error('席順の指定が正しくありません。');
  const next = [...order];
  [next[seat], next[previousSeat]] = [next[previousSeat], next[seat]];
  return next;
}

export function chooseSeat(order: string[], seat: number, playerId: string): string[] {
  if (seat < 0 || seat >= order.length || !playerId) throw new Error('席順の指定が正しくありません。');
  if (order.includes(playerId)) return swapSeat(order, seat, playerId);
  return order.map((id, index) => index === seat ? playerId : id);
}

export function initialWindLabel(seat: number, dealerSeat: number, playerCount: number): string {
  const winds = ['東', '南', '西', '北'];
  return `${winds[(seat - dealerSeat + playerCount) % playerCount]}家`;
}
