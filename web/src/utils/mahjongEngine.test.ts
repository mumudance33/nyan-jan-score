import { describe, expect, it } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { RoundAction, RoundPlayer, RoundState, WinHandValue } from '../types/mahjong';
import {
  applyManualCorrection,
  applyRoundAction,
  cancelRiichi,
  calculateWinPayment,
  calculateRuleWinPayment,
  declareRiichi,
  getCurrentSeat,
  getCurrentSeatLabel,
  undoRoundProgress,
} from './mahjongEngine';

const players: RoundPlayer[] = [
  { id: 'a', name: 'A', score: 25_000 },
  { id: 'b', name: 'B', score: 25_000 },
  { id: 'c', name: 'C', score: 25_000 },
  { id: 'd', name: 'D', score: 25_000 },
];

function state(overrides: Partial<RoundState> = {}): RoundState {
  return {
    playerCount: 4,
    players: structuredClone(players),
    dealerIndex: 0,
    roundWind: 0,
    roundNumber: 1,
    honba: 0,
    kyotaku: 0,
    ended: false,
    ...overrides,
  };
}

const simpleHand: WinHandValue = { kind: 'HAN_FU', han: 1, fu: 30 };

function run(input: RoundState, action: RoundAction, playerCount: 3 | 4 = input.playerCount) {
  return applyRoundAction(input, getDefaultRules(playerCount), action, {
    id: 'event-1',
    matchId: 'match-1',
    halfGameId: 'half-1',
    occurredAt: '2026-01-01T00:00:00.000Z',
  });
}

describe('点数計算', () => {
  it('親の位置に応じた東南西北の席風を表示する', () => {
    const round = state({ dealerIndex: 1 });
    expect(players.map((player) => getCurrentSeatLabel(round, player.id))).toEqual(['北家', '東家', '南家', '西家']);
    const sanma = state({ playerCount: 3, players: players.slice(0, 3), dealerIndex: 1 });
    expect(sanma.players.map((player) => getCurrentSeatLabel(sanma, player.id))).toEqual(['西家', '東家', '南家']);
  });
  it('標準的な翻符点数を計算し、存在しない組合せを拒否する', () => {
    expect(calculateWinPayment(simpleHand, 'RON', false).ron).toBe(1_000);
    expect(calculateWinPayment(simpleHand, 'RON', true).ron).toBe(1_500);
    expect(calculateWinPayment(simpleHand, 'TSUMO', false)).toMatchObject({
      childPayment: 300,
      dealerPayment: 500,
    });

    expect(calculateWinPayment({ kind: 'HAN_FU', han: 2, fu: 25 }, 'RON', false).ron).toBe(1_600);
    expect(calculateWinPayment({ kind: 'HAN_FU', han: 3, fu: 25 }, 'RON', false).ron).toBe(3_200);
    expect(calculateWinPayment({ kind: 'HAN_FU', han: 4, fu: 30 }, 'RON', false).ron).toBe(7_700);
    expect(calculateWinPayment({ kind: 'LIMIT', limit: 'MANGAN' }, 'RON', false).ron).toBe(8_000);
    expect(calculateWinPayment({ kind: 'LIMIT', limit: 'YAKUMAN', yakumanMultiplier: 2 }, 'RON', false).ron).toBe(64_000);
    expect(() => calculateWinPayment({ kind: 'HAN_FU', han: 1, fu: 20 }, 'RON', false)).toThrow();
    expect(() => calculateWinPayment({ kind: 'HAN_FU', han: 1, fu: 25 }, 'RON', false)).toThrow();
    expect(() => calculateWinPayment({ kind: 'HAN_FU', han: 2, fu: 20 }, 'RON', false)).toThrow();
  });

  it('三麻ツモ損なしの基本支払額は局進行と同じ補正を使う', () => {
    const rules = { ...getDefaultRules(3), sanmaRule: 'NoTsumoLoss' as const };
    expect(calculateRuleWinPayment(simpleHand, 'TSUMO', false, rules)).toMatchObject({
      childPayment: 500,
      dealerPayment: 700,
    });
    expect(calculateRuleWinPayment(simpleHand, 'TSUMO', true, rules).childPayment).toBe(500);
    expect(calculateRuleWinPayment(simpleHand, 'RON', false, rules).ron).toBe(1_000);
  });
});

describe('局進行', () => {
  it('リーチの即時支払い・取消・局確定・取り戻しで点棒を二重計上しない', () => {
    const rules = getDefaultRules(4);
    const meta = { id: 'riichi', matchId: 'm', halfGameId: 'h' };
    const declared = declareRiichi(state(), rules, 'b', meta);
    expect(declared.state.players[1].score).toBe(24_000);
    expect(declared.state).toMatchObject({ kyotaku: 1, declaredRiichiPlayerIds: ['b'] });
    expect(declared.event.after).toEqual(declared.state);
    expect(() => declareRiichi(declared.state, rules, 'b', meta)).toThrow('リーチ済み');
    expect(() => declareRiichi(state({ players: players.map((player) => player.id === 'b' ? { ...player, score: 900 } : player) }), rules, 'b', meta)).toThrow('1,000点');
    const canceled = cancelRiichi(declared.state, rules, 'b', meta);
    expect(canceled.state.players[1].score).toBe(25_000);
    expect(canceled.state).toMatchObject({ kyotaku: 0, declaredRiichiPlayerIds: [] });
    const action: RoundAction = { type: 'WIN', method: 'RON', winners: [{ playerId: 'b', value: simpleHand }], loserId: 'c' };
    expect(() => applyRoundAction(declared.state, rules, { ...action, riichiPlayerIds: ['b'] }, meta)).toThrow('リーチ済み');
    const result = applyRoundAction(declared.state, rules, action, { ...meta, id: 'win' });
    expect(result.state.players[1].score).toBe(26_000);
    expect(result.state.kyotaku).toBe(0);
    expect(result.state.declaredRiichiPlayerIds).toBeUndefined();
    const undone = undoRoundProgress(result.state, result.event, [], { ...meta, id: 'undo' });
    expect(undone.state).toEqual(declared.state);
    const draw = applyRoundAction(declared.state, rules, { type: 'DRAW', tenpaiPlayerIds: [] }, meta);
    expect(draw.state.kyotaku).toBe(1);
    expect(draw.state.declaredRiichiPlayerIds).toBeUndefined();
  });

  it('親と局を独立して修正し、履歴と次の局進行に反映する', () => {
    const input = state({ honba: 2, kyotaku: 1 });
    const corrected = applyManualCorrection(input, { dealerIndex: 2, roundWind: 1, roundNumber: 3 }, {
      id: 'position', matchId: 'match-1', halfGameId: 'half-1',
    });
    expect(corrected.state).toMatchObject({ dealerIndex: 2, roundWind: 1, roundNumber: 3, honba: 2, kyotaku: 1 });
    expect(corrected.event).toMatchObject({ type: 'MANUAL_CORRECTION', before: input, after: corrected.state });
    const next = run(corrected.state, { type: 'DRAW', tenpaiPlayerIds: [] });
    expect(next.state).toMatchObject({ dealerIndex: 3, roundWind: 1, roundNumber: 4 });
    expect(() => applyManualCorrection(input, { dealerIndex: 4 }, { id: 'x', matchId: 'm', halfGameId: 'h' })).toThrow();
    expect(() => applyManualCorrection(input, { roundNumber: 5 }, { id: 'x', matchId: 'm', halfGameId: 'h' })).toThrow();
    expect(() => applyManualCorrection(state({ ended: true }), { dealerIndex: 1 }, { id: 'x', matchId: 'm', halfGameId: 'h' })).toThrow();
  });

  it('局を戻すとき、後から修正された親・局を維持する', () => {
    const applied = run(state(), { type: 'DRAW', tenpaiPlayerIds: [] });
    const corrected = applyManualCorrection(applied.state, { dealerIndex: 3, roundWind: 1, roundNumber: 3 }, {
      id: 'correction', matchId: 'm', halfGameId: 'h',
    });
    const undone = undoRoundProgress(corrected.state, applied.event, [corrected.event], {
      id: 'undo', matchId: 'm', halfGameId: 'h',
    });
    expect(undone.state).toMatchObject({ dealerIndex: 3, roundWind: 1, roundNumber: 3 });
  });

  it('ロンの点棒、本場、供託を反映し、子のアガリ後に親を進める', () => {
    const input = state({ honba: 2, kyotaku: 1 });
    const { state: result } = run(input, {
      type: 'WIN',
      method: 'RON',
      winners: [{ playerId: 'b', value: simpleHand }],
      loserId: 'c',
    });
    expect(result.players.map((player) => player.score)).toEqual([25_000, 27_600, 23_400, 25_000]);
    expect(result.kyotaku).toBe(0);
    expect(result.honba).toBe(0);
    expect(result.dealerIndex).toBe(1);
    expect(result.roundNumber).toBe(2);
  });

  it('流局罰符を均等に分配して余りを席順優先で処理する', () => {
    const input = state({ players: players.map((player, index) => ({ ...player, score: 0 + index * 100 })) });
    const { state: result } = run(input, { type: 'DRAW', tenpaiPlayerIds: ['a', 'b', 'c'] });
    expect(result.players.map((player) => player.score)).toEqual([1_000, 1_100, 1_200, -2_700]);
    expect(result.honba).toBe(1);
  });

  it('親テンパイの流局では本場を加算し、次局へ進めない', () => {
    const { state: result } = run(state(), { type: 'DRAW', tenpaiPlayerIds: ['a', 'b'] });
    expect(result.honba).toBe(1);
    expect(result.roundNumber).toBe(1);
    expect(result.dealerIndex).toBe(0);
  });

  it.each([3, 4] as const)('%i人麻雀で流局の親流れ指定と本場加算を反映する', (count) => {
    const input = state({ playerCount: count, players: structuredClone(players.slice(0, count)), honba: 2 });
    const moving = run(input, { type: 'DRAW', tenpaiPlayerIds: ['b'], dealerMoves: true });
    expect(moving.state).toMatchObject({ dealerIndex: 1, roundNumber: 2, honba: 3 });
    expect(moving.event).toMatchObject({ honbaDelta: 1, action: { dealerMoves: true } });
    const repeating = run(input, { type: 'DRAW', tenpaiPlayerIds: [], dealerMoves: false });
    expect(repeating.state).toMatchObject({ dealerIndex: 0, roundNumber: 1, honba: 3 });
    expect(repeating.event).toMatchObject({ honbaDelta: 1, action: { dealerMoves: false } });
    for (const dealerMoves of [true, false]) {
      const tenpai = run(input, { type: 'DRAW', tenpaiPlayerIds: ['a'], dealerMoves });
      expect(tenpai.state).toMatchObject({ dealerIndex: 0, roundNumber: 1, honba: 3 });
    }
    const undo = undoRoundProgress(moving.state, moving.event, [], { id: 'undo', matchId: 'match-1', halfGameId: 'half-1' });
    expect(undo.state).toEqual(input);
  });

  it('流局親流れで南入・西入しても本場を引き継いで加算する', () => {
    const east = run(state({ roundNumber: 4, dealerIndex: 3, honba: 2 }), {
      type: 'DRAW', tenpaiPlayerIds: [], dealerMoves: true,
    });
    expect(east.state).toMatchObject({ roundWind: 1, roundNumber: 1, dealerIndex: 0, honba: 3 });
    const south = run(state({ roundWind: 1, roundNumber: 4, dealerIndex: 3, honba: 2 }), {
      type: 'DRAW', tenpaiPlayerIds: [], dealerMoves: true,
    });
    expect(south.state).toMatchObject({ roundWind: 2, roundNumber: 1, dealerIndex: 0, honba: 3, ended: false });
  });

  it('南場最終局の親テンパイではノーテン親流れ設定にかかわらずテンパイやめする', () => {
    const input = state({
      roundWind: 1, roundNumber: 4, honba: 1,
      players: players.map((player, index) => ({ ...player, score: index === 0 ? 29_900 : 20_000 })),
    });
    for (const dealerMoves of [true, false]) {
      const result = run(input, { type: 'DRAW', tenpaiPlayerIds: ['a'], dealerMoves });
      expect(result.state).toMatchObject({ ended: true, endReason: 'TENPAI_YAME' });
    }
  });

  it('ツモでは親子の支払点数と4麻の本場を支払者ごとに反映する', () => {
    const { state: result } = run(state({ honba: 1 }), {
      type: 'WIN',
      method: 'TSUMO',
      winners: [{ playerId: 'b', value: simpleHand }],
    });
    expect(result.players.map((player) => player.score)).toEqual([24_400, 26_400, 24_600, 24_600]);
    expect(result.dealerIndex).toBe(1);
    expect(result.roundNumber).toBe(2);
  });

  it('リーチ料を引いて供託を増やし、和了時に供託を取得する', () => {
    const { state: result } = run(state(), {
      type: 'WIN',
      method: 'RON',
      winners: [{ playerId: 'b', value: simpleHand }],
      loserId: 'c',
      riichiPlayerIds: ['a', 'b'],
    });
    expect(result.players.map((player) => player.score)).toEqual([24_000, 27_000, 24_000, 25_000]);
    expect(result.kyotaku).toBe(0);
  });

  it('ダブロンでは上家側の近い和了者だけが本場・供託を取る', () => {
    const input = state({ honba: 1, kyotaku: 2 });
    const { state: result } = run(input, {
      type: 'WIN',
      method: 'RON',
      winners: [
        { playerId: 'b', value: simpleHand },
        { playerId: 'c', value: simpleHand },
      ],
      loserId: 'a',
    });
    expect(result.players.map((player) => player.score)).toEqual([22_700, 28_300, 26_000, 25_000]);
    expect(result.kyotaku).toBe(0);
  });

  it('4麻のトリロンは点棒・供託を動かさず途中流局にする', () => {
    const input = state({ honba: 3, kyotaku: 2 });
    const { state: result, event } = run(input, {
      type: 'WIN',
      method: 'RON',
      winners: [
        { playerId: 'b', value: simpleHand },
        { playerId: 'c', value: simpleHand },
        { playerId: 'd', value: simpleHand },
      ],
      loserId: 'a',
    });
    expect(result.players).toEqual(input.players);
    expect(result.kyotaku).toBe(2);
    expect(result.honba).toBe(4);
    expect(result.dealerIndex).toBe(0);
    expect(event.type).toBe('ABORTIVE_DRAW');
    expect(event.action).toMatchObject({ type: 'ABORTIVE_DRAW', reason: 'TRIPLE_RON' });
  });

  it('三麻ツモ損なしでは欠けた子の支払分を2人へ均等加算する', () => {
    const sanma = state({
      playerCount: 3,
      players: structuredClone(players.slice(0, 3)),
      dealerIndex: 0,
    });
    const rules = { ...getDefaultRules(3), sanmaRule: 'NoTsumoLoss' as const };
    const { state: result } = applyRoundAction(sanma, rules, {
      type: 'WIN',
      method: 'TSUMO',
      winners: [{ playerId: 'b', value: simpleHand }],
    }, { id: 'e', matchId: 'm', halfGameId: 'h' });
    expect(result.players.map((player) => player.score)).toEqual([24_300, 26_200, 24_500]);
  });

  it.each([0, 1, 2, 3])('関東三麻の%d本場はツモ各100点、ロン300点ずつ加算する', (honba) => {
    const sanma = state({ playerCount: 3, players: structuredClone(players.slice(0, 3)), honba });
    const tsumo = run(sanma, {
      type: 'WIN', method: 'TSUMO',
      winners: [{ playerId: 'b', value: simpleHand }],
    }).state;
    expect(tsumo.players.map((player) => player.score)).toEqual([
      24_500 - 100 * honba, 25_800 + 200 * honba, 24_700 - 100 * honba,
    ]);
    const ron = run(sanma, {
      type: 'WIN', method: 'RON', loserId: 'c',
      winners: [{ playerId: 'b', value: simpleHand }],
    }).state;
    expect(ron.players.map((player) => player.score)).toEqual([
      25_000, 26_000 + 300 * honba, 24_000 - 300 * honba,
    ]);
  });

  it('関西・ツモ損なしの本場は従来どおり計算する', () => {
    const sanma = state({ playerCount: 3, players: structuredClone(players.slice(0, 3)), honba: 1 });
    for (const [sanmaRule, payerHonba] of [['Kansai', 100], ['NoTsumoLoss', 200]] as const) {
      const rules = { ...getDefaultRules(3), sanmaRule };
      const win = applyRoundAction(sanma, rules, {
        type: 'WIN', method: 'TSUMO', winners: [{ playerId: 'a', value: simpleHand }],
      }, { id: 'e', matchId: 'm', halfGameId: 'h' }).state;
      expect(win.players.map((player) => player.score)).toEqual([
        26_000 + payerHonba * 2, 24_500 - payerHonba, 24_500 - payerHonba,
      ]);
    }
  });

  it('三麻の四槓散了を許可し、四風連打を拒否する', () => {
    const sanma = state({ playerCount: 3, players: structuredClone(players.slice(0, 3)) });
    expect(run(sanma, { type: 'ABORTIVE_DRAW', reason: 'FOUR_KANS' }, 3).state.honba).toBe(1);
    expect(() => run(sanma, { type: 'ABORTIVE_DRAW', reason: 'FOUR_WINDS' }, 3)).toThrow();
  });

  it('チョンボは満貫相当を支払い、同局を本場+1でやり直す', () => {
    const { state: result } = run(state(), { type: 'CHONBO', playerId: 'b' });
    expect(result.players.map((player) => player.score)).toEqual([29_000, 17_000, 27_000, 27_000]);
    expect(result.dealerIndex).toBe(0);
    expect(result.roundNumber).toBe(1);
    expect(result.honba).toBe(1);
  });

  it('南場最終局から西入し、西場最終局で強制終了する', () => {
    const southFinal = state({
      roundWind: 1,
      roundNumber: 4,
      players: players.map((player) => ({ ...player, score: 25_000 })),
    });
    const westStart = run(southFinal, { type: 'DRAW', tenpaiPlayerIds: [] }).state;
    expect(westStart).toMatchObject({ roundWind: 2, roundNumber: 1, dealerIndex: 1, ended: false });

    const westFinal = run(state({ roundWind: 2, roundNumber: 4 }), { type: 'DRAW', tenpaiPlayerIds: [] }).state;
    expect(westFinal).toMatchObject({ ended: true, endReason: 'WEST_END' });
  });

  it('トビは局結果でのみ判定し、席風を親基準で回す', () => {
    const nearTobi = state({ players: players.map((player, index) => ({ ...player, score: index === 2 ? 500 : 30_000 })) });
    const result = run(nearTobi, {
      type: 'WIN',
      method: 'RON',
      winners: [{ playerId: 'b', value: { kind: 'LIMIT', limit: 'YAKUMAN' } }],
      loserId: 'c',
    }).state;
    expect(result.endReason).toBe('TOBI');
    expect(getCurrentSeat(state({ dealerIndex: 1 }), 'b')).toBe('E');
  });

  it('局進行を戻すと、後から加えた手動補正を維持する', () => {
    const initial = state();
    const applied = run(initial, {
      type: 'WIN',
      method: 'RON',
      winners: [{ playerId: 'b', value: simpleHand }],
      loserId: 'c',
    });
    const corrected = applyManualCorrection(applied.state, {
      scores: { a: 500, b: -200, c: 300 },
      honba: 2,
      kyotaku: 1,
    }, { id: 'manual-1', matchId: 'match-1', halfGameId: 'half-1' });
    const undone = undoRoundProgress(corrected.state, applied.event, [corrected.event], {
      id: 'undo-1',
      matchId: 'match-1',
      halfGameId: 'half-1',
    });
    expect(undone.state.players.map((player) => player.score)).toEqual([25_500, 24_800, 25_300, 25_000]);
    expect(undone.state).toMatchObject({ roundWind: 0, roundNumber: 1, dealerIndex: 0, honba: 2, kyotaku: 1 });
  });
});
