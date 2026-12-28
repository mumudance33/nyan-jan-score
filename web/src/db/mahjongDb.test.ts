import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { Match, RoundPlayer, RoundState } from '../types/mahjong';
import { applyRoundAction, declareRiichi } from '../utils/mahjongEngine';
import { MahjongDatabase } from './mahjongDb';

describe('端末内保存', () => {
  const name = 'mj-tatsuharu-test';

  afterEach(async () => {
    const db = new MahjongDatabase(name);
    await db.delete();
  });

  it('保存したメモをデータベースを開き直した後も読み込める', async () => {
    const first = new MahjongDatabase(name);
    expect(await first.loadLocalMemo()).toBe('');
    await first.saveLocalMemo('テストメモ');
    first.close();

    const reopened = new MahjongDatabase(name);
    expect(await reopened.loadLocalMemo()).toBe('テストメモ');
    await reopened.saveLocalMemo('');
    expect(await reopened.loadLocalMemo()).toBe('');
    reopened.close();
  });

  it('リーチ宣言の途中状態とイベントは対局共有・バックアップで復元される', async () => {
    const database = new MahjongDatabase(name);
    const rules = getDefaultRules(4);
    const players = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id }));
    const now = '2026-01-01T00:00:00.000Z';
    const state: RoundState = {
      playerCount: 4, players: players.map((player) => ({ ...player, score: rules.initialPoints })),
      dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: false,
    };
    const match: Match = {
      id: 'riichi-match', title: 'test', status: 'IN_PROGRESS', createdAt: now, updatedAt: now, rules, players,
      halfGames: [{ id: 'half', number: 1, startedAt: now, status: 'IN_PROGRESS', state }],
    };
    await database.createMatch(match);
    const declared = declareRiichi(state, rules, 'b', { id: 'r', matchId: match.id, halfGameId: 'half', occurredAt: now });
    await database.commitRound(match.id, 'half', declared.state, declared.event);
    const backup = await database.exportBackup();
    const share = await database.exportMatch(match.id);
    await database.importMatch(share);
    expect((await database.getMatch(match.id))?.halfGames[0].state).toEqual(declared.state);
    expect(await database.getMatchEvents(match.id)).toEqual([declared.event]);
    await database.importBackup(backup);
    expect((await database.getMatch(match.id))?.halfGames[0].state).toEqual(declared.state);
    const invalid = structuredClone(backup);
    invalid.matches[0].halfGames[0].state.declaredRiichiPlayerIds = ['missing'];
    await expect(database.importBackup(invalid)).rejects.toThrow('不正な半荘データ');
    database.close();
  });

  it.each([true, false])('流局の親流れ指定 %s を共有・バックアップから復元する', async (dealerMoves) => {
    const database = new MahjongDatabase(name);
    const rules = getDefaultRules(4);
    const players = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id }));
    const now = '2026-01-01T00:00:00.000Z';
    const state: RoundState = {
      playerCount: 4, players: players.map((player) => ({ ...player, score: rules.initialPoints })),
      dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: false,
    };
    const match: Match = {
      id: 'draw-match', title: 'test', status: 'IN_PROGRESS', createdAt: now, updatedAt: now, rules, players,
      halfGames: [{ id: 'half', number: 1, startedAt: now, status: 'IN_PROGRESS', state }],
    };
    await database.createMatch(match);
    const draw = applyRoundAction(state, rules, { type: 'DRAW', tenpaiPlayerIds: [], dealerMoves },
      { id: 'draw', matchId: match.id, halfGameId: 'half', occurredAt: now });
    await database.commitRound(match.id, 'half', draw.state, draw.event);
    const backup = await database.exportBackup();
    const share = await database.exportMatch(match.id);
    await database.importMatch(share);
    expect(await database.getMatchEvents(match.id)).toEqual([draw.event]);
    await database.importBackup(backup);
    expect(await database.getMatchEvents(match.id)).toEqual([draw.event]);
    expect((await database.getMatch(match.id))?.halfGames[0].state).toEqual(draw.state);
    database.close();
  });

  it('v1の設定データを残したまま対局用スキーマへ更新する', async () => {
    const legacy = new Dexie(name);
    legacy.version(1).stores({ settings: 'key' });
    await legacy.table('settings').put({ key: 'localMemo', value: '既存メモ' });
    legacy.close();

    const upgraded = new MahjongDatabase(name);
    expect(await upgraded.loadLocalMemo()).toBe('既存メモ');
    expect(await upgraded.matches.count()).toBe(0);
    upgraded.close();
  });

  it('対局状態と局イベントを同一トランザクションで保存する', async () => {
    const database = new MahjongDatabase(name);
    const matchPlayers: RoundPlayer[] = [
      { id: 'a', name: 'A', score: 25_000 },
      { id: 'b', name: 'B', score: 25_000 },
      { id: 'c', name: 'C', score: 25_000 },
      { id: 'd', name: 'D', score: 25_000 },
    ];
    const initial: RoundState = {
      playerCount: 4,
      players: matchPlayers,
      dealerIndex: 0,
      roundWind: 0,
      roundNumber: 1,
      honba: 0,
      kyotaku: 0,
      ended: false,
    };
    const match: Match = {
      id: 'match-1',
      title: 'test',
      status: 'IN_PROGRESS',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      rules: getDefaultRules(4),
      players: matchPlayers.map(({ id, name }) => ({ id, name })),
      halfGames: [{
        id: 'half-1',
        number: 1,
        startedAt: '2026-01-01T00:00:00.000Z',
        status: 'IN_PROGRESS',
        state: initial,
      }],
    };
    await database.saveMatch(match);
    const transition = applyRoundAction(initial, match.rules, {
      type: 'WIN',
      method: 'RON',
      winners: [{ playerId: 'b', value: { kind: 'HAN_FU', han: 1, fu: 30 } }],
      loserId: 'c',
    }, {
      id: 'event-1',
      matchId: match.id,
      halfGameId: 'half-1',
      occurredAt: '2026-01-01T00:01:00.000Z',
    });

    await expect(database.commitRound(match.id, 'half-1', transition.state, transition.event))
      .resolves.toBeUndefined();
    expect(await database.getMatch(match.id)).toMatchObject({
      halfGames: [{ state: { roundNumber: 2, dealerIndex: 1 } }],
    });
    expect(await database.getMatchEvents(match.id, 'half-1')).toEqual([transition.event]);

    await expect(database.commitRound(match.id, 'missing-half', initial, transition.event)).rejects.toThrow();
    await expect(database.commitRound(
      match.id,
      'half-1',
      initial,
      { ...transition.event, after: initial },
    )).rejects.toThrow();
    expect(await database.getMatchEvents(match.id)).toHaveLength(1);
    await database.deleteMatch(match.id);
    expect(await database.getMatch(match.id)).toBeUndefined();
    expect(await database.roundEvents.where('matchId').equals(match.id).count()).toBe(0);
    database.close();
  });

  it('新規対局は設定と一致する初期状態で1件だけ作成できる', async () => {
    const database = new MahjongDatabase(name);
    const players = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: `Player ${id}` }));
    const rules = getDefaultRules(4);
    const now = '2026-01-01T00:00:00.000Z';
    const makeMatch = (id: string): Match => ({
      id,
      title: id,
      status: 'IN_PROGRESS',
      createdAt: now,
      updatedAt: now,
      rules,
      players,
      halfGames: [{
        id: `${id}-half`,
        number: 1,
        startedAt: now,
        status: 'IN_PROGRESS',
        state: {
          playerCount: 4,
          players: players.map((player) => ({ ...player, score: rules.initialPoints })),
          dealerIndex: 0,
          roundWind: 0,
          roundNumber: 1,
          honba: 0,
          kyotaku: 0,
          ended: false,
        },
      }],
    });

    await expect(database.createMatch({
      ...makeMatch('invalid'),
      halfGames: [{
        ...makeMatch('invalid').halfGames[0],
        state: { ...makeMatch('invalid').halfGames[0].state, players: [] },
      }],
    })).rejects.toThrow('半荘の初期状態');
    await database.createMatch(makeMatch('first'));
    expect(await database.getLastSetup()).toMatchObject({ rules, players });
    expect(await database.getPlayerRoster()).toEqual(players);
    await expect(database.createMatch(makeMatch('second'))).rejects.toThrow('進行中の対局');
    expect(await database.matches.count()).toBe(1);
    await database.finishAtCurrentPoints('first', 'first-half', 0);
    const renamed = makeMatch('second');
    renamed.players[0].name = 'Updated Player';
    renamed.halfGames[0].state.players[0].name = 'Updated Player';
    await database.createMatch(renamed);
    expect(await database.getPlayerRoster()).toContainEqual({ id: 'a', name: 'Updated Player' });
    database.close();
  });

  it.each([3, 4] as const)('%i人麻雀で登録順と異なる席順と任意の起家を保存する', async (count) => {
    const database = new MahjongDatabase(name);
    const members = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id }));
    const rules = getDefaultRules(count);
    const now = '2026-01-01T00:00:00.000Z';
    const order = [members[4], members[2], members[0], members[3]].slice(0, count);
    const state: RoundState = {
      playerCount: count, players: order.map((player) => ({ ...player, score: rules.initialPoints })),
      dealerIndex: count - 1, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: false,
    };
    const match: Match = {
      id: 'seat-match', title: 'test', status: 'IN_PROGRESS', createdAt: now, updatedAt: now, rules, players: members,
      halfGames: [{ id: 'half', number: 1, startedAt: now, status: 'IN_PROGRESS', state }],
    };
    const invalidStates: RoundState[] = [
      { ...state, dealerIndex: -1 }, { ...state, dealerIndex: count },
      { ...state, dealerIndex: 1.5 },
      { ...state, players: state.players.map((player, index) => index === 1 ? state.players[0] : player) },
      { ...state, players: state.players.map((player, index) => index === 0 ? { ...player, id: 'unknown' } : player) },
      { ...state, players: state.players.map((player, index) => index === 0 ? { ...player, name: 'wrong' } : player) },
      { ...state, players: state.players.map((player, index) => index === 0 ? { ...player, score: 0 } : player) },
      { ...state, declaredRiichiPlayerIds: [state.players[0].id] },
    ];
    for (const invalid of invalidStates) {
      await expect(database.createMatch({ ...match, halfGames: [{ ...match.halfGames[0], state: invalid }] }))
        .rejects.toThrow('半荘の初期状態');
    }
    await database.createMatch(match);
    expect((await database.getMatch(match.id))?.halfGames[0].state).toEqual(state);
    expect(await database.getLastSetup()).toMatchObject({ players: members });
    database.close();
  });

  it.each([3, 4] as const)('%i人麻雀で最大10人を登録し、半荘ごとに交代して復元できる', async (count) => {
    const database = new MahjongDatabase(name);
    const members = Array.from({ length: 10 }, (_, index) => ({ id: `p${index}`, name: `Player ${index}` }));
    const rules = getDefaultRules(count);
    const now = '2026-01-01T00:00:00.000Z';
    const match: Match = {
      id: 'rotation', title: 'rotation', status: 'IN_PROGRESS', createdAt: now, updatedAt: now,
      rules, players: members,
      halfGames: [{
        id: 'first', number: 1, startedAt: now, status: 'IN_PROGRESS',
        state: {
          playerCount: count, players: members.slice(0, count).map((player) => ({ ...player, score: rules.initialPoints })),
          dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: false,
        },
      }],
    };
    const tooMany = structuredClone(match);
    tooMany.players.push({ id: 'extra', name: 'Extra' });
    await expect(database.createMatch(tooMany)).rejects.toThrow();
    await database.createMatch(match);
    expect((await database.getLastSetup())?.players).toEqual(members);
    await database.settleHalfGame(match.id, 'first', 0, now);
    const nextOrder = [...members.slice(1, count).map((player) => player.id), 'p9'];
    await expect(database.startNextHalf(match.id, 'first', [...nextOrder.slice(0, -1), 'missing'], 'p1', now)).rejects.toThrow();
    const nextId = await database.startNextHalf(match.id, 'first', nextOrder, 'p9', now);
    expect((await database.getMatch(match.id))?.halfGames[1].state).toMatchObject({
      players: nextOrder.map((id) => ({ id, score: rules.initialPoints })),
      dealerIndex: count - 1,
    });
    await database.settleHalfGame(match.id, nextId, 0, now);
    await database.finishMatch(match.id, now);
    const backup = await database.exportBackup();
    const share = await database.exportMatch(match.id);
    await database.importMatch(share);
    expect((await database.getMatch(match.id))?.halfGames[1].state.players.map((player) => player.id)).toEqual(nextOrder);
    await database.importBackup(backup);
    expect((await database.getMatch(match.id))?.players).toEqual(members);
    expect((await database.getLastSetup())?.players).toEqual(members);
    database.close();
  });

  it('半荘を精算し、次半荘の席順と起家を保存して対局を完了する', async () => {
    const database = new MahjongDatabase(name);
    const players = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: `Player ${id}` }));
    const rules = getDefaultRules(4);
    const now = '2026-01-01T00:00:00.000Z';
    const state: RoundState = {
      playerCount: 4,
      players: players.map((player) => ({ ...player, score: rules.initialPoints })),
      dealerIndex: 0,
      roundWind: 0,
      roundNumber: 1,
      honba: 0,
      kyotaku: 0,
      ended: false,
    };
    const match: Match = {
      id: 'phase4-match',
      title: 'Phase 4',
      status: 'IN_PROGRESS',
      createdAt: now,
      updatedAt: now,
      rules,
      players,
      halfGames: [{ id: 'phase4-half-1', number: 1, startedAt: now, status: 'IN_PROGRESS', state }],
    };
    await database.createMatch(match);

    const settlement = await database.settleHalfGame(match.id, 'phase4-half-1', 2, now);
    expect(settlement.results.find((result) => result.playerId === 'a')?.finalScore).toBe(27_000);
    const settled = await database.getMatch(match.id);
    expect(settled?.halfGames[0]).toMatchObject({ status: 'SETTLED', state: { kyotaku: 0 } });
    expect(await database.getMatchEvents(match.id, 'phase4-half-1')).toMatchObject([{ type: 'SETTLEMENT' }]);

    const nextHalfId = await database.startNextHalf(
      match.id,
      'phase4-half-1',
      ['d', 'a', 'b', 'c'],
      'b',
      now,
    );
    const afterNext = await database.getMatch(match.id);
    expect(afterNext?.halfGames[1]).toMatchObject({
      id: nextHalfId,
      number: 2,
      status: 'IN_PROGRESS',
      state: { dealerIndex: 2, kyotaku: 0, honba: 0 },
    });
    expect(afterNext?.halfGames[1].state.players.map((player) => player.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(afterNext?.halfGames[1].state.players.every((player) => player.score === rules.initialPoints)).toBe(true);
    await expect(database.finishMatch(match.id)).rejects.toThrow('すべての半荘');
    await database.settleHalfGame(match.id, nextHalfId, 0, now);
    await database.finishMatch(match.id, now);
    expect((await database.getMatch(match.id))?.status).toBe('FINISHED');

    await database.saveLocalMemo('backup value');
    const backup = await database.exportBackup();
    expect(backup).toMatchObject({ version: 2, players: match.players });
    const shared = await database.exportMatch(match.id);
    expect(shared.format).toBe('nyan-jan-score-match');
    expect(shared.roundEvents).toHaveLength(2);
    await expect(database.exportMatch('missing')).rejects.toThrow('見つかりません');
    await database.saveLocalMemo('must remain after invalid import');
    const invalidShare = structuredClone(shared);
    invalidShare.roundEvents[0].matchId = 'other';
    await expect(database.importMatch(invalidShare)).rejects.toThrow();
    expect(await database.loadLocalMemo()).toBe('must remain after invalid import');
    await expect(database.importMatch(backup)).rejects.toThrow('形式またはバージョン');
    await database.saveMatch({ ...match, id: 'other-match' });
    await database.importMatch(shared);
    expect(await database.getMatch(match.id)).toEqual(shared.match);
    expect(await database.getMatch('other-match')).toBeUndefined();
    expect(await database.getMatchEvents(match.id)).toHaveLength(2);
    expect(await database.loadLocalMemo()).toBe('');
    expect(await database.getPlayerRoster()).toEqual(match.players);
    await database.saveLocalMemo('modified value');
    await expect(database.importBackup({ ...backup, version: 99 })).rejects.toThrow('形式またはバージョン');
    const invalidBackup = structuredClone(backup);
    invalidBackup.matches[0].halfGames[0].state.dealerIndex = 99;
    await expect(database.importBackup(invalidBackup)).rejects.toThrow('不正な半荘データ');
    expect(await database.loadLocalMemo()).toBe('modified value');
    await database.importBackup(backup);
    expect(await database.loadLocalMemo()).toBe('backup value');
    expect((await database.getMatch(match.id))?.status).toBe('FINISHED');
    const legacyBackup = structuredClone(backup) as unknown as Record<string, unknown>;
    legacyBackup.version = 1;
    delete legacyBackup.players;
    legacyBackup.settings = (legacyBackup.settings as { key: string }[]).filter((setting) => setting.key !== 'playerRoster');
    await database.importBackup(legacyBackup);
    expect(await database.getPlayerRoster()).toEqual(match.players);
    database.close();
  });

  it('v3データを同名プレイヤーの共通IDへ移行する', async () => {
    const legacy = new Dexie(name);
    legacy.version(3).stores({
      settings: 'key',
      matches: 'id, status, updatedAt, createdAt, title',
      roundEvents: 'id, matchId, halfGameId, occurredAt, type, [matchId+halfGameId+occurredAt]',
    });
    const rules = getDefaultRules(3);
    const createLegacyMatch = (id: string, playerId: string): Match => {
      const players = [
        { id: playerId, name: 'Same Player' },
        { id: `${id}-b`, name: `${id} B` },
        { id: `${id}-c`, name: `${id} C` },
      ];
      const state: RoundState = {
        playerCount: 3,
        players: players.map((player) => ({ ...player, score: rules.initialPoints })),
        dealerIndex: 0,
        roundWind: 0,
        roundNumber: 1,
        honba: 0,
        kyotaku: 0,
        ended: false,
      };
      return {
        id,
        title: id,
        status: 'FINISHED',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        rules,
        players,
        halfGames: [{ id: `${id}-half`, number: 1, startedAt: state.players[0].name, status: 'SETTLED', state }],
      };
    };
    const legacyMatches = [
      createLegacyMatch('legacy-1', 'old-person-1'),
      createLegacyMatch('legacy-2', 'old-person-2'),
    ];
    await legacy.table('matches').bulkPut(legacyMatches);
    await legacy.table('roundEvents').bulkPut(legacyMatches.map((match, index) => {
      const state = match.halfGames[0].state;
      return {
        id: `legacy-event-${index}`,
        matchId: match.id,
        halfGameId: match.halfGames[0].id,
        occurredAt: '2026-01-01T00:01:00.000Z',
        type: 'CHONBO' as const,
        action: { type: 'CHONBO' as const, playerId: match.players[0].id },
        before: state,
        after: state,
        scoreDeltas: { [match.players[0].id]: 0 },
        honbaDelta: 0,
        kyotakuDelta: 0,
        description: 'legacy',
      };
    }));
    legacy.close();

    const upgraded = new MahjongDatabase(name);
    const [first, second, roster] = await Promise.all([
      upgraded.getMatch('legacy-1'),
      upgraded.getMatch('legacy-2'),
      upgraded.getPlayerRoster(),
    ]);
    expect(first?.players[0].id).toBe(second?.players[0].id);
    expect(roster.filter((player) => player.name === 'Same Player')).toHaveLength(1);
    const [firstEvents, secondEvents] = await Promise.all([
      upgraded.getMatchEvents('legacy-1'),
      upgraded.getMatchEvents('legacy-2'),
    ]);
    const firstEvent = firstEvents[0];
    const secondEvent = secondEvents[0];
    expect(firstEvent.action).toMatchObject({ playerId: first?.players[0].id });
    expect(secondEvent.before.players[0].id).toBe(first?.players[0].id);
    upgraded.close();
  });
});
