import type { WinHandValue } from '../types/mahjong';

export const FU_VALUES = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];
export const COMMON_FU_VALUES = [20, 30, 40, 50];
export const OTHER_FU_VALUES = FU_VALUES.filter((fu) => !COMMON_FU_VALUES.includes(fu));
export const LIMITS: { value: WinHandValue; label: string }[] = [
  { value: { kind: 'LIMIT', limit: 'MANGAN' }, label: '満貫' },
  { value: { kind: 'LIMIT', limit: 'HANEMAN' }, label: '跳満' },
  { value: { kind: 'LIMIT', limit: 'BAIMAN' }, label: '倍満' },
  { value: { kind: 'LIMIT', limit: 'SANBAIMAN' }, label: '三倍満' },
  { value: { kind: 'LIMIT', limit: 'YAKUMAN' }, label: '役満' },
  { value: { kind: 'LIMIT', limit: 'YAKUMAN', yakumanMultiplier: 2 }, label: 'ダブル役満' },
  { value: { kind: 'LIMIT', limit: 'YAKUMAN', yakumanMultiplier: 3 }, label: 'トリプル役満' },
];

export function handOptions(method: 'RON' | 'TSUMO'): { value: WinHandValue; label: string }[] {
  const normal = [1, 2, 3, 4].flatMap((han) => FU_VALUES
    .filter((fu) => !((fu === 20 || fu === 25) && han < 2) && !(method === 'RON' && fu === 20))
    .map((fu) => ({ value: { kind: 'HAN_FU', han, fu } as WinHandValue, label: `${fu}符${han}翻` })));
  return [...normal, ...LIMITS];
}
