import Dexie, { type Table } from 'dexie';
import { MAX_MATCH_MEMBERS, MAX_MATCH_TITLE_LENGTH, validateRules } from '../constants/rules';
import type { GameRules, Match, Player, RoundEvent, RoundState, SettlementResult } from '../types/mahjong';
import { calculateSettlement } from '../utils/settlement';

export interface MahjongBackup {
  format: 'mj-tatsuharu-backup';
  version: 2;
  exportedAt: string;
  matches: Match[];
  roundEvents: RoundEvent[];
  settings: Setting[];
  players: RosterPlayer[];
}

export interface MatchShare {
  format: 'nyan-jan-score-match';
  version: 1;
  exportedAt: string;
  match: Match;
  roundEvents: RoundEvent[];
}

export interface RosterPlayer extends Player {
  id: string;
}

export interface LastSetup {
  rules: GameRules;
  players: Player[];
}

interface Setting {
  key: string;
  value: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGameRules(value: unknown): value is GameRules {
  return isRecord(value)
    && (value.playerCount === 3 || value.playerCount === 4)
    && typeof value.initialPoints === 'number'
    && typeof value.returnPoints === 'number'
    && Array.isArray(value.uma)
    && typeof value.hasOka === 'boolean'
    && typeof value.honbaPoints === 'number'
    && typeof value.notenPenaltyTotal === 'number'
    && typeof value.sanmaRule === 'string'
    && typeof value.westExtension === 'boolean'
    && typeof value.westExtensionTarget === 'number'
    && typeof value.hasTobi === 'boolean'
    && typeof value.agariYame === 'boolean'
    && typeof value.tenpaiYame === 'boolean'
    && typeof value.kyotakuSettlement === 'string'
    && typeof value.tieRule === 'string'
    && typeof value.pointRounding === 'string'
    && isRecord(value.chonbo)
    && typeof value.chonbo.type === 'string'
    && typeof value.chonbo.fixedPayment === 'number';
}

function isRoundState(value: unknown, match: Match): value is RoundState {
  return isRecord(value)
    && value.playerCount === match.rules.playerCount
    && Array.isArray(value.players)
    && value.players.length === match.rules.playerCount
    && typeof value.dealerIndex === 'number'
    && Number.isSafeInteger(value.dealerIndex)
    && value.dealerIndex >= 0
    && value.dealerIndex < match.rules.playerCount
    && (value.roundWind === 0 || value.roundWind === 1 || value.roundWind === 2)
    && typeof value.roundNumber === 'number'
    && Number.isSafeInteger(value.roundNumber)
    && value.roundNumber > 0
    && typeof value.honba === 'number'
    && Number.isSafeInteger(value.honba)
    && value.honba >= 0
    && typeof value.kyotaku === 'number'
    && Number.isSafeInteger(value.kyotaku)
    && value.kyotaku >= 0
    && typeof value.ended === 'boolean'
    && (value.declaredRiichiPlayerIds === undefined
      || (Array.isArray(value.declaredRiichiPlayerIds)
        && value.declaredRiichiPlayerIds.every((id) => typeof id === 'string'
          && match.players.some((player) => player.id === id)
          && (value.players as unknown[]).some((player) => isRecord(player) && player.id === id))
        && new Set(value.declaredRiichiPlayerIds).size === value.declaredRiichiPlayerIds.length))
    && value.players.every((player) => isRecord(player)
      && typeof player.id === 'string'
      && typeof player.name === 'string'
      && typeof player.score === 'number'
      && Number.isSafeInteger(player.score)
      && player.score % 100 === 0
      && match.players.some((member) => member.id === player.id))
    && new Set(value.players.map((player) => isRecord(player) ? player.id : undefined)).size === match.rules.playerCount;
}

function isValidHandValue(value: unknown, method: 'RON' | 'TSUMO'): boolean {
  if (!isRecord(value)) return false;
  if (value.kind === 'HAN_FU') {
    if (typeof value.han !== 'number' || !Number.isSafeInteger(value.han) || value.han < 1 || value.han > 4
      || typeof value.fu !== 'number' || ![20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].includes(value.fu)) {
      return false;
    }
    return !((value.fu === 20 || value.fu === 25) && value.han < 2) && !(method === 'RON' && value.fu === 20);
  }
  return value.kind === 'LIMIT'
    && ['MANGAN', 'HANEMAN', 'BAIMAN', 'SANBAIMAN', 'YAKUMAN'].includes(String(value.limit))
    && (value.yakumanMultiplier === undefined
      || (typeof value.yakumanMultiplier === 'number'
        && Number.isSafeInteger(value.yakumanMultiplier)
        && value.yakumanMultiplier > 0));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isRoundAction(value: unknown): boolean {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  if (value.type === 'WIN') {
    if ((value.method !== 'RON' && value.method !== 'TSUMO')
      || !Array.isArray(value.winners) || value.winners.length < 1
      || value.winners.length > (value.method === 'RON' ? 2 : 1)) return false;
    const winnerIds: string[] = [];
    for (const winner of value.winners) {
      if (!isRecord(winner) || typeof winner.playerId !== 'string' || !isValidHandValue(winner.value, value.method)) return false;
      winnerIds.push(winner.playerId);
    }
    if (new Set(winnerIds).size !== winnerIds.length) return false;
    if (value.method === 'RON'
      ? typeof value.loserId !== 'string' || winnerIds.includes(value.loserId)
      : value.loserId !== undefined) return false;
    return value.riichiPlayerIds === undefined
      || (isStringArray(value.riichiPlayerIds) && new Set(value.riichiPlayerIds).size === value.riichiPlayerIds.length);
  }
  if (value.type === 'DRAW') {
    return isStringArray(value.tenpaiPlayerIds)
      && new Set(value.tenpaiPlayerIds).size === value.tenpaiPlayerIds.length
      && (value.dealerMoves === undefined || typeof value.dealerMoves === 'boolean')
      && (value.riichiPlayerIds === undefined
        || (isStringArray(value.riichiPlayerIds) && new Set(value.riichiPlayerIds).size === value.riichiPlayerIds.length));
  }
  if (value.type === 'ABORTIVE_DRAW') {
    return ['KYUUSHU_KYUUHAI', 'FOUR_WINDS', 'FOUR_RIICHI', 'FOUR_KANS', 'TRIPLE_RON'].includes(String(value.reason))
      && (value.triggeringWinnerIds === undefined || isStringArray(value.triggeringWinnerIds))
      && (value.triggeringLoserId === undefined || typeof value.triggeringLoserId === 'string');
  }
  return value.type === 'CHONBO' && typeof value.playerId === 'string';
}

function validateBackup(value: unknown): MahjongBackup {
  if (!isRecord(value) || value.format !== 'mj-tatsuharu-backup'
    || (value.version !== 1 && value.version !== 2)
    || typeof value.exportedAt !== 'string'
    || !Array.isArray(value.matches) || !Array.isArray(value.roundEvents) || !Array.isArray(value.settings)) {
    throw new Error('バックアップ形式またはバージョンが正しくありません。');
  }
  const matches = value.matches as Match[];
  const events = value.roundEvents as RoundEvent[];
  const settings = value.settings as Setting[];
  const matchIds = new Set<string>();
  const halfGameIds = new Set<string>();
  const halfGameMatchIds = new Map<string, string>();
  const matchesById = new Map<string, Match>();
  const eventIds = new Set<string>();
  let activeMatchCount = 0;

  for (const match of matches) {
    if (!isRecord(match) || typeof match.id !== 'string' || !match.id || matchIds.has(match.id)
      || typeof match.title !== 'string' || !match.title.trim()
      || !['IN_PROGRESS', 'FINISHED'].includes(match.status)
      || !Array.isArray(match.players) || !Array.isArray(match.halfGames)) {
      throw new Error('バックアップに不正な対局データがあります。');
    }
    matchIds.add(match.id);
    matchesById.set(match.id, match);
    if (match.status === 'IN_PROGRESS') activeMatchCount += 1;
    if (!isGameRules(match.rules)) throw new Error('バックアップのルール設定がありません。');
    validateRules(match.rules);
    if (match.players.length < match.rules.playerCount || match.players.length > MAX_MATCH_MEMBERS
      || match.players.some((player) => !isRecord(player) || typeof player.id !== 'string' || !player.id
        || typeof player.name !== 'string' || !player.name.trim())
      || new Set(match.players.map((player) => player.id)).size !== match.players.length
      || new Set(match.players.map((player) => player.name.trim())).size !== match.players.length) {
      throw new Error('バックアップのメンバー情報が正しくありません。');
    }
    let activeHalfCount = 0;
    for (const halfGame of match.halfGames) {
      if (!isRecord(halfGame) || typeof halfGame.id !== 'string' || halfGameIds.has(halfGame.id)
        || !Number.isSafeInteger(halfGame.number) || halfGame.number < 1
        || !['IN_PROGRESS', 'SETTLED'].includes(halfGame.status)
        || !isRoundState(halfGame.state, match)) {
        throw new Error('バックアップに不正な半荘データがあります。');
      }
      halfGameIds.add(halfGame.id);
      halfGameMatchIds.set(halfGame.id, match.id);
      if (halfGame.status === 'IN_PROGRESS') activeHalfCount += 1;
      if (halfGame.status === 'SETTLED') {
        if (!isRecord(halfGame.settlement) || !Array.isArray(halfGame.settlement.results)
          || halfGame.settlement.results.length !== match.rules.playerCount
          || halfGame.settlement.results.some((result) => !isRecord(result)
            || typeof result.playerId !== 'string' || typeof result.name !== 'string'
            || !halfGame.state.players.some((player) => player.id === result.playerId)
            || !Number.isSafeInteger(result.finalScore) || !Number.isFinite(result.rank)
            || result.rank < 1 || result.rank > match.rules.playerCount
            || !Number.isFinite(result.scoreDiffPoints) || !Number.isFinite(result.roundingAdjustment)
            || !Number.isFinite(result.okaPoints) || !Number.isFinite(result.umaPoints)
            || !Number.isFinite(result.totalPoints))
          || new Set(halfGame.settlement.results.map((result) => result.playerId)).size !== match.rules.playerCount
          || !Number.isSafeInteger(halfGame.settlement.remainingKyotaku)
          || !Number.isFinite(halfGame.settlement.zeroSumAdjustment)
          || !Number.isFinite(halfGame.settlement.totalPointsBeforeZeroAdjustment)) {
          throw new Error('精算済み半荘に不正な精算結果があります。');
        }
      }
    }
    if (activeHalfCount > 1 || (match.status === 'FINISHED'
      && (activeHalfCount > 0 || match.halfGames.some((halfGame) => halfGame.status !== 'SETTLED')))) {
      throw new Error('バックアップの対局進行状態が正しくありません。');
    }
  }
  if (activeMatchCount > 1) throw new Error('バックアップに進行中の対局が複数あります。');
  for (const event of events) {
    if (!isRecord(event)) throw new Error('バックアップに不正な局イベントがあります。');
    const associatedMatch = typeof event.matchId === 'string' ? matchesById.get(event.matchId) : undefined;
    if (typeof event.id !== 'string' || !event.id || eventIds.has(event.id)
      || typeof event.matchId !== 'string' || !associatedMatch
      || typeof event.halfGameId !== 'string' || !halfGameIds.has(event.halfGameId)
      || halfGameMatchIds.get(event.halfGameId) !== event.matchId
      || typeof event.occurredAt !== 'string'
      || !['WIN', 'DRAW', 'ABORTIVE_DRAW', 'CHONBO', 'MANUAL_CORRECTION', 'UNDO', 'SETTLEMENT'].includes(event.type)
      || !isRoundState(event.before, associatedMatch)
      || !isRoundState(event.after, associatedMatch)
      || typeof event.description !== 'string'
      || !isRecord(event.scoreDeltas)
      || Object.values(event.scoreDeltas).some((delta) => !Number.isSafeInteger(delta))
      || !Number.isSafeInteger(event.honbaDelta) || !Number.isSafeInteger(event.kyotakuDelta)) {
      throw new Error('バックアップに不正な局イベントがあります。');
    }
    if (event.action && (!isRecord(event.action)
      || !isRoundAction(event.action)
      || event.action.type !== event.type)) {
      throw new Error('バックアップの局イベントに不正な操作データがあります。');
    }
    if (event.action) {
      const action = event.action;
      const playerIds = action.type === 'WIN'
        ? [...action.winners.map((winner) => winner.playerId), ...(action.loserId ? [action.loserId] : []), ...(action.riichiPlayerIds ?? [])]
        : action.type === 'DRAW'
          ? [...action.tenpaiPlayerIds, ...(action.riichiPlayerIds ?? [])]
          : action.type === 'CHONBO'
            ? [action.playerId]
            : [...(action.triggeringWinnerIds ?? []), ...(action.triggeringLoserId ? [action.triggeringLoserId] : [])];
      if (playerIds.some((playerId) => !associatedMatch.players.some((player) => player.id === playerId))) {
        throw new Error('バックアップの局イベントに対局外のプレイヤーが含まれています。');
      }
    }
    eventIds.add(event.id);
  }
  if (settings.some((setting) => !isRecord(setting) || typeof setting.key !== 'string' || typeof setting.value !== 'string')
    || new Set(settings.map((setting) => setting.key)).size !== settings.length) {
    throw new Error('バックアップに不正な設定データがあります。');
  }
  const lastSetup = settings.find((setting) => setting.key === 'lastSetup');
  if (lastSetup) {
    let setup: unknown;
    try {
      setup = JSON.parse(lastSetup.value);
    } catch {
      throw new Error('バックアップの前回設定が正しいJSONではありません。');
    }
    if (!isRecord(setup) || !isGameRules(setup.rules) || !Array.isArray(setup.players)) {
      throw new Error('バックアップの前回設定が正しくありません。');
    }
    validateRules(setup.rules);
    if (setup.players.length < setup.rules.playerCount || setup.players.length > MAX_MATCH_MEMBERS
      || setup.players.some((player) => !isRecord(player) || typeof player.id !== 'string' || !player.id
        || typeof player.name !== 'string' || !player.name.trim())
      || new Set(setup.players.map((player) => isRecord(player) ? player.id : undefined)).size !== setup.players.length
      || new Set(setup.players.map((player) => isRecord(player) ? player.name : undefined)).size !== setup.players.length) {
      throw new Error('バックアップの前回設定メンバーが正しくありません。');
    }
  }
  const rosterById = new Map<string, RosterPlayer>();
  const rosterByName = new Map<string, RosterPlayer>();
  const legacyIdsByMatch = new Map<string, Map<string, string>>();
  if (value.version === 2) {
    if (!Array.isArray(value.players)
      || value.players.some((player) => !isRecord(player) || typeof player.id !== 'string' || !player.id
        || typeof player.name !== 'string' || !player.name.trim())
      || new Set(value.players.map((player) => isRecord(player) ? player.id : undefined)).size !== value.players.length
      || new Set(value.players.map((player) => isRecord(player) && typeof player.name === 'string' ? player.name.trim() : undefined)).size !== value.players.length) {
      throw new Error('バックアップのプレイヤー名簿が正しくありません。');
    }
    for (const player of value.players as RosterPlayer[]) {
      rosterById.set(player.id, player);
      rosterByName.set(player.name.trim(), player);
    }
    for (const match of matches) {
      for (const player of match.players) {
        const rosterPlayer = rosterById.get(player.id);
        if (!rosterPlayer) throw new Error('対局メンバーがプレイヤー名簿にありません。');
      }
    }
  } else {
    for (const match of matches) {
      const idMap = new Map<string, string>();
      for (const player of match.players) {
        const name = player.name.trim();
        const existing = rosterByName.get(name);
        const entry = existing ?? { id: player.id, name };
        rosterById.set(entry.id, entry);
        rosterByName.set(name, entry);
        idMap.set(player.id, entry.id);
      }
      legacyIdsByMatch.set(match.id, idMap);
    }
    const savedSetup = settings.find((setting) => setting.key === 'lastSetup');
    if (savedSetup) {
      const setup = JSON.parse(savedSetup.value) as LastSetup;
      for (const player of setup.players) {
        const name = player.name.trim();
        if (rosterByName.has(name)) continue;
        const entry = { id: player.id, name };
        rosterById.set(entry.id, entry);
        rosterByName.set(name, entry);
      }
    }
  }

  const players = [...rosterById.values()];
  let normalizedMatches = matches;
  let normalizedEvents = events;
  let normalizedSettings = settings;
  if (value.version === 1) {
    const remapState = (matchId: string, state: RoundState): RoundState => {
      const ids = legacyIdsByMatch.get(matchId);
      return {
        ...state,
        players: state.players.map((player) => ({ ...player, id: ids?.get(player.id) ?? player.id })),
        ...(state.declaredRiichiPlayerIds && { declaredRiichiPlayerIds: state.declaredRiichiPlayerIds.map((id) => ids?.get(id) ?? id) }),
      };
    };
    normalizedMatches = matches.map((match) => {
      const ids = legacyIdsByMatch.get(match.id)!;
      return {
        ...match,
        players: match.players.map((player) => ({ ...player, id: ids.get(player.id) ?? player.id })),
        halfGames: match.halfGames.map((halfGame) => ({
          ...halfGame,
          state: remapState(match.id, halfGame.state),
          settlement: halfGame.settlement && {
            ...halfGame.settlement,
            results: halfGame.settlement.results.map((result) => ({
              ...result,
              playerId: ids.get(result.playerId) ?? result.playerId,
            })),
          },
        })),
      };
    });
    normalizedEvents = events.map((event) => {
      const ids = legacyIdsByMatch.get(event.matchId);
      if (!ids) return event;
      const mapId = (id: string) => ids.get(id) ?? id;
      let action = event.action;
      if (action?.type === 'WIN') {
        action = {
          ...action,
          winners: action.winners.map((winner) => ({ ...winner, playerId: mapId(winner.playerId) })),
          loserId: action.loserId ? mapId(action.loserId) : undefined,
          riichiPlayerIds: action.riichiPlayerIds?.map(mapId),
        };
      } else if (action?.type === 'DRAW') {
        action = {
          ...action,
          tenpaiPlayerIds: action.tenpaiPlayerIds.map(mapId),
          riichiPlayerIds: action.riichiPlayerIds?.map(mapId),
        };
      } else if (action?.type === 'CHONBO') action = { ...action, playerId: mapId(action.playerId) };
      else if (action?.type === 'ABORTIVE_DRAW') {
        action = {
          ...action,
          triggeringWinnerIds: action.triggeringWinnerIds?.map(mapId),
          triggeringLoserId: action.triggeringLoserId ? mapId(action.triggeringLoserId) : undefined,
        };
      }
      return {
        ...event,
        before: remapState(event.matchId, event.before),
        after: remapState(event.matchId, event.after),
        action,
        scoreDeltas: Object.fromEntries(Object.entries(event.scoreDeltas).map(([id, delta]) => [mapId(id), delta])),
      };
    });
    normalizedSettings = settings.map((setting) => {
      if (setting.key !== 'lastSetup') return setting;
      const setup = JSON.parse(setting.value) as LastSetup;
      return {
        ...setting,
        value: JSON.stringify({
          ...setup,
          players: setup.players.map((player) => {
            const rosterPlayer = rosterByName.get(player.name.trim());
            return rosterPlayer ? { ...player, id: rosterPlayer.id, name: rosterPlayer.name } : player;
          }),
        }),
      };
    });
  }
  const settingsWithRoster = normalizedSettings.filter((setting) => setting.key !== 'playerRoster');
  settingsWithRoster.push({ key: 'playerRoster', value: JSON.stringify(players) });
  return {
    format: 'mj-tatsuharu-backup',
    version: 2,
    exportedAt: value.exportedAt,
    matches: normalizedMatches,
    roundEvents: normalizedEvents,
    settings: settingsWithRoster,
    players,
  };
}

export class MahjongDatabase extends Dexie {
  settings!: Table<Setting, string>;
  matches!: Table<Match, string>;
  roundEvents!: Table<RoundEvent, string>;

  constructor(name = 'mj-tatsuharu') {
    super(name);
    this.version(1).stores({ settings: 'key' });
    this.version(2).stores({
      settings: 'key',
      matches: 'id, status, updatedAt, createdAt, title',
      roundEvents: 'id, matchId, occurredAt, type',
    });
    this.version(3).stores({
      settings: 'key',
      matches: 'id, status, updatedAt, createdAt, title',
      roundEvents: 'id, matchId, halfGameId, occurredAt, type, [matchId+halfGameId+occurredAt]',
    }).upgrade(async (transaction) => {
      const matches = transaction.table('matches');
      const records = await matches.toArray() as (Match & { rounds?: RoundState[] })[];
      const legacyHalfGameIds = new Map<string, string>();
      for (const match of records) {
        if (match.halfGames) continue;
        const halfGames = (match.rounds ?? []).map((state, index) => {
          const id = `${match.id}-half-${index + 1}`;
          if (index === 0) legacyHalfGameIds.set(match.id, id);
          return {
            id,
            number: index + 1,
            startedAt: match.createdAt,
            status: 'IN_PROGRESS' as const,
            state,
          };
        });
        await matches.put({ ...match, halfGames } as Match);
      }
      const events = transaction.table('roundEvents');
      const legacyEvents = await events.toArray() as (RoundEvent & { halfGameId?: string })[];
      for (const event of legacyEvents) {
        if (!event.halfGameId) {
          await events.put({
            ...event,
            halfGameId: legacyHalfGameIds.get(event.matchId) ?? `${event.matchId}-half-1`,
          });
        }
      }
    });
    this.version(4).stores({
      settings: 'key',
      matches: 'id, status, updatedAt, createdAt, title',
      roundEvents: 'id, matchId, halfGameId, occurredAt, type, [matchId+halfGameId+occurredAt]',
    }).upgrade(async (transaction) => {
      const matchesTable = transaction.table('matches');
      const matches = await matchesTable.toArray() as Match[];
      const canonicalByName = new Map<string, string>();
      const remapByMatch = new Map<string, Map<string, string>>();
      const roster = new Map<string, RosterPlayer>();
      for (const match of matches) {
        const ids = new Map<string, string>();
        for (const player of match.players) {
          const name = player.name.trim();
          const id = canonicalByName.get(name) ?? player.id;
          canonicalByName.set(name, id);
          ids.set(player.id, id);
          roster.set(id, { id, name });
        }
        remapByMatch.set(match.id, ids);
        const rekeyPlayer = <T extends Player>(player: T): T => ({
          ...player,
          id: ids.get(player.id) ?? player.id,
        });
        await matchesTable.put({
          ...match,
          players: match.players.map(rekeyPlayer),
          halfGames: match.halfGames.map((halfGame) => ({
            ...halfGame,
            state: {
              ...halfGame.state,
              players: halfGame.state.players.map(rekeyPlayer),
              ...(halfGame.state.declaredRiichiPlayerIds && {
                declaredRiichiPlayerIds: halfGame.state.declaredRiichiPlayerIds.map((id) => ids.get(id) ?? id),
              }),
            },
            settlement: halfGame.settlement && {
              ...halfGame.settlement,
              results: halfGame.settlement.results.map((result) => ({
                ...result,
                playerId: ids.get(result.playerId) ?? result.playerId,
              })),
            },
          })),
        });
      }
      const eventsTable = transaction.table('roundEvents');
      const events = await eventsTable.toArray() as RoundEvent[];
      for (const event of events) {
        const ids = remapByMatch.get(event.matchId);
        if (!ids) continue;
        const rekeyState = (state: RoundState): RoundState => ({
          ...state,
          players: state.players.map((player) => ({ ...player, id: ids.get(player.id) ?? player.id })),
          ...(state.declaredRiichiPlayerIds && { declaredRiichiPlayerIds: state.declaredRiichiPlayerIds.map((id) => ids.get(id) ?? id) }),
        });
        const action = event.action;
        let rekeyedAction = action;
        if (action?.type === 'WIN') {
          rekeyedAction = {
            ...action,
            winners: action.winners.map((winner) => ({ ...winner, playerId: ids.get(winner.playerId) ?? winner.playerId })),
            loserId: action.loserId ? ids.get(action.loserId) ?? action.loserId : undefined,
            riichiPlayerIds: action.riichiPlayerIds?.map((id) => ids.get(id) ?? id),
          };
        } else if (action?.type === 'DRAW') {
          rekeyedAction = {
            ...action,
            tenpaiPlayerIds: action.tenpaiPlayerIds.map((id) => ids.get(id) ?? id),
            riichiPlayerIds: action.riichiPlayerIds?.map((id) => ids.get(id) ?? id),
          };
        } else if (action?.type === 'CHONBO') {
          rekeyedAction = { ...action, playerId: ids.get(action.playerId) ?? action.playerId };
        } else if (action?.type === 'ABORTIVE_DRAW') {
          rekeyedAction = {
            ...action,
            triggeringWinnerIds: action.triggeringWinnerIds?.map((id) => ids.get(id) ?? id),
            triggeringLoserId: action.triggeringLoserId ? ids.get(action.triggeringLoserId) ?? action.triggeringLoserId : undefined,
          };
        }
        await eventsTable.put({
          ...event,
          before: rekeyState(event.before),
          after: rekeyState(event.after),
          scoreDeltas: Object.fromEntries(Object.entries(event.scoreDeltas).map(([id, delta]) => [ids.get(id) ?? id, delta])),
          action: rekeyedAction,
        });
      }
      const settings = transaction.table('settings');
      const lastSetupSetting = await settings.get('lastSetup') as Setting | undefined;
      if (lastSetupSetting) {
        const lastSetup = JSON.parse(lastSetupSetting.value) as LastSetup;
        for (const player of lastSetup.players) {
          const name = player.name.trim();
          const id = canonicalByName.get(name) ?? player.id;
          canonicalByName.set(name, id);
          roster.set(id, { id, name });
        }
        const players = lastSetup.players.map((player) => {
          const canonical = roster.get(canonicalByName.get(player.name.trim()) ?? player.id);
          return canonical ? { ...player, id: canonical.id, name: canonical.name } : player;
        });
        await settings.put({ ...lastSetupSetting, value: JSON.stringify({ ...lastSetup, players }) });
      }
      await settings.put({ key: 'playerRoster', value: JSON.stringify([...roster.values()]) });
    });
  }

  async loadLocalMemo(): Promise<string> {
    const setting = await this.settings.get('localMemo');
    return setting?.value ?? '';
  }

  async saveLocalMemo(value: string): Promise<void> {
    await this.settings.put({ key: 'localMemo', value });
  }

  async saveMatch(match: Match): Promise<void> {
    await this.matches.put(match);
  }

  async getMatch(id: string): Promise<Match | undefined> {
    return this.matches.get(id);
  }

  async getActiveMatches(): Promise<Match[]> {
    return this.matches.where('status').equals('IN_PROGRESS').sortBy('updatedAt');
  }

  async getMatches(): Promise<Match[]> {
    return this.matches.orderBy('updatedAt').reverse().toArray();
  }

  async exportBackup(): Promise<MahjongBackup> {
    const [matches, roundEvents, settings, players] = await Promise.all([
      this.matches.toArray(),
      this.roundEvents.toArray(),
      this.settings.toArray(),
      this.getPlayerRoster(),
    ]);
    return { format: 'mj-tatsuharu-backup', version: 2, exportedAt: new Date().toISOString(), matches, roundEvents, settings, players };
  }

  async exportMatch(matchId: string): Promise<MatchShare> {
    return this.transaction('r', this.matches, this.roundEvents, async () => {
      const match = await this.matches.get(matchId);
      if (!match) throw new Error('共有する対局が見つかりません。');
      const roundEvents = await this.roundEvents.where('matchId').equals(matchId).toArray();
      return {
        format: 'nyan-jan-score-match',
        version: 1,
        exportedAt: new Date().toISOString(),
        match,
        roundEvents,
      };
    });
  }

  async importMatch(input: unknown): Promise<void> {
    if (!isRecord(input) || input.format !== 'nyan-jan-score-match' || input.version !== 1
      || typeof input.exportedAt !== 'string' || !isRecord(input.match)
      || !Array.isArray(input.match.players) || !Array.isArray(input.roundEvents)) {
      throw new Error('対局共有データの形式またはバージョンが正しくありません。');
    }
    const backup = validateBackup({
      format: 'mj-tatsuharu-backup',
      version: 2,
      exportedAt: input.exportedAt,
      matches: [input.match],
      roundEvents: input.roundEvents,
      settings: [],
      players: input.match.players,
    });
    await this.importBackup(backup);
  }

  async importBackup(input: unknown): Promise<void> {
    const backup = validateBackup(input);
    await this.transaction('rw', this.matches, this.roundEvents, this.settings, async () => {
      await this.matches.clear();
      await this.roundEvents.clear();
      await this.settings.clear();
      await this.matches.bulkPut(backup.matches);
      await this.roundEvents.bulkPut(backup.roundEvents);
      await this.settings.bulkPut(backup.settings);
    });
  }

  async getLastSetup(): Promise<LastSetup | undefined> {
    const setting = await this.settings.get('lastSetup');
    if (!setting) return undefined;
    try {
      return JSON.parse(setting.value) as LastSetup;
    } catch (error) {
      console.error('Unable to read the last game setup.', error);
      throw new Error('前回の対局設定を読み込めませんでした。設定データを確認してください。');
    }
  }

  async getPlayerRoster(): Promise<RosterPlayer[]> {
    const setting = await this.settings.get('playerRoster');
    if (!setting) return [];
    try {
      const value: unknown = JSON.parse(setting.value);
      if (!Array.isArray(value) || value.some((player) => !isRecord(player)
        || typeof player.id !== 'string' || !player.id
        || typeof player.name !== 'string' || !player.name.trim())
        || new Set(value.map((player) => (player as RosterPlayer).id)).size !== value.length
        || new Set(value.map((player) => (player as RosterPlayer).name.trim())).size !== value.length) {
        throw new Error('名簿の形式が正しくありません。');
      }
      return value as RosterPlayer[];
    } catch (error) {
      console.error('Unable to read the player roster.', error);
      throw new Error('プレイヤー名簿を読み込めませんでした。データを確認してください。');
    }
  }

  async createMatch(match: Match): Promise<void> {
    validateRules(match.rules);
    if (!match.title.trim() || match.title.length > MAX_MATCH_TITLE_LENGTH) {
      throw new Error(`Match title must contain 1-${MAX_MATCH_TITLE_LENGTH} characters.`);
    }
    if (match.players.length < match.rules.playerCount || match.players.length > MAX_MATCH_MEMBERS
      || match.players.some((player) => !player.id || !player.name.trim() || player.name.length > MAX_MATCH_TITLE_LENGTH)
      || new Set(match.players.map((player) => player.id)).size !== match.players.length
      || new Set(match.players.map((player) => player.name.trim())).size !== match.players.length) {
      throw new Error('Match players must have unique IDs and names for the selected player count.');
    }
    await this.transaction('rw', this.matches, this.settings, async () => {
      const activeCount = await this.matches.where('status').equals('IN_PROGRESS').count();
      if (activeCount > 0) throw new Error('進行中の対局を完了または破棄してから開始してください。');
      if (match.status !== 'IN_PROGRESS' || match.halfGames.length !== 1) {
        throw new Error('新しい対局は進行中の半荘1件で開始してください。');
      }
      const state = match.halfGames[0].state;
      if (state.playerCount !== match.rules.playerCount
        || state.players.length !== match.rules.playerCount
        || !Number.isSafeInteger(state.dealerIndex)
        || state.dealerIndex < 0
        || state.dealerIndex >= state.players.length
        || state.roundWind !== 0
        || state.roundNumber !== 1
        || state.honba !== 0
        || state.kyotaku !== 0
        || state.ended
        || (state.declaredRiichiPlayerIds?.length ?? 0) > 0
        || new Set(state.players.map((player) => player.id)).size !== state.players.length
        || state.players.some((player) => (
          !match.players.some((member) => player.id === member.id && player.name === member.name)
          || player.score !== match.rules.initialPoints
        ))) {
        throw new Error('半荘の初期状態が対局設定と一致しません。席・起家・持ち点を確認してください。');
      }
      await this.matches.add(match);
      const existingRoster = await this.getPlayerRoster();
      const updatedRoster = new Map(existingRoster.map((player) => [player.id, player]));
      for (const player of match.players) {
        const nameOwner = existingRoster.find((candidate) => candidate.name.trim() === player.name.trim()
          && candidate.id !== player.id);
        if (nameOwner) throw new Error(`「${player.name}」は既存名簿のプレイヤーです。名簿から選択してください。`);
        updatedRoster.set(player.id, { id: player.id, name: player.name.trim() });
      }
      await this.settings.put({ key: 'playerRoster', value: JSON.stringify([...updatedRoster.values()]) });
      await this.settings.put({
        key: 'lastSetup',
        value: JSON.stringify({ rules: match.rules, players: match.players }),
      });
    });
  }

  async getMatchEvents(matchId: string, halfGameId?: string): Promise<RoundEvent[]> {
    if (halfGameId) {
      return this.roundEvents
        .where('[matchId+halfGameId+occurredAt]')
        .between([matchId, halfGameId, Dexie.minKey], [matchId, halfGameId, Dexie.maxKey])
        .toArray();
    }
    return this.roundEvents.where('matchId').equals(matchId).sortBy('occurredAt');
  }

  async commitRound(
    matchId: string,
    halfGameId: string,
    state: RoundState,
    event: RoundEvent,
    updatedAt = new Date().toISOString(),
  ): Promise<void> {
    await this.transaction('rw', this.matches, this.roundEvents, async () => {
      const match = await this.matches.get(matchId);
      if (!match) throw new Error(`Match not found: ${matchId}`);
      if (match.status !== 'IN_PROGRESS') throw new Error('Finished matches cannot be changed.');
      const halfGame = match.halfGames.find((candidate) => candidate.id === halfGameId);
      if (!halfGame) throw new Error(`Half-game not found: ${halfGameId}`);
      if (halfGame.status !== 'IN_PROGRESS') throw new Error('Settled half-games cannot be changed.');
      if (event.halfGameId !== halfGameId) throw new Error('Round event belongs to a different half-game.');
      if (event.matchId !== matchId) throw new Error('Round event belongs to a different match.');
      if (!event.id) throw new Error('Round event ID is required.');
      if (JSON.stringify(event.before) !== JSON.stringify(halfGame.state)) {
        throw new Error('The saved round changed before this event was committed.');
      }
      if (JSON.stringify(event.after) !== JSON.stringify(state)) {
        throw new Error('Round event result does not match the state being saved.');
      }
      const updatedMatch: Match = {
        ...match,
        updatedAt,
        halfGames: match.halfGames.map((candidate) => candidate.id === halfGameId
          ? { ...candidate, state: structuredClone(state) }
          : candidate),
      };
      await this.matches.put(updatedMatch);
      await this.roundEvents.put(event);
    });
  }

  async deleteMatch(id: string): Promise<void> {
    await this.transaction('rw', this.matches, this.roundEvents, async () => {
      await this.roundEvents.where('matchId').equals(id).delete();
      await this.matches.delete(id);
    });
  }

  async settleHalfGame(
    matchId: string,
    halfGameId: string,
    remainingKyotaku: number,
    updatedAt = new Date().toISOString(),
  ): Promise<SettlementResult> {
    return this.transaction('rw', this.matches, this.roundEvents, async () => {
      const match = await this.matches.get(matchId);
      if (!match || match.status !== 'IN_PROGRESS') throw new Error('進行中の対局が見つかりません。');
      const halfGame = match.halfGames.find((candidate) => candidate.id === halfGameId);
      if (!halfGame || halfGame.status !== 'IN_PROGRESS') throw new Error('精算できる半荘が見つかりません。');
      if (!Number.isSafeInteger(remainingKyotaku) || remainingKyotaku < 0) throw new Error('供託本数が正しくありません。');
      const lastEvent = await this.roundEvents
        .where('[matchId+halfGameId+occurredAt]')
        .between([matchId, halfGameId, Dexie.minKey], [matchId, halfGameId, Dexie.maxKey])
        .last();
      const occurredAt = new Date(Math.max(Date.parse(updatedAt), lastEvent ? Date.parse(lastEvent.occurredAt) + 1 : 0)).toISOString();
      const settlement = calculateSettlement({ ...halfGame.state, kyotaku: remainingKyotaku }, match.rules);
      const finalState: RoundState = {
        ...halfGame.state,
        kyotaku: 0,
        players: halfGame.state.players.map((player) => ({
          ...player,
          score: settlement.results.find((result) => result.playerId === player.id)!.finalScore,
        })),
      };
      const event: RoundEvent = {
        id: crypto.randomUUID(),
        matchId,
        halfGameId,
        occurredAt,
        type: 'SETTLEMENT',
        before: structuredClone(halfGame.state),
        after: structuredClone(finalState),
        scoreDeltas: Object.fromEntries(finalState.players.map((player) => [
          player.id,
          player.score - halfGame.state.players.find((before) => before.id === player.id)!.score,
        ])),
        honbaDelta: finalState.honba - halfGame.state.honba,
        kyotakuDelta: finalState.kyotaku - halfGame.state.kyotaku,
        description: `第${halfGame.number}半荘の精算確定（供託${remainingKyotaku}本）`,
      };
      await this.matches.put({
        ...match,
        updatedAt,
        halfGames: match.halfGames.map((candidate) => candidate.id === halfGameId
          ? { ...candidate, state: finalState, status: 'SETTLED', settlement }
          : candidate),
      });
      await this.roundEvents.put(event);
      return settlement;
    });
  }

  async startNextHalf(
    matchId: string,
    previousHalfGameId: string,
    playerOrder: string[],
    dealerPlayerId: string,
    updatedAt = new Date().toISOString(),
  ): Promise<string> {
    return this.transaction('rw', this.matches, async () => {
      const match = await this.matches.get(matchId);
      if (!match || match.status !== 'IN_PROGRESS') throw new Error('進行中の対局が見つかりません。');
      const previous = match.halfGames.find((candidate) => candidate.id === previousHalfGameId);
      if (!previous || previous.status !== 'SETTLED') throw new Error('前の半荘が精算されていません。');
      if (match.halfGames.some((halfGame) => halfGame.status === 'IN_PROGRESS')) throw new Error('進行中の半荘があります。');
      if (playerOrder.length !== match.rules.playerCount || new Set(playerOrder).size !== playerOrder.length
        || playerOrder.some((playerId) => !match.players.some((player) => player.id === playerId))
        || !playerOrder.includes(dealerPlayerId)) {
        throw new Error('席順または起家の指定が正しくありません。');
      }
      const players = playerOrder.map((playerId) => {
        const player = match.players.find((candidate) => candidate.id === playerId)!;
        return { ...player, score: match.rules.initialPoints };
      });
      const halfGameId = crypto.randomUUID();
      const nextHalf = {
        id: halfGameId,
        number: Math.max(...match.halfGames.map((halfGame) => halfGame.number)) + 1,
        startedAt: updatedAt,
        status: 'IN_PROGRESS' as const,
        state: {
          playerCount: match.rules.playerCount,
          players,
          dealerIndex: playerOrder.indexOf(dealerPlayerId),
          roundWind: 0 as const,
          roundNumber: 1,
          honba: 0,
          kyotaku: 0,
          ended: false,
        },
      };
      await this.matches.put({ ...match, updatedAt, halfGames: [...match.halfGames, nextHalf] });
      return halfGameId;
    });
  }

  async finishMatch(matchId: string, updatedAt = new Date().toISOString()): Promise<void> {
    await this.transaction('rw', this.matches, this.roundEvents, async () => {
      const match = await this.matches.get(matchId);
      if (!match || match.status !== 'IN_PROGRESS') throw new Error('終了できる進行中の対局が見つかりません。');
      if (match.halfGames.length === 0 || match.halfGames.some((halfGame) => halfGame.status !== 'SETTLED')) {
        throw new Error('すべての半荘を精算してから対局を終了してください。');
      }
      await this.matches.put({ ...match, status: 'FINISHED', updatedAt });
    });
  }

  async finishAtCurrentPoints(
    matchId: string,
    halfGameId: string,
    remainingKyotaku?: number,
    updatedAt = new Date().toISOString(),
  ): Promise<SettlementResult> {
    return this.transaction('rw', this.matches, this.roundEvents, async () => {
      const match = await this.matches.get(matchId);
      if (!match) throw new Error(`Match not found: ${matchId}`);
      if (match.status !== 'IN_PROGRESS') throw new Error('Match is already finished.');
      const halfGame = match.halfGames.find((candidate) => candidate.id === halfGameId);
      if (!halfGame || halfGame.status !== 'IN_PROGRESS') throw new Error('Active half-game not found.');
      const kyotaku = remainingKyotaku ?? halfGame.state.kyotaku;
      if (!Number.isSafeInteger(kyotaku) || kyotaku < 0) throw new Error('Invalid remaining kyotaku.');
      const lastEvent = await this.roundEvents
        .where('[matchId+halfGameId+occurredAt]')
        .between([matchId, halfGameId, Dexie.minKey], [matchId, halfGameId, Dexie.maxKey])
        .last();
      const occurredAt = new Date(Math.max(Date.parse(updatedAt), lastEvent ? Date.parse(lastEvent.occurredAt) + 1 : 0)).toISOString();
      const settlement = calculateSettlement({ ...halfGame.state, kyotaku }, match.rules);
      const finalState: RoundState = {
        ...halfGame.state,
        kyotaku: 0,
        players: halfGame.state.players.map((player) => ({
          ...player,
          score: settlement.results.find((result) => result.playerId === player.id)!.finalScore,
        })),
      };
      await this.matches.put({
        ...match,
        status: 'FINISHED',
        updatedAt,
        halfGames: match.halfGames.map((candidate) => candidate.id === halfGameId
          ? { ...candidate, state: finalState, status: 'SETTLED', settlement }
          : candidate),
      });
      await this.roundEvents.put({
        id: crypto.randomUUID(),
        matchId,
        halfGameId,
        occurredAt,
        type: 'SETTLEMENT',
        before: structuredClone(halfGame.state),
        after: structuredClone(finalState),
        scoreDeltas: Object.fromEntries(finalState.players.map((player) => [
          player.id,
          player.score - halfGame.state.players.find((before) => before.id === player.id)!.score,
        ])),
        honbaDelta: finalState.honba - halfGame.state.honba,
        kyotakuDelta: finalState.kyotaku - halfGame.state.kyotaku,
        description: `第${halfGame.number}半荘の精算確定（供託${kyotaku}本）`,
      });
      return settlement;
    });
  }
}

export const db = new MahjongDatabase();
