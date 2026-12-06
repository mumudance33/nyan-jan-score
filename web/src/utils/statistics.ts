import type { Match, RoundAction, RoundEvent } from '../types/mahjong';
import type { RosterPlayer } from '../db/mahjongDb';
import { calculateWinPayment } from './mahjongEngine';
import { getSanmaRule } from '../constants/rules';

export interface PlayerStatistics {
  playerId: string;
  name: string;
  games: number;
  averageRank: number;
  totalPoints: number;
  topRate: number;
  lastRate: number;
  rounds: number;
  rateRounds: number;
  wins: number;
  tsumos: number;
  dealIns: number;
  riichis: number;
  winRate: number;
  dealInRate: number;
  riichiRate: number;
  averageAgariPoints: number | null;
  agariDataComplete: boolean;
}

interface MutableStatistics extends Omit<PlayerStatistics, 'averageRank' | 'topRate' | 'lastRate' | 'winRate' | 'dealInRate' | 'riichiRate' | 'averageAgariPoints'> {
  rankTotal: number;
  tops: number;
  lasts: number;
  agariPoints: number;
  agariCount: number;
  agariDataComplete: boolean;
}

function isProgressEvent(event: RoundEvent): boolean {
  return ['WIN', 'DRAW', 'ABORTIVE_DRAW'].includes(event.type);
}

function activeEvents(events: RoundEvent[]): RoundEvent[] {
  const undoneIds = new Set(events.flatMap((event) => event.undoOf ? [event.undoOf] : []));
  return events.filter((event) => isProgressEvent(event) && !undoneIds.has(event.id));
}

function closestWinner(state: RoundEvent['before'], loserId: string, winnerIds: string[]): string {
  const loserIndex = state.players.findIndex((player) => player.id === loserId);
  return [...winnerIds].sort((a, b) => (
    (state.players.findIndex((player) => player.id === a) - loserIndex + state.playerCount) % state.playerCount
    - (state.players.findIndex((player) => player.id === b) - loserIndex + state.playerCount) % state.playerCount
  ))[0];
}

function winnerPoints(
  event: RoundEvent,
  match: Match,
  action: Extract<RoundAction, { type: 'WIN' }>,
): Map<string, number> {
  const state = event.before;
  const result = new Map<string, number>();
  const honbaPoints = match.rules.playerCount === 3
    ? getSanmaRule(match.rules.sanmaRule).honbaPoints
    : match.rules.honbaPoints;
  if (action.method === 'RON') {
    if (!action.loserId || action.winners.length === 0) return result;
    const honbaWinnerId = action.winners.length > 1
      ? closestWinner(state, action.loserId, action.winners.map((winner) => winner.playerId))
      : action.winners[0].playerId;
    for (const winner of action.winners) {
      result.set(winner.playerId, calculateWinPayment(
        winner.value,
        'RON',
        winner.playerId === state.players[state.dealerIndex].id,
      ).ron);
    }
    const bonus = honbaPoints * state.honba
      + (state.kyotaku + (action.riichiPlayerIds?.length ?? 0)) * 1_000;
    result.set(honbaWinnerId, (result.get(honbaWinnerId) ?? 0) + bonus);
    return result;
  }
  const winner = action.winners[0];
  if (!winner) return result;
  if (match.rules.playerCount === 3 && match.rules.sanmaRule === 'Kanto') {
    const delta = event.scoreDeltas[winner.playerId];
    if (Number.isSafeInteger(delta)) {
      result.set(winner.playerId, delta + (action.riichiPlayerIds?.includes(winner.playerId) ? 1_000 : 0));
    }
    return result;
  }
  const dealer = winner.playerId === state.players[state.dealerIndex].id;
  const payment = calculateWinPayment(winner.value, 'TSUMO', dealer);
  const payers = state.players.filter((player) => player.id !== winner.playerId);
  const sanmaNoLoss = match.rules.playerCount === 3 && match.rules.sanmaRule === 'NoTsumoLoss';
  const missingChildShare = sanmaNoLoss && !dealer ? payment.childPayment : 0;
  const redistribution = missingChildShare > 0 ? Math.ceil(missingChildShare / payers.length / 100) * 100 : 0;
  const total = payers.reduce((sum, payer) => {
    const isDealer = payer.id === state.players[state.dealerIndex].id;
    let share = isDealer ? payment.dealerPayment : payment.childPayment;
    if (sanmaNoLoss && !dealer) share += redistribution;
    const honba = match.rules.playerCount === 4
      ? state.honba * 100
      : Math.ceil((getSanmaRule(match.rules.sanmaRule).honbaPoints * state.honba / payers.length) / 100) * 100;
    return sum + share + honba;
  }, (state.kyotaku + (action.riichiPlayerIds?.length ?? 0)) * 1_000);
  result.set(winner.playerId, total);
  return result;
}

export function calculatePlayerStatistics(
  matches: Match[],
  eventsByHalf: Map<string, RoundEvent[]>,
  playerRoster: RosterPlayer[] = [],
): PlayerStatistics[] {
  const totals = new Map<string, MutableStatistics>();
  const officialNames = new Map(playerRoster.map((player) => [player.id, player.name]));
  const ensure = (playerId: string, name: string): MutableStatistics => {
    let stats = totals.get(playerId);
    if (!stats) {
      stats = {
        playerId, name: officialNames.get(playerId) ?? name, games: 0, totalPoints: 0, rounds: 0, rateRounds: 0, wins: 0, tsumos: 0,
        dealIns: 0, riichis: 0, rankTotal: 0, tops: 0, lasts: 0, agariPoints: 0,
        agariCount: 0, agariDataComplete: true,
      };
      totals.set(playerId, stats);
    }
    return stats;
  };

  for (const match of matches) {
    for (const halfGame of match.halfGames.filter((candidate) => candidate.status === 'SETTLED' && candidate.settlement)) {
      for (const result of halfGame.settlement!.results) {
        const stats = ensure(result.playerId, result.name);
        stats.games += 1;
        stats.rankTotal += result.rank;
        stats.totalPoints += result.totalPoints;
        if (result.rank === 1) stats.tops += 1;
        if (result.rank === match.rules.playerCount) stats.lasts += 1;
      }
      const progress = activeEvents(eventsByHalf.get(halfGame.id) ?? []);
      for (const event of progress) {
        if (!event.action || event.action.type !== event.type) {
          if (event.type === 'WIN') {
            for (const player of halfGame.state.players) ensure(player.id, player.name).agariDataComplete = false;
          }
          for (const player of halfGame.state.players) ensure(player.id, player.name).rounds += 1;
          continue;
        }
        for (const player of halfGame.state.players) {
          const stats = ensure(player.id, player.name);
          stats.rounds += 1;
          stats.rateRounds += 1;
        }
        const action = event.action;
        if (action.type === 'WIN') {
          for (const winner of action.winners) {
            const stats = ensure(winner.playerId, halfGame.state.players.find((player) => player.id === winner.playerId)?.name ?? winner.playerId);
            stats.wins += 1;
            if (action.method === 'TSUMO') stats.tsumos += 1;
          }
          if (action.method === 'RON' && action.loserId) {
            const player = halfGame.state.players.find((candidate) => candidate.id === action.loserId);
            if (player) ensure(player.id, player.name).dealIns += 1;
          }
          for (const playerId of [...(event.before.declaredRiichiPlayerIds ?? []), ...(action.riichiPlayerIds ?? [])]) {
            const player = halfGame.state.players.find((candidate) => candidate.id === playerId);
            if (player) ensure(player.id, player.name).riichis += 1;
          }
          const gains = winnerPoints(event, match, action);
          for (const winner of action.winners) {
            if (!gains.has(winner.playerId)) {
              const player = halfGame.state.players.find((candidate) => candidate.id === winner.playerId);
              if (player) ensure(player.id, player.name).agariDataComplete = false;
            }
          }
          for (const [playerId, points] of gains) {
            const player = halfGame.state.players.find((candidate) => candidate.id === playerId);
            if (!player) continue;
            const stats = ensure(player.id, player.name);
            stats.agariPoints += points;
            stats.agariCount += 1;
          }
        } else if (action.type === 'DRAW') {
          for (const playerId of [...(event.before.declaredRiichiPlayerIds ?? []), ...(action.riichiPlayerIds ?? [])]) {
            const player = halfGame.state.players.find((candidate) => candidate.id === playerId);
            if (player) ensure(player.id, player.name).riichis += 1;
          }
        } else if (action.type === 'ABORTIVE_DRAW') {
          for (const playerId of event.before.declaredRiichiPlayerIds ?? []) {
            const player = halfGame.state.players.find((candidate) => candidate.id === playerId);
            if (player) ensure(player.id, player.name).riichis += 1;
          }
        }
      }
    }
  }

  return [...totals.values()].map((stats) => ({
    playerId: stats.playerId,
    name: officialNames.get(stats.playerId) ?? stats.name,
    games: stats.games,
    averageRank: stats.games ? stats.rankTotal / stats.games : 0,
    totalPoints: stats.totalPoints,
    topRate: stats.games ? stats.tops / stats.games : 0,
    lastRate: stats.games ? stats.lasts / stats.games : 0,
    rounds: stats.rounds,
    rateRounds: stats.rateRounds,
    wins: stats.wins,
    tsumos: stats.tsumos,
    dealIns: stats.dealIns,
    riichis: stats.riichis,
    winRate: stats.rateRounds ? stats.wins / stats.rateRounds : 0,
    dealInRate: stats.rateRounds ? stats.dealIns / stats.rateRounds : 0,
    riichiRate: stats.rateRounds ? stats.riichis / stats.rateRounds : 0,
    averageAgariPoints: stats.agariCount ? stats.agariPoints / stats.agariCount : null,
    agariDataComplete: stats.agariDataComplete,
  }));
}
