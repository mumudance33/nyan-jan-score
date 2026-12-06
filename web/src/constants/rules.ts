import type { GameRules, PlayerCount, SanmaRule } from '../types/mahjong';

export const MAX_MATCH_TITLE_LENGTH = 20;
export const MAX_MATCH_MEMBERS = 10;

export const SANMA_RULES: { id: SanmaRule; label: string; honbaPoints: number }[] = [
  { id: 'Kansai', label: '関西・フリー雀荘標準（ツモ損あり）', honbaPoints: 200 },
  { id: 'Kanto', label: '関東・ネット麻雀標準（ツモ損あり）', honbaPoints: 300 },
  { id: 'NoTsumoLoss', label: 'ツモ損なし', honbaPoints: 300 },
];

export function getDefaultRules(playerCount: PlayerCount = 4): GameRules {
  return {
    playerCount,
    initialPoints: playerCount === 4 ? 25_000 : 35_000,
    returnPoints: playerCount === 4 ? 30_000 : 40_000,
    uma: playerCount === 4 ? [15, 5, -5, -15] : [20, 0, -20],
    hasOka: true,
    honbaPoints: 300,
    notenPenaltyTotal: playerCount === 4 ? 3_000 : 2_000,
    sanmaRule: 'Kanto',
    westExtension: true,
    westExtensionTarget: playerCount === 4 ? 30_000 : 40_000,
    hasTobi: true,
    agariYame: true,
    tenpaiYame: true,
    kyotakuSettlement: 'TOP_TAKES_ALL',
    tieRule: 'ATAMAHANE',
    pointRounding: 'FIVE_CUT_SIX_UP',
    chonbo: { type: 'MANGAN', fixedPayment: 4_000 },
  };
}

export function getSanmaRule(rule: SanmaRule) {
  const found = SANMA_RULES.find((candidate) => candidate.id === rule);
  if (!found) throw new Error(`Unknown sanma rule: ${rule}`);
  return found;
}

export function getSanmaTsumoHonbaPerPayer(rule: SanmaRule, honba: number): number {
  if (rule === 'Kanto') return honba * 100;
  return Math.ceil((getSanmaRule(rule).honbaPoints * honba / 2) / 100) * 100;
}

export function validateRules(rules: GameRules): void {
  if (rules.playerCount !== 3 && rules.playerCount !== 4) throw new Error('Player count must be three or four.');
  if (!Number.isSafeInteger(rules.initialPoints) || rules.initialPoints <= 0 || rules.initialPoints % 100 !== 0) {
    throw new Error('Initial points must be a positive 100-point amount.');
  }
  if (!Number.isSafeInteger(rules.returnPoints) || rules.returnPoints <= 0 || rules.returnPoints % 100 !== 0) {
    throw new Error('Return points must be a positive 100-point amount.');
  }
  if (rules.uma.length !== rules.playerCount || rules.uma.some((point) => !Number.isFinite(point))) {
    throw new Error('Uma must contain one finite value per rank.');
  }
  for (const [label, amount] of [
    ['Honba points', rules.honbaPoints],
    ['Noten penalty', rules.notenPenaltyTotal],
    ['West extension target', rules.westExtensionTarget],
  ] as const) {
    if (!Number.isSafeInteger(amount) || amount < 0 || amount % 100 !== 0) {
      throw new Error(`${label} must be a non-negative 100-point amount.`);
    }
  }
  if (rules.chonbo.type === 'FIXED'
    && (!Number.isSafeInteger(rules.chonbo.fixedPayment) || rules.chonbo.fixedPayment <= 0
      || rules.chonbo.fixedPayment % 100 !== 0)) {
    throw new Error('Fixed chonbo payment must be a positive 100-point amount.');
  }
  if (!['MANGAN', 'FIXED'].includes(rules.chonbo.type)) throw new Error('Unknown chonbo rule.');
  if (!['Kansai', 'Kanto', 'NoTsumoLoss'].includes(rules.sanmaRule)) {
    throw new Error('Unknown sanma rule.');
  }
  if (!['TOP_TAKES_ALL', 'FORFEIT', 'DISTRIBUTE_EVENLY'].includes(rules.kyotakuSettlement)) {
    throw new Error('Unknown kyotaku settlement rule.');
  }
  if (!['ATAMAHANE', 'SPLIT'].includes(rules.tieRule)) throw new Error('Unknown tie rule.');
  if (!['FIVE_CUT_SIX_UP', 'TENTH_POINT'].includes(rules.pointRounding)) {
    throw new Error('Unknown point rounding rule.');
  }
}
