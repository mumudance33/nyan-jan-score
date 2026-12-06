import { describe, expect, it } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { HalfGame, Match, RoundEvent, RoundState } from '../types/mahjong';
import { applyRoundAction, calculateWinPayment, declareRiichi } from './mahjongEngine';
import { calculateSettlement } from './settlement';
import { calculatePlayerStatistics } from './statistics';

describe('個人戦績', () => {
  it('事前リーチを集計し、支払い済みのリーチ料をアガリ点から二重に差し引かない', () => {
    const rules = getDefaultRules(3);
    const state: RoundState = {
      playerCount: 3, players: ['a', 'b', 'c'].map((id) => ({ id, name: id, score: 35000 })),
      dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: false,
    };
    const meta = { id: 'r', matchId: 'm', halfGameId: 'h' };
    const declared = declareRiichi(state, rules, 'b', meta);
    const win = applyRoundAction(declared.state, rules, {
      type: 'WIN', method: 'TSUMO', winners: [{ playerId: 'b', value: { kind: 'HAN_FU', han: 1, fu: 30 } }],
    }, { ...meta, id: 'w' });
    const half: HalfGame = {
      id: 'h', number: 1, startedAt: win.event.occurredAt, status: 'SETTLED',
      state: win.state, settlement: calculateSettlement(win.state, rules),
    };
    const match: Match = {
      id: 'm', title: 'test', status: 'FINISHED', createdAt: '', updatedAt: '', rules,
      players: state.players.map(({ id, name }) => ({ id, name })), halfGames: [half],
    };
    const stats = calculatePlayerStatistics([match], new Map([['h', [declared.event, win.event]]]));
    expect(stats.find((player) => player.playerId === 'b')).toMatchObject({ riichis: 1, wins: 1, averageAgariPoints: 1800 });
  });

  it('交代時は各半荘の参加者だけを集計する', () => {
    const rules = getDefaultRules(4);
    const members = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id }));
    const makeHalf = (ids: string[], number: number) => {
      const state: RoundState = {
        playerCount: 4, players: ids.map((id) => ({ id, name: id, score: 25_000 })),
        dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: false,
      };
      const event = applyRoundAction(state, rules, {
        type: 'WIN', method: 'RON', winners: [{ playerId: ids[1], value: { kind: 'HAN_FU', han: 4, fu: 30 } }], loserId: ids[2],
      }, { id: `e${number}`, matchId: 'm', halfGameId: `h${number}` });
      return {
        event: event.event,
        half: {
          id: `h${number}`, number, startedAt: event.event.occurredAt, status: 'SETTLED' as const,
          state: event.state, settlement: calculateSettlement(event.state, rules),
        },
      };
    };
    const first = makeHalf(['a', 'b', 'c', 'd'], 1);
    const second = makeHalf(['e', 'b', 'c', 'd'], 2);
    const match: Match = {
      id: 'm', title: 'rotation', status: 'FINISHED', createdAt: '', updatedAt: '', rules,
      players: members, halfGames: [first.half, second.half],
    };
    const stats = calculatePlayerStatistics([match], new Map([['h1', [first.event]], ['h2', [second.event]]]));
    expect(stats.find((player) => player.playerId === 'a')).toMatchObject({ games: 1, rounds: 1 });
    expect(stats.find((player) => player.playerId === 'e')).toMatchObject({ games: 1, rounds: 1 });
    expect(stats.find((player) => player.playerId === 'b')).toMatchObject({ games: 2, rounds: 2, wins: 2, averageAgariPoints: 7_700 });
  });

  it('関東三麻の過去のツモ結果を保存された点数変動から集計する', () => {
    const rules = getDefaultRules(3);
    const before: RoundState = {
      playerCount: 3, players: ['a', 'b', 'c'].map((id) => ({ id, name: id, score: 35000 })),
      dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 1, kyotaku: 0, ended: false,
    };
    const transition = applyRoundAction(before, rules, {
      type: 'WIN', method: 'TSUMO', winners: [{ playerId: 'b', value: { kind: 'HAN_FU', han: 1, fu: 30 } }],
      riichiPlayerIds: ['b'],
    }, { id: 'win', matchId: 'm', halfGameId: 'h' });
    const half: HalfGame = {
      id: 'h', number: 1, startedAt: transition.event.occurredAt, status: 'SETTLED',
      state: transition.state, settlement: calculateSettlement(transition.state, rules),
    };
    const match: Match = {
      id: 'm', title: 'test', status: 'FINISHED', createdAt: transition.event.occurredAt,
      updatedAt: transition.event.occurredAt, rules,
      players: before.players.map(({ id, name }) => ({ id, name })), halfGames: [half],
    };
    const stats = (event: RoundEvent) => calculatePlayerStatistics([match], new Map([['h', [event]]]))
      .find((player) => player.playerId === 'b')!;
    expect(stats(transition.event).averageAgariPoints).toBe(2000);
    const legacy = structuredClone(transition.event);
    legacy.scoreDeltas.b += 200;
    expect(stats(legacy).averageAgariPoints).toBe(2200);
    delete legacy.scoreDeltas.b;
    expect(stats(legacy).agariDataComplete).toBe(false);
  });

  it('精算済み局だけを集計し、アガリ点に本場・供託を含めてリーチ支出を除外する', () => {
    const rules = getDefaultRules(4);
    const initial: RoundState = {
      playerCount: 4,
      players: [
        { id: 'a', name: '=Alice', score: 25_000 },
        { id: 'b', name: 'Bob', score: 25_000 },
        { id: 'c', name: 'Carol', score: 25_000 },
        { id: 'd', name: 'Dave', score: 25_000 },
      ],
      dealerIndex: 0,
      roundWind: 0,
      roundNumber: 1,
      honba: 1,
      kyotaku: 2,
      ended: false,
    };
    const action = {
      type: 'WIN' as const,
      method: 'RON' as const,
      winners: [{ playerId: 'b', value: { kind: 'HAN_FU' as const, han: 1, fu: 30 } }],
      loserId: 'c',
      riichiPlayerIds: ['a'],
    };
    const transition = applyRoundAction(initial, rules, action, {
      id: 'win-event',
      matchId: 'stats-match',
      halfGameId: 'stats-half',
      occurredAt: '2026-01-01T00:01:00.000Z',
    });
    const manual: RoundEvent = {
      id: 'manual-event',
      matchId: 'stats-match',
      halfGameId: 'stats-half',
      occurredAt: '2026-01-01T00:02:00.000Z',
      type: 'MANUAL_CORRECTION',
      before: transition.state,
      after: transition.state,
      scoreDeltas: {},
      honbaDelta: 0,
      kyotakuDelta: 0,
      description: '補正',
    };
    const halfGame: HalfGame = {
      id: 'stats-half',
      number: 1,
      startedAt: '2026-01-01T00:00:00.000Z',
      status: 'SETTLED',
      state: transition.state,
      settlement: calculateSettlement(transition.state, rules),
    };
    const match: Match = {
      id: 'stats-match',
      title: 'Stats',
      status: 'FINISHED',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:02:00.000Z',
      rules,
      players: initial.players.map(({ id, name }) => ({ id, name })),
      halfGames: [halfGame],
    };

    const stats = calculatePlayerStatistics([match], new Map([[halfGame.id, [transition.event, manual]]]));
    const winner = stats.find((player) => player.playerId === 'b')!;
    const alice = stats.find((player) => player.playerId === 'a')!;
    const loser = stats.find((player) => player.playerId === 'c')!;
    const expectedAgari = calculateWinPayment(action.winners[0].value, 'RON', false).ron + 300 + 3_000;

    expect(winner).toMatchObject({ games: 1, rounds: 1, rateRounds: 1, wins: 1, averageAgariPoints: expectedAgari });
    expect(alice.riichis).toBe(1);
    expect(loser.dealIns).toBe(1);
    expect(stats.every((player) => player.rounds === 1)).toBe(true);

    const secondMatch: Match = {
      ...match,
      id: 'stats-match-2',
      title: 'Stats 2',
      halfGames: [{ ...halfGame, id: 'stats-half-2', number: 1 }],
    };
    const acrossMatches = calculatePlayerStatistics(
      [match, secondMatch],
      new Map([
        [halfGame.id, [transition.event, manual]],
        ['stats-half-2', [transition.event, manual]],
      ]),
      [{ id: 'b', name: 'Updated Bob' }],
    );
    expect(acrossMatches.find((player) => player.playerId === 'b'))
      .toMatchObject({ name: 'Updated Bob', games: 2, wins: 2 });
  });

  it('古いアガリイベントに点数情報がなければ平均アガリ点を記録不足とする', () => {
    const rules = getDefaultRules(4);
    const state: RoundState = {
      playerCount: 4,
      players: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, score: 25_000 })),
      dealerIndex: 0,
      roundWind: 0,
      roundNumber: 1,
      honba: 0,
      kyotaku: 0,
      ended: false,
    };
    const event: RoundEvent = {
      id: 'legacy-win',
      matchId: 'legacy-match',
      halfGameId: 'legacy-half',
      occurredAt: '2026-01-01T00:00:00.000Z',
      type: 'WIN',
      before: state,
      after: state,
      scoreDeltas: {},
      honbaDelta: 0,
      kyotakuDelta: 0,
      description: '旧アガリ記録',
    };
    const halfGame: HalfGame = {
      id: 'legacy-half',
      number: 1,
      startedAt: event.occurredAt,
      status: 'SETTLED',
      state,
      settlement: calculateSettlement(state, rules),
    };
    const match: Match = {
      id: 'legacy-match',
      title: 'Legacy',
      status: 'FINISHED',
      createdAt: event.occurredAt,
      updatedAt: event.occurredAt,
      rules,
      players: state.players.map(({ id, name }) => ({ id, name })),
      halfGames: [halfGame],
    };
    const stats = calculatePlayerStatistics([match], new Map([[halfGame.id, [event]]]));
    expect(stats.every((player) => !player.agariDataComplete && player.rounds === 1 && player.rateRounds === 0)).toBe(true);
  });
});
