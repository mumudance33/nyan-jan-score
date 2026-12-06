export function rollDice(random: (values: Uint32Array) => Uint32Array = (values) => crypto.getRandomValues(values)): [number, number] {
  const result: number[] = [];
  while (result.length < 2) {
    const values = random(new Uint32Array(2 - result.length));
    for (const value of values) {
      if (value < 4_294_967_292) result.push(value % 6 + 1);
    }
  }
  return [result[0], result[1]];
}
