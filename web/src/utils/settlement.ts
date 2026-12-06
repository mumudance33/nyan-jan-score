import type { GameRules, RoundState, SettlementPlayerResult, SettlementResult } from '../types/mahjong';
import { validateRules } from '../constants/rules';

interface RankedPlayer {
  id: string;
  name: string;
  score: number;
  index: number;
}

function roundToOneDecimal(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function roundDifferenceToPoints(scoreDiff: number, rules: GameRules): { points: number; adjustment: number } {
  if (rules.pointRounding === 'TENTH_POINT') return { points: scoreDiff / 1_000, adjustment: 0 };
  const sign = Math.sign(scoreDiff);
  const absolute = Math.abs(scoreDiff);
  const remainder = absolute % 1_000;
  const roundedRemainder = remainder <= 500 ? Math.floor(remainder / 1_000) * 1_000 : 1_000;
  const roundedScoreDiff = sign * (absolute - remainder + roundedRemainder);
  return {
    points: roundedScoreDiff === 0 ? 0 : roundedScoreDiff / 1_000,
    adjustment: (roundedScoreDiff - scoreDiff) / 1_000,
  };
}

function rankPlayers(state: RoundState): RankedPlayer[] {
  const rotation = state.players.map((_, index) => (index - state.dealerIndex + state.playerCount) % state.playerCount);
  return state.players
    .map((player, index) => ({ id: player.id, name: player.name, score: player.score, index }))
    .sort((a, b) => b.score - a.score || rotation[a.index] - rotation[b.index]);
}

export function calculateSettlement(state: RoundState, rules: GameRules): SettlementResult {
  validateRules(rules);
  if (state.players.length !== rules.playerCount || state.playerCount !== rules.playerCount) {
    throw new Error('Player count does not match settlement rules.');
  }
  if (!Number.isSafeInteger(state.dealerIndex) || state.dealerIndex < 0 || state.dealerIndex >= state.playerCount) {
    throw new Error('Invalid dealer index.');
  }
  if (state.players.some((player) => !Number.isSafeInteger(player.score) || player.score % 100 !== 0)) {
    throw new Error('Settlement scores must be integer 100-point amounts.');
  }
  if (!Number.isSafeInteger(state.kyotaku) || state.kyotaku < 0) throw new Error('Invalid kyotaku.');
  if (rules.uma.length !== rules.playerCount) throw new Error('Uma must have one value per rank.');

  const ranked = rankPlayers(state);
  const adjustedScores = new Map(ranked.map((player) => [player.id, player.score]));
  const kyotakuPoints = state.kyotaku * 1_000;
  if (state.kyotaku > 0) {
    if (rules.kyotakuSettlement === 'TOP_TAKES_ALL') {
      adjustedScores.set(ranked[0].id, adjustedScores.get(ranked[0].id)! + kyotakuPoints);
    } else if (rules.kyotakuSettlement === 'DISTRIBUTE_EVENLY') {
      const share = Math.floor(kyotakuPoints / rules.playerCount / 100) * 100;
      let remainder = kyotakuPoints - share * rules.playerCount;
      const priority = [...state.players].sort((a, b) => (
        (state.players.indexOf(a) - state.dealerIndex + state.playerCount) % state.playerCount
        - (state.players.indexOf(b) - state.dealerIndex + state.playerCount) % state.playerCount
      ));
      for (const player of priority) {
        adjustedScores.set(player.id, adjustedScores.get(player.id)! + share + (remainder >= 100 ? 100 : 0));
        if (remainder >= 100) remainder -= 100;
      }
    }
  }

  const postKyotaku = rankPlayers({
    ...state,
    players: state.players.map((player) => ({ ...player, score: adjustedScores.get(player.id)! })),
  });
  const hasEqualRanks = rules.tieRule === 'SPLIT';
  const assignedUma = new Map<string, number>();
  const assignedRank = new Map<string, number>();
  for (let start = 0; start < postKyotaku.length;) {
    let end = start + 1;
    while (end < postKyotaku.length && postKyotaku[end].score === postKyotaku[start].score) end += 1;
    if (hasEqualRanks) {
      const rankShare = start + 1;
      const uma = roundToOneDecimal(rules.uma.slice(start, end).reduce((sum, value) => sum + value, 0) / (end - start));
      for (let i = start; i < end; i += 1) {
        assignedRank.set(postKyotaku[i].id, rankShare);
        assignedUma.set(postKyotaku[i].id, uma);
      }
    } else {
      for (let i = start; i < end; i += 1) {
        assignedRank.set(postKyotaku[i].id, i + 1);
        assignedUma.set(postKyotaku[i].id, rules.uma[i]);
      }
    }
    start = end;
  }

  const oka = rules.hasOka && rules.returnPoints > rules.initialPoints
    ? ((rules.returnPoints - rules.initialPoints) * rules.playerCount) / 1_000
    : 0;
  const firstRankIds = postKyotaku.filter((player) => assignedRank.get(player.id) === 1).map((player) => player.id);
  const results: SettlementPlayerResult[] = postKyotaku.map((player) => {
    const rawDifference = player.score - rules.returnPoints;
    const rounded = roundDifferenceToPoints(rawDifference, rules);
    const okaPoints = firstRankIds.includes(player.id) ? roundToOneDecimal(oka / firstRankIds.length) : 0;
    const umaPoints = roundToOneDecimal(assignedUma.get(player.id)!);
    return {
      playerId: player.id,
      name: player.name,
      finalScore: player.score,
      rank: assignedRank.get(player.id)!,
      scoreDiffPoints: rounded.points,
      roundingAdjustment: rounded.adjustment,
      okaPoints,
      umaPoints,
      totalPoints: roundToOneDecimal(rounded.points + okaPoints + umaPoints),
    };
  });

  const totalPointsBeforeZeroAdjustment = roundToOneDecimal(
    results.reduce((sum, result) => sum + result.totalPoints, 0),
  );
  const zeroSumAdjustment = roundToOneDecimal(-totalPointsBeforeZeroAdjustment);
  if (firstRankIds.length > 0 && zeroSumAdjustment !== 0) {
    const top = results.find((result) => result.playerId === firstRankIds[0])!;
    top.totalPoints = roundToOneDecimal(top.totalPoints + zeroSumAdjustment);
  }
  return {
    results,
    remainingKyotaku: 0,
    totalPointsBeforeZeroAdjustment,
    zeroSumAdjustment,
  };
}
