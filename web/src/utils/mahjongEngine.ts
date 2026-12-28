import type {
  GameRules,
  ManualCorrection,
  RoundAction,
  RoundEvent,
  RoundPlayer,
  RoundState,
  WinHandValue,
} from '../types/mahjong';
import { getSanmaRule, getSanmaTsumoHonbaPerPayer, validateRules } from '../constants/rules';

const WINDS = ['E', 'S', 'W', 'N'] as const;
const LIMIT_BASE_POINTS: Record<NonNullable<WinHandValue['limit']>, number> = {
  MANGAN: 2_000,
  HANEMAN: 3_000,
  BAIMAN: 4_000,
  SANBAIMAN: 6_000,
  YAKUMAN: 8_000,
};

export interface WinPayment {
  method: 'RON' | 'TSUMO';
  dealer: boolean;
  ron: number;
  childPayment: number;
  dealerPayment: number;
}

export interface RoundTransition {
  state: RoundState;
  event: RoundEvent;
}

function assertState(state: RoundState, rules: GameRules): void {
  validateRules(rules);
  if (state.ended) throw new Error('The round is already finished.');
  if (state.playerCount !== rules.playerCount || state.players.length !== state.playerCount) {
    throw new Error('Player count does not match the rules.');
  }
  if (state.dealerIndex < 0 || state.dealerIndex >= state.players.length) {
    throw new Error('Invalid dealer index.');
  }
  if (!Number.isSafeInteger(state.roundNumber) || state.roundNumber < 1 || state.roundNumber > state.playerCount) {
    throw new Error('Invalid round number.');
  }
  if (state.roundWind < 0 || state.roundWind > 2) throw new Error('Invalid prevailing wind.');
  if (!Number.isSafeInteger(state.honba) || !Number.isSafeInteger(state.kyotaku)
    || state.honba < 0 || state.kyotaku < 0) {
    throw new Error('Honba and kyotaku must be non-negative integers.');
  }
  if (new Set(state.players.map((player) => player.id)).size !== state.players.length) {
    throw new Error('Player IDs must be unique.');
  }
  const declared = state.declaredRiichiPlayerIds ?? [];
  if (new Set(declared).size !== declared.length || declared.some((id) => !state.players.some((player) => player.id === id))) {
    throw new Error('リーチ宣言の状態が正しくありません。');
  }
  for (const player of state.players) {
    if (!Number.isSafeInteger(player.score)) throw new Error(`Invalid score for ${player.name}.`);
  }
}

function ceil100(value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new Error('Payment must be a non-negative number.');
  return Math.ceil(value / 100) * 100;
}

function basePoints(value: WinHandValue, method: 'RON' | 'TSUMO'): number {
  let base: number;
  if (value.kind === 'LIMIT') {
    if (!value.limit) throw new Error('A limit hand must specify its limit.');
    const multiplier = value.limit === 'YAKUMAN' ? value.yakumanMultiplier ?? 1 : 1;
    if (!Number.isSafeInteger(multiplier) || multiplier < 1) throw new Error('Invalid yakuman multiplier.');
    base = LIMIT_BASE_POINTS[value.limit] * multiplier;
  } else {
    const han = value.han;
    const fu = value.fu;
    if (!han || !fu || ![20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].includes(fu)) {
      throw new Error('Invalid han/fu value.');
    }
    if (!Number.isSafeInteger(han) || han < 1 || han > 4) {
      throw new Error('Han/fu selection supports 1 to 4 han; use a limit-hand selection above that.');
    }
    if ((fu === 20 && han < 2) || (fu === 25 && han < 2)) {
      throw new Error('This han/fu combination is not a valid standard selection.');
    }
    if (method === 'RON' && fu === 20) throw new Error('A 20-fu hand cannot be selected for ron.');
    const raw = fu * (2 ** (han + 2));
    base = Math.min(raw, LIMIT_BASE_POINTS.MANGAN);
  }
  return base;
}

export function calculateWinPayment(value: WinHandValue, method: 'RON' | 'TSUMO', dealer: boolean): WinPayment {
  const base = basePoints(value, method);
  if (method === 'RON') {
    return { method, dealer, ron: ceil100(base * (dealer ? 6 : 4)), childPayment: 0, dealerPayment: 0 };
  }
  return {
    method,
    dealer,
    ron: 0,
    childPayment: ceil100(base * (dealer ? 2 : 1)),
    dealerPayment: dealer ? 0 : ceil100(base * 2),
  };
}

export function calculateRuleWinPayment(
  value: WinHandValue, method: 'RON' | 'TSUMO', dealer: boolean, rules: GameRules,
): WinPayment {
  const payment = calculateWinPayment(value, method, dealer);
  if (method === 'TSUMO' && !dealer && rules.playerCount === 3 && rules.sanmaRule === 'NoTsumoLoss') {
    const redistribution = ceil100(payment.childPayment / 2);
    return {
      ...payment,
      childPayment: payment.childPayment + redistribution,
      dealerPayment: payment.dealerPayment + redistribution,
    };
  }
  return payment;
}

function currentTop(state: RoundState): RoundPlayer {
  return [...state.players].sort((a, b) => b.score - a.score)[0];
}

function isDealerTopAndAboveTarget(state: RoundState, target: number): boolean {
  const dealer = state.players[state.dealerIndex];
  const maxScore = Math.max(...state.players.map((player) => player.score));
  return dealer.score === maxScore && dealer.score >= target;
}

function isSouthFinal(state: RoundState): boolean {
  return state.roundWind === 1 && state.roundNumber === state.playerCount;
}

function moveToNextHand(state: RoundState, honba: number): void {
  state.honba = honba;
  state.roundNumber += 1;
  state.dealerIndex = (state.dealerIndex + 1) % state.playerCount;
  if (state.roundNumber > state.playerCount) {
    state.roundNumber = 1;
    state.roundWind = (state.roundWind + 1) as RoundState['roundWind'];
  }
}

function finalizeAfterHand(state: RoundState, rules: GameRules, action: RoundAction, dealerContinues: boolean): void {
  const tobi = rules.hasTobi && state.players.some((player) => player.score < 0);
  const end = (reason: NonNullable<RoundState['endReason']>) => {
    state.ended = true;
    state.endReason = tobi ? 'TOBI' : reason;
  };

  const dealerWon = action.type === 'WIN'
    && action.winners.some(({ playerId }) => playerId === state.players[state.dealerIndex].id);
  const dealerTenpai = action.type === 'DRAW'
    && action.tenpaiPlayerIds.includes(state.players[state.dealerIndex].id);
  const completedWind = state.roundWind;
  const completedNumber = state.roundNumber;

  if (isSouthFinal(state) && rules.agariYame && dealerWon && isDealerTopAndAboveTarget(state, rules.westExtensionTarget)) {
    end('AGARI_YAME');
    return;
  }
  if (isSouthFinal(state) && rules.tenpaiYame && dealerContinues && dealerTenpai && isDealerTopAndAboveTarget(state, rules.westExtensionTarget)) {
    end('TENPAI_YAME');
    return;
  }

  if (completedWind === 2) {
    if (state.players.some((player) => player.score >= rules.westExtensionTarget)) {
      end('WEST_TARGET');
      return;
    }
    if (completedNumber === state.playerCount) {
      end('WEST_END');
      return;
    }
  }

  if (completedWind === 1 && completedNumber === state.playerCount && !dealerContinues) {
    const top = currentTop(state);
    if (rules.westExtension && top.score < rules.westExtensionTarget) {
      state.roundWind = 2;
      state.roundNumber = 1;
      state.dealerIndex = (state.dealerIndex + 1) % state.playerCount;
      state.honba = action.type === 'DRAW' ? state.honba + 1 : 0;
    } else {
      end('SOUTH_END');
    }
    if (tobi) end('TOBI');
    return;
  }

  if (dealerContinues) {
    state.honba += 1;
  } else {
    moveToNextHand(state, action.type === 'DRAW' ? state.honba + 1 : 0);
  }
  if (tobi) end('TOBI');
}

function assertUniqueKnownPlayers(ids: string[], state: RoundState, label: string): void {
  if (new Set(ids).size !== ids.length) throw new Error(`${label} contains duplicate players.`);
  for (const id of ids) {
    if (!state.players.some((player) => player.id === id)) throw new Error(`${label} contains an unknown player.`);
  }
}

function nearestWinner(state: RoundState, loserId: string, winnerIds: string[]): string {
  const loserIndex = state.players.findIndex((player) => player.id === loserId);
  if (loserIndex < 0) throw new Error('Unknown discarder.');
  return [...winnerIds].sort((a, b) => {
    const indexA = state.players.findIndex((player) => player.id === a);
    const indexB = state.players.findIndex((player) => player.id === b);
    const distanceA = (indexA - loserIndex + state.playerCount) % state.playerCount;
    const distanceB = (indexB - loserIndex + state.playerCount) % state.playerCount;
    return distanceA - distanceB;
  })[0];
}

function applyWin(state: RoundState, rules: GameRules, action: Extract<RoundAction, { type: 'WIN' }>): void {
  if (action.winners.length < 1 || action.winners.length > 2) throw new Error('Select one or two winners.');
  if (action.method === 'TSUMO' && action.winners.length !== 1) throw new Error('Tsumo must have exactly one winner.');
  const winnerIds = action.winners.map(({ playerId }) => playerId);
  assertUniqueKnownPlayers(winnerIds, state, 'Winners');
  const riichiIds = action.riichiPlayerIds ?? [];
  assertUniqueKnownPlayers(riichiIds, state, 'Riichi selection');
  if (action.method === 'RON') {
    if (!action.loserId || winnerIds.includes(action.loserId)) throw new Error('Select a different discarder for ron.');
    if (!state.players.some((player) => player.id === action.loserId)) throw new Error('Unknown discarder.');
  } else if (action.loserId) {
    throw new Error('Tsumo cannot have a discarder.');
  }

  if (state.playerCount === 4 && winnerIds.length === 3 && action.method === 'RON') {
    throw new Error('Three-player ron must be recorded as an abortive draw.');
  }

  for (const id of riichiIds) {
    const player = state.players.find((candidate) => candidate.id === id)!;
    player.score -= 1_000;
    state.kyotaku += 1;
  }

  if (action.method === 'RON' && winnerIds.length === 2) {
    const honbaWinnerId = nearestWinner(state, action.loserId!, winnerIds);
    for (const winner of action.winners) {
      const player = state.players.find((candidate) => candidate.id === winner.playerId)!;
      const dealer = winner.playerId === state.players[state.dealerIndex].id;
      const payment = calculateWinPayment(winner.value, 'RON', dealer).ron;
      player.score += payment;
      state.players.find((candidate) => candidate.id === action.loserId)!.score -= payment;
    }
    const honba = rules.playerCount === 3
      ? getSanmaRule(rules.sanmaRule).honbaPoints * state.honba
      : rules.honbaPoints * state.honba;
    const kyotakuPoints = state.kyotaku * 1_000;
    const bonusWinner = state.players.find((candidate) => candidate.id === honbaWinnerId)!;
    const loser = state.players.find((candidate) => candidate.id === action.loserId)!;
    bonusWinner.score += honba + kyotakuPoints;
    loser.score -= honba;
    state.kyotaku = 0;
  } else if (action.method === 'RON') {
    const winner = action.winners[0];
    const receiver = state.players.find((candidate) => candidate.id === winner.playerId)!;
    const loser = state.players.find((candidate) => candidate.id === action.loserId)!;
    const dealer = winner.playerId === state.players[state.dealerIndex].id;
    const payment = calculateWinPayment(winner.value, 'RON', dealer).ron;
    const honba = (rules.playerCount === 3 ? getSanmaRule(rules.sanmaRule).honbaPoints : rules.honbaPoints) * state.honba;
    const kyotakuPoints = state.kyotaku * 1_000;
    receiver.score += payment + honba + kyotakuPoints;
    loser.score -= payment + honba;
    state.kyotaku = 0;
  } else {
    const winner = action.winners[0];
    const receiver = state.players.find((candidate) => candidate.id === winner.playerId)!;
    const dealer = winner.playerId === state.players[state.dealerIndex].id;
    const payment = calculateRuleWinPayment(winner.value, 'TSUMO', dealer, rules);
    const payers = state.players.filter((player) => player.id !== winner.playerId);

    for (const payer of payers) {
      const isDealer = payer.id === state.players[state.dealerIndex].id;
      const amount = isDealer ? payment.dealerPayment : payment.childPayment;
      const honba = rules.playerCount === 4
        ? state.honba * 100
        : getSanmaTsumoHonbaPerPayer(rules.sanmaRule, state.honba);
      payer.score -= amount + honba;
      receiver.score += amount + honba;
    }
    receiver.score += state.kyotaku * 1_000;
    state.kyotaku = 0;
  }
}

function applyDraw(state: RoundState, rules: GameRules, action: Extract<RoundAction, { type: 'DRAW' }>): void {
  assertUniqueKnownPlayers(action.tenpaiPlayerIds, state, 'Tenpai selection');
  assertUniqueKnownPlayers(action.riichiPlayerIds ?? [], state, 'Riichi selection');

  for (const id of action.riichiPlayerIds ?? []) {
    state.players.find((player) => player.id === id)!.score -= 1_000;
    state.kyotaku += 1;
  }

  const tenpai = new Set(action.tenpaiPlayerIds);
  const noten = state.players.filter((player) => !tenpai.has(player.id));
  const ready = state.players.filter((player) => tenpai.has(player.id));
  if (ready.length > 0 && noten.length > 0) {
    const total = rules.notenPenaltyTotal;
    const totalHundreds = Math.round(total / 100);
    const perNoten = Math.floor(totalHundreds / noten.length);
    const extraNoten = totalHundreds % noten.length;
    const perReady = Math.floor(totalHundreds / ready.length);
    const extraReady = totalHundreds % ready.length;
    const notenOrder = [...noten].sort((a, b) => state.players.indexOf(a) - state.players.indexOf(b));
    const readyOrder = [...ready].sort((a, b) => state.players.indexOf(a) - state.players.indexOf(b));
    const charges = new Map<string, number>();
    for (const [index, player] of notenOrder.entries()) {
      const share = perNoten + (index < extraNoten ? 1 : 0);
      charges.set(player.id, share * 100);
    }
    for (const [index, player] of readyOrder.entries()) {
      const share = perReady + (index < extraReady ? 1 : 0);
      charges.set(player.id, -(share * 100));
    }
    for (const player of state.players) player.score -= charges.get(player.id) ?? 0;
  }
}

function applyChonbo(state: RoundState, rules: GameRules, playerId: string): void {
  const offender = state.players.find((player) => player.id === playerId);
  if (!offender) throw new Error('Unknown chonbo player.');
  for (const other of state.players) {
    if (other.id === offender.id) continue;
    const payment = rules.chonbo.type === 'FIXED'
      ? rules.chonbo.fixedPayment
      : offender.id === state.players[state.dealerIndex].id
        ? 4_000
        : other.id === state.players[state.dealerIndex].id ? 4_000 : 2_000;
    offender.score -= payment;
    other.score += payment;
  }
}

function advance(state: RoundState, rules: GameRules, action: RoundAction, dealerContinues: boolean): void {
  finalizeAfterHand(state, rules, action, dealerContinues);
}

function describeAction(action: RoundAction): string {
  if (action.type === 'WIN') {
    return `${action.method === 'RON' ? 'ロン' : 'ツモ'}: ${action.winners.map(({ playerId }) => playerId).join(', ')}`;
  }
  if (action.type === 'DRAW') return '流局';
  if (action.type === 'ABORTIVE_DRAW') return action.reason === 'TRIPLE_RON' ? 'トリロン（途中流局）' : '途中流局';
  return 'チョンボ';
}

export function applyRoundAction(
  input: RoundState,
  rules: GameRules,
  action: RoundAction,
  metadata: { id: string; matchId: string; halfGameId: string; occurredAt?: string },
): RoundTransition {
  assertState(input, rules);
  const before = structuredClone(input);
  const state = structuredClone(input);
  let recordedAction: RoundAction = action;
  if ((action.type === 'WIN' || action.type === 'DRAW')
    && action.riichiPlayerIds?.some((id) => state.declaredRiichiPlayerIds?.includes(id))) {
    throw new Error('リーチ済みのプレイヤーを再度選択することはできません。');
  }

  if (action.type === 'WIN') {
    if (state.playerCount === 4 && action.method === 'RON' && action.winners.length === 3) {
      const winnerIds = action.winners.map(({ playerId }) => playerId);
      assertUniqueKnownPlayers(winnerIds, state, 'Winners');
      if (!action.loserId || winnerIds.includes(action.loserId)
        || !state.players.some((player) => player.id === action.loserId)) {
        throw new Error('Select a valid discarder for three-player ron.');
      }
      const abortive: RoundAction = {
        type: 'ABORTIVE_DRAW',
        reason: 'TRIPLE_RON',
        triggeringWinnerIds: [...winnerIds],
        triggeringLoserId: action.loserId,
      };
      advance(state, rules, abortive, true);
      recordedAction = abortive;
    } else {
      applyWin(state, rules, action);
      const dealerId = state.players[state.dealerIndex].id;
      advance(state, rules, action, action.winners.some(({ playerId }) => playerId === dealerId));
    }
  } else if (action.type === 'DRAW') {
    if (action.dealerMoves !== undefined && typeof action.dealerMoves !== 'boolean') {
      throw new Error('流局時の親流れの指定が正しくありません。');
    }
    applyDraw(state, rules, action);
    const dealerId = state.players[state.dealerIndex].id;
    advance(state, rules, action, action.dealerMoves === undefined
      ? action.tenpaiPlayerIds.includes(dealerId) : !action.dealerMoves);
  } else if (action.type === 'ABORTIVE_DRAW') {
    if (action.reason === 'TRIPLE_RON') throw new Error('Triple ron is recorded from the win selection.');
    if (state.playerCount === 3 && ['FOUR_WINDS', 'FOUR_RIICHI'].includes(action.reason)) {
      throw new Error('This abortive draw is not available in three-player mahjong.');
    }
    advance(state, rules, action, true);
  } else {
    applyChonbo(state, rules, action.playerId);
    state.honba += 1;
    if (rules.hasTobi && state.players.some((player) => player.score < 0)) {
      state.ended = true;
      state.endReason = 'TOBI';
    }
  }

  delete state.declaredRiichiPlayerIds;
  for (const player of state.players) {
    if (!Number.isSafeInteger(player.score) || player.score % 100 !== 0) {
      throw new Error('Round result produced an invalid score.');
    }
  }
  const scoreDeltas = Object.fromEntries(state.players.map((player) => [
    player.id,
    player.score - before.players.find((old) => old.id === player.id)!.score,
  ]));
  const event: RoundEvent = {
    id: metadata.id,
    matchId: metadata.matchId,
    halfGameId: metadata.halfGameId,
    occurredAt: metadata.occurredAt ?? new Date().toISOString(),
    type: recordedAction.type,
    action: structuredClone(recordedAction),
    before,
    after: structuredClone(state),
    scoreDeltas,
    honbaDelta: state.honba - before.honba,
    kyotakuDelta: state.kyotaku - before.kyotaku,
    description: describeAction(recordedAction),
  };
  return { state, event };
}

export function declareRiichi(
  input: RoundState,
  rules: GameRules,
  playerId: string,
  metadata: { id: string; matchId: string; halfGameId: string; occurredAt?: string },
): RoundTransition {
  assertState(input, rules);
  const player = input.players.find((candidate) => candidate.id === playerId);
  if (!player) throw new Error('プレイヤーが見つかりません。');
  if (input.declaredRiichiPlayerIds?.includes(playerId)) throw new Error('このプレイヤーはリーチ済みです。');
  if (player.score < 1000) throw new Error('リーチには1,000点以上の持ち点が必要です。');
  const transition = applyManualCorrection(input, { scores: { [playerId]: -1000 }, kyotaku: 1 }, metadata);
  transition.state.declaredRiichiPlayerIds = [...(input.declaredRiichiPlayerIds ?? []), playerId];
  transition.event.after = structuredClone(transition.state);
  transition.event.description = `${player.name}がリーチ`;
  return transition;
}

export function cancelRiichi(
  input: RoundState,
  rules: GameRules,
  playerId: string,
  metadata: { id: string; matchId: string; halfGameId: string; occurredAt?: string },
): RoundTransition {
  assertState(input, rules);
  const player = input.players.find((candidate) => candidate.id === playerId);
  if (!player || !input.declaredRiichiPlayerIds?.includes(playerId)) throw new Error('リーチ宣言が見つかりません。');
  if (input.kyotaku < 1) throw new Error('供託が不足しているためリーチを取り消せません。');
  const transition = applyManualCorrection(input, { scores: { [playerId]: 1000 }, kyotaku: -1 }, metadata);
  transition.state.declaredRiichiPlayerIds = input.declaredRiichiPlayerIds.filter((id) => id !== playerId);
  transition.event.after = structuredClone(transition.state);
  transition.event.description = `${player.name}のリーチを取り消し`;
  return transition;
}

export function applyManualCorrection(
  input: RoundState,
  deltas: ManualCorrection,
  metadata: { id: string; matchId: string; halfGameId: string; occurredAt?: string },
): RoundTransition {
  const before = structuredClone(input);
  const state = structuredClone(input);
  if (deltas.dealerIndex !== undefined || deltas.roundWind !== undefined || deltas.roundNumber !== undefined) {
    if (state.ended) throw new Error('終了した半荘の親・局は修正できません。先に精算をキャンセルしてください。');
    if (deltas.dealerIndex !== undefined) {
      if (!Number.isSafeInteger(deltas.dealerIndex) || deltas.dealerIndex < 0 || deltas.dealerIndex >= state.players.length) {
        throw new Error('親の指定が正しくありません。');
      }
      state.dealerIndex = deltas.dealerIndex;
    }
    if (deltas.roundWind !== undefined) {
      if (![0, 1, 2].includes(deltas.roundWind)) throw new Error('場風の指定が正しくありません。');
      state.roundWind = deltas.roundWind;
    }
    if (deltas.roundNumber !== undefined) {
      if (!Number.isSafeInteger(deltas.roundNumber) || deltas.roundNumber < 1 || deltas.roundNumber > state.playerCount) {
        throw new Error('局番号の指定が正しくありません。');
      }
      state.roundNumber = deltas.roundNumber;
    }
  }
  for (const [playerId, delta] of Object.entries(deltas.scores ?? {})) {
    const player = state.players.find((candidate) => candidate.id === playerId);
    if (!player) throw new Error('Unknown player in score correction.');
    if (!Number.isSafeInteger(delta) || delta % 100 !== 0) throw new Error('Score corrections must be 100-point units.');
    player.score += delta;
  }
  for (const [key, delta] of [['honba', deltas.honba ?? 0], ['kyotaku', deltas.kyotaku ?? 0]] as const) {
    if (!Number.isSafeInteger(delta)) throw new Error(`${key} correction must be an integer.`);
    const next = state[key] + delta;
    if (next < 0) throw new Error(`${key} cannot be negative.`);
    state[key] = next;
  }
  const event: RoundEvent = {
    id: metadata.id,
    matchId: metadata.matchId,
    halfGameId: metadata.halfGameId,
    occurredAt: metadata.occurredAt ?? new Date().toISOString(),
    type: 'MANUAL_CORRECTION',
    before,
    after: structuredClone(state),
    scoreDeltas: Object.fromEntries(state.players.map((player) => [
      player.id,
      player.score - before.players.find((old) => old.id === player.id)!.score,
    ])),
    honbaDelta: state.honba - before.honba,
    kyotakuDelta: state.kyotaku - before.kyotaku,
    description: '手動補正',
  };
  return { state, event };
}

export function resumeAfterCancelledSettlement(input: RoundState): RoundState {
  const state = structuredClone(input);
  state.ended = false;
  delete state.endReason;
  return state;
}

export function resumeRoundAfterCancelledSettlement(
  input: RoundState,
  metadata: { id: string; matchId: string; halfGameId: string; occurredAt?: string },
): RoundTransition {
  if (!input.ended) throw new Error('The round has no pending end condition.');
  const state = resumeAfterCancelledSettlement(input);
  return {
    state,
    event: {
      id: metadata.id,
      matchId: metadata.matchId,
      halfGameId: metadata.halfGameId,
      occurredAt: metadata.occurredAt ?? new Date().toISOString(),
      type: 'MANUAL_CORRECTION',
      before: structuredClone(input),
      after: structuredClone(state),
      scoreDeltas: Object.fromEntries(state.players.map((player) => [player.id, 0])),
      honbaDelta: 0,
      kyotakuDelta: 0,
      description: '精算をキャンセルして対局を継続',
    },
  };
}

export function undoRoundProgress(
  current: RoundState,
  target: RoundEvent,
  laterEvents: RoundEvent[],
  metadata: { id: string; matchId: string; halfGameId: string; occurredAt?: string },
): RoundTransition {
  if (target.type === 'MANUAL_CORRECTION' || target.type === 'UNDO') {
    throw new Error('Only a round progression event can be undone.');
  }
  if (laterEvents.some((event) => event.undoOf === target.id)) throw new Error('This event was already undone.');
  if ((current.declaredRiichiPlayerIds?.length ?? 0) > 0 && laterEvents.some((event) => event.type === 'MANUAL_CORRECTION'
    && (event.before.declaredRiichiPlayerIds?.length ?? 0) !== (event.after.declaredRiichiPlayerIds?.length ?? 0))) {
    throw new Error('次の局でリーチ宣言済みのため、前の局を戻せません。');
  }
  const undoneIds = new Set(laterEvents.flatMap((event) => event.undoOf ? [event.undoOf] : []));
  const activeLaterProgress = laterEvents.some((event) => (
    event.id !== target.id
    && ['WIN', 'DRAW', 'ABORTIVE_DRAW', 'CHONBO'].includes(event.type)
    && !undoneIds.has(event.id)
  ));
  if (activeLaterProgress) throw new Error('Only the latest active round progression can be undone.');
  const state = structuredClone(target.before);
  for (const player of state.players) {
    const currentPlayer = current.players.find((candidate) => candidate.id === player.id);
    const eventAfterPlayer = target.after.players.find((candidate) => candidate.id === player.id);
    if (!currentPlayer || !eventAfterPlayer) throw new Error('Player set changed after the event.');
    player.score += currentPlayer.score - eventAfterPlayer.score;
  }
  state.honba += current.honba - target.after.honba;
  state.kyotaku += current.kyotaku - target.after.kyotaku;
  for (const later of laterEvents) {
    if (later.type !== 'MANUAL_CORRECTION') continue;
    if (later.before.dealerIndex !== later.after.dealerIndex) state.dealerIndex = later.after.dealerIndex;
    if (later.before.roundWind !== later.after.roundWind) state.roundWind = later.after.roundWind;
    if (later.before.roundNumber !== later.after.roundNumber) state.roundNumber = later.after.roundNumber;
  }
  if (state.honba < 0 || state.kyotaku < 0) throw new Error('Undo would produce negative counters.');
  const event: RoundEvent = {
    id: metadata.id,
    matchId: metadata.matchId,
    halfGameId: metadata.halfGameId,
    occurredAt: metadata.occurredAt ?? new Date().toISOString(),
    type: 'UNDO',
    before: structuredClone(current),
    after: structuredClone(state),
    scoreDeltas: Object.fromEntries(state.players.map((player) => [
      player.id,
      player.score - current.players.find((old) => old.id === player.id)!.score,
    ])),
    honbaDelta: state.honba - current.honba,
    kyotakuDelta: state.kyotaku - current.kyotaku,
    description: `Undo ${target.id}`,
    undoOf: target.id,
  };
  return { state, event };
}

export function getCurrentSeat(state: RoundState, playerId: string): typeof WINDS[number] {
  const index = state.players.findIndex((player) => player.id === playerId);
  if (index < 0) throw new Error('Unknown player.');
  return WINDS[(index - state.dealerIndex + state.playerCount) % state.playerCount];
}

export function getCurrentSeatLabel(state: RoundState, playerId: string): string {
  const labels = { E: '東', S: '南', W: '西', N: '北' } as const;
  return `${labels[getCurrentSeat(state, playerId)]}家`;
}
