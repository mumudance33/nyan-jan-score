// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { Match, RoundAction, RoundEvent, RoundState } from '../types/mahjong';
import { applyRoundAction, cancelRiichi, declareRiichi, undoRoundProgress } from '../utils/mahjongEngine';
import * as diceUtils from '../utils/dice';
import MahjongTable from './MahjongTable';

const players = ['A', 'B', 'C', 'D'].map((name) => ({ id: name, name, score: 25_000 }));
const state: RoundState = {
  playerCount: 4, players, dealerIndex: 0, roundWind: 0, roundNumber: 1,
  honba: 1, kyotaku: 1, ended: false,
};
const match: Match = {
  id: 'm', title: '対局', status: 'IN_PROGRESS', createdAt: '', updatedAt: '',
  rules: getDefaultRules(4), players,
  halfGames: [{ id: 'h', number: 1, startedAt: '', status: 'IN_PROGRESS', state }],
};

let container: HTMLDivElement;
let root: Root;
let onAction: ReturnType<typeof vi.fn<(action: RoundAction) => Promise<void>>>;
let onCorrection: ReturnType<typeof vi.fn>;

function button(text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === text && !item.closest('[hidden]'));
  if (!found) throw new Error(`Button not found: ${text}`);
  return found;
}

function seatButton(player: string, text: string): HTMLButtonElement {
  const seat = [...container.querySelectorAll('.center-seat')].find((item) => item.querySelector('.center-player-name')?.textContent?.replace(/^親 /, '') === player);
  const found = [...(seat?.querySelectorAll('button') ?? [])].find((item) => item.textContent?.trim() === text);
  if (!found) throw new Error(`Seat button not found: ${player} ${text}`);
  return found;
}

function input(label: string): HTMLInputElement {
  const found = [...container.querySelectorAll('label')].find((item) => item.textContent?.trim() === label)?.querySelector('input');
  if (!found) throw new Error(`Input not found: ${label}`);
  return found;
}

async function click(element: HTMLElement) {
  await act(async () => { element.click(); });
}

async function renderTable(events: RoundEvent[] = [], tableMatch: Match = match) {
  await act(async () => {
    root.render(<MahjongTable match={tableMatch} halfGameId="h" events={events} onBack={() => {}}
      onAction={onAction} onCorrection={onCorrection} onRiichi={async () => {}}
      onUndo={async () => {}} onResume={async () => {}}
      onSettle={async () => {}} busy={false} />);
  });
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  onAction = vi.fn(async () => {});
  onCorrection = vi.fn(async () => {});
  await renderTable();
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.unstubAllGlobals();
});

describe('卓中央の局入力', () => {
  it('各席にトップとの差と次位との差を表示し、同点時は親からの席順を使う', async () => {
    const scores = [30_000, 20_000, 30_000, 25_000];
    const scored: Match = {
      ...match,
      halfGames: [{ ...match.halfGames[0], state: {
        ...state, dealerIndex: 2, players: players.map((player, index) => ({ ...player, score: scores[index] })),
      } }],
    };
    await renderTable([], scored);
    const differences = [...container.querySelectorAll('.center-score-differences')].map((element) => element.textContent);
    expect(differences).toEqual([
      'トップ差 0次位差 0',
      'トップ差 10,000次位差 5,000',
      'トップ差 0',
      'トップ差 5,000次位差 5,000',
    ]);
    for (const seat of container.querySelectorAll('.center-seat')) {
      const scoreRow = seat.querySelector('.center-score-row');
      expect([...scoreRow!.children].map((element) => element.className)).toEqual(['center-dealer-slot', 'center-score', 'center-rank-slot']);
      expect(seat.querySelector('.center-seat-heading .center-player-name')).not.toBeNull();
      expect(seat.querySelector('.center-seat-heading .center-score-differences')).not.toBeNull();
      expect([...seat.querySelectorAll('.center-player-actions button')].map((element) => element.textContent)).toEqual(['リーチ', 'ツモ', 'ロン']);
      for (const action of seat.querySelectorAll('.center-player-actions button')) {
        expect(action.querySelector('.seat-setup-fitted-text')?.textContent).toBe(action.textContent);
      }
      expect(seat.querySelector('.center-seat-heading')?.textContent).not.toMatch(/[東南西北]/);
    }
    expect(container.querySelector('.center-seat-top .center-seat-heading')?.textContent).toContain('親');
    expect([...container.querySelectorAll('.center-rank')].map((element) => element.textContent)).toEqual(['2位', '4位', '3位']);
    expect(container.querySelectorAll('.center-top-badge')).toHaveLength(1);
    expect(container.querySelector('.center-seat-top .center-top-badge')?.textContent).toBe('TOP');
    expect(container.querySelector('.center-seat-top .center-rank')).toBeNull();
    expect(container.querySelector('.center-draw-button')?.textContent).toBe('流局');
    scored.halfGames[0].state = {
      ...scored.halfGames[0].state,
      players: scored.halfGames[0].state.players.map((player) => player.id === 'B' ? { ...player, score: 35_000 } : player),
    };
    await renderTable([], { ...scored, halfGames: [...scored.halfGames] });
    expect(container.querySelector('.center-seat-right .center-score-differences')?.textContent).toBe('トップ差 0');
    expect(container.querySelector('.center-seat-top .center-score-differences')?.textContent).toBe('トップ差 5,000次位差 5,000');
    expect([...container.querySelectorAll('.center-rank')].map((element) => element.textContent)).toEqual(['3位', '2位', '4位']);
    expect(container.querySelectorAll('.center-top-badge')).toHaveLength(1);
    expect(container.querySelector('.center-seat-right .center-top-badge')?.textContent).toBe('TOP');
    expect(container.querySelector('.center-seat-right .center-rank')).toBeNull();
  });

  it('起家は局の進行や親の修正後も半荘開始時のプレーヤーに表示する', async () => {
    const meta = { id: 'win', matchId: 'm', halfGameId: 'h', occurredAt: '2026-01-01T00:00:00Z' };
    const initialState = { ...state, dealerIndex: 2 };
    const result = applyRoundAction(initialState, match.rules, { type: 'DRAW', tenpaiPlayerIds: [] }, meta);
    const progressed: Match = { ...match, halfGames: [{ ...match.halfGames[0], state: { ...result.state, dealerIndex: 1 } }] };
    await renderTable([result.event], progressed);
    expect(container.querySelectorAll('.center-initial-dealer')).toHaveLength(1);
    expect(container.querySelector('.center-seat-top .center-initial-dealer')?.textContent).toBe('起家');
    expect(container.querySelector('.center-seat-right .center-seat-heading')?.textContent).toContain('親');

    await renderTable([], { ...match, halfGames: [{ ...match.halfGames[0], state: initialState }] });
    expect(container.querySelector('.center-seat-top .center-initial-dealer')?.textContent).toBe('起家');
  });

  it('3人麻雀でも各席の点差を表示する', async () => {
    const threePlayers = players.slice(0, 3).map((player, index) => ({ ...player, score: [35_000, 30_000, 40_000][index] }));
    const threePlayerMatch: Match = {
      ...match,
      rules: getDefaultRules(3),
      players: threePlayers,
      halfGames: [{ ...match.halfGames[0], state: { ...state, playerCount: 3, players: threePlayers } }],
    };
    await renderTable([], threePlayerMatch);
    expect([...container.querySelectorAll('.center-score-differences')].map((element) => element.textContent)).toEqual([
      'トップ差 5,000次位差 5,000',
      'トップ差 10,000次位差 5,000',
      'トップ差 0',
    ]);
    expect(container.querySelectorAll('.center-top-badge')).toHaveLength(1);
    expect(container.querySelector('.center-seat-left .center-top-badge')?.textContent).toBe('TOP');
  });

  it('正面・向かいの和了画面だけ満貫、跳満、倍満を拡大対象にする', async () => {
    for (const [player, horizontal] of [['A', true], ['C', true], ['B', false], ['D', false]] as const) {
      await click(seatButton(player, 'ツモ'));
      const dialog = container.querySelector('[role="dialog"]')!;
      expect(dialog.getAttribute('aria-label')).toBe('ツモを入力');
      expect(dialog.textContent).toContain(`アガリ者：${player}`);
      expect(dialog.classList.contains('win-dialog-center-horizontal')).toBe(horizontal);
      expect([...dialog.querySelectorAll('.win-limit-wide')].map((element) => element.textContent)).toEqual(['満貫', '跳満', '倍満']);
      expect(dialog.querySelector('.win-dialog-header')).toBeNull();
      expect(Boolean(dialog.querySelector('.win-limit-heading .win-actions'))).toBe(horizontal);
      await click(button('キャンセル'));
    }
  });

  it('各席のロン・ツモから選択画面を挟まず、押した人の入力画面を開く', async () => {
    for (const [player, rotation] of [['A', 0], ['B', 270], ['C', 180], ['D', 90]] as const) {
      for (const method of ['ロン', 'ツモ'] as const) {
        await click(seatButton(player, method));
        const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
        expect(dialog.getAttribute('aria-label')).toBe(`${method}を入力`);
        expect(dialog.textContent).toContain(`アガリ者：${player}`);
        expect(dialog.textContent?.includes('放銃者')).toBe(method === 'ロン');
        expect(dialog.style.transform).toBe(rotation ? `translate(-50%, -50%) rotate(${rotation}deg)` : '');
        await click(button('キャンセル'));
      }
    }
  });

  it('対局終了時は各席の操作ボタンを無効にする', async () => {
    const ended: Match = { ...match, halfGames: [{ ...match.halfGames[0], state: { ...state, ended: true } }] };
    await renderTable([], ended);
    for (const action of container.querySelectorAll<HTMLButtonElement>('.center-player-actions button')) {
      expect(action.disabled).toBe(true);
    }
  });

  it('正面の点数選択後も操作ボタンを満貫以上の見出しに表示する', async () => {
    await click(seatButton('A', 'ツモ'));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="A 3翻40符 2,600オール"]')!);
    const heading = container.querySelector('.win-limit-heading')!;
    expect(heading.textContent).toContain('満貫以上');
    expect(heading.querySelector('.win-actions')?.textContent).toContain('次へ');
    expect(button('次へ').disabled).toBe(false);
    expect(button('次へ').classList.contains('win-next-button')).toBe(true);
    expect(container.textContent).toContain('選択中：40符3翻');
  });

  it.each([
    ['シングル役満', '役満', undefined, '+49,300点'],
    ['ダブル役満', 'ダブル役満', 2, '+97,300点'],
    ['トリプル役満', 'トリプル役満', 3, '+145,300点'],
  ] as const)('役満を選択して%sの点数を確認・確定する', async (choice, label, multiplier, expected) => {
    await click(seatButton('A', 'ツモ'));
    expect(container.querySelector('[aria-label="役満の倍率"]')).toBeNull();
    expect([...container.querySelectorAll('button')].some((item) => item.textContent === 'ダブル役満')).toBe(false);
    await click(button('役満'));
    expect(button('次へ').disabled).toBe(true);
    expect(container.querySelector('[aria-label="役満の倍率"]')?.querySelectorAll('button')).toHaveLength(3);
    await click(button(choice));
    expect(container.textContent).toContain(`選択中：${label}`);
    expect(button('次へ').disabled).toBe(false);
    await click(button('次へ'));
    expect(container.querySelector('[aria-label="点数の確認"]')?.textContent).toContain(expected);
    await click(button('確定して局を進める'));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({
      type: 'WIN', method: 'TSUMO',
      winners: [{ playerId: 'A', value: multiplier === undefined
        ? { kind: 'LIMIT', limit: 'YAKUMAN' }
        : { kind: 'LIMIT', limit: 'YAKUMAN', yakumanMultiplier: multiplier } }],
    }));
  });

  it('役満の倍率選択中に別の点数へ変更できる', async () => {
    await click(seatButton('A', 'ツモ'));
    await click(button('役満'));
    await click(button('ダブル役満'));
    await click(button('満貫'));
    expect(container.querySelector('[aria-label="役満の倍率"]')).toBeNull();
    expect(container.textContent).toContain('選択中：満貫');
    await click(button('役満'));
    expect(button('次へ').disabled).toBe(true);
  });

  it('左端の履歴に現在の半荘の有効なアガリと点数変動だけを新しい順に表示する', async () => {
    const metadata = { id: 'win1', matchId: 'm', halfGameId: 'h', occurredAt: '2026-01-01T00:00:00Z' };
    const action: RoundAction = {
      type: 'WIN', method: 'RON', winners: [{ playerId: 'B', value: { kind: 'HAN_FU', han: 1, fu: 30 } }], loserId: 'A',
    };
    const first = applyRoundAction(state, match.rules, action, metadata);
    const second = applyRoundAction(first.state, match.rules, action, { ...metadata, id: 'win2', occurredAt: '2026-01-01T00:01:00Z' });
    const draw = applyRoundAction(second.state, match.rules, { type: 'DRAW', tenpaiPlayerIds: [] }, { ...metadata, id: 'draw' });
    const otherHalf = { ...first.event, id: 'other', halfGameId: 'other' };
    await renderTable([first.event, second.event, draw.event, otherHalf]);
    const history = container.querySelector('[aria-label="アガリ履歴"]')!;
    const entries = history.querySelectorAll('li');
    expect(entries).toHaveLength(2);
    expect(entries[0].textContent).toContain('東2局 0本場');
    expect(entries[1].textContent).toContain('東1局 1本場');
    const time = new Date(metadata.occurredAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false });
    expect(entries[1].textContent).toBe(`東1局 1本場 A-1,300 B+2,300 ${time}`);
    expect(entries[1].querySelector('time')?.getAttribute('datetime')).toBe(metadata.occurredAt);
    expect(entries[1].querySelector('div')).toBeNull();
    expect(entries[1].textContent).not.toContain('C');
    const undo = undoRoundProgress(second.state, second.event, [], { ...metadata, id: 'undo' });
    await renderTable([first.event, second.event, undo.event]);
    expect(history.querySelectorAll('li')).toHaveLength(1);
    expect(history.textContent).toContain('東1局 1本場');
    await renderTable([]);
    expect(history.textContent).toContain('履歴なし');
  });

  it('卓中央の現在時刻を更新する', async () => {
    await act(async () => { root.unmount(); });
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 6, 21, 35, 59));
      root = createRoot(container);
      await renderTable();
      expect(container.querySelector('[aria-label="現在時刻"]')?.textContent?.trim()).toBe('21:35');
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(container.querySelector('[aria-label="現在時刻"]')?.textContent?.trim()).toBe('21:36');
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(container.querySelector('[aria-label="現在時刻"]')?.textContent?.trim()).toBe('21:37');
    } finally {
      await act(async () => { root.unmount(); });
      root = createRoot(container);
      vi.useRealTimers();
    }
  });

  it('履歴は即時宣言・取消・和了時に追加したリーチ棒を二重計上せず含む', async () => {
    const meta = { id: 'riichi', matchId: 'm', halfGameId: 'h', occurredAt: '2026-01-01T00:00:00Z' };
    const b = declareRiichi(state, match.rules, 'B', meta);
    const c = declareRiichi(b.state, match.rules, 'C', { ...meta, id: 'c' });
    const canceled = cancelRiichi(c.state, match.rules, 'C', { ...meta, id: 'cancel' });
    const win = applyRoundAction(canceled.state, match.rules, {
      type: 'WIN', method: 'RON', loserId: 'A',
      winners: [{ playerId: 'B', value: { kind: 'HAN_FU', han: 1, fu: 30 } }],
      riichiPlayerIds: ['D'],
    }, { ...meta, id: 'win', occurredAt: '2026-01-01T00:01:00Z' });
    await renderTable([b.event, c.event, canceled.event, win.event]);
    const text = container.querySelector('[aria-label="アガリ履歴"] li')?.textContent;
    const time = new Date(win.event.occurredAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false });
    expect(text).toBe(`東1局 1本場 A-1,300 B+3,300 D-1,000 ${time}`);
  });

  it('局・本場の右に時刻、操作ボタンを同じ行に配置する', () => {
    const status = container.querySelector('.center-status')!;
    expect(status.children[0].className).toBe('center-round-info');
    expect(status.children[0].textContent).toContain('東1局');
    expect(status.children[0].textContent).toContain('本場 1');
    expect(status.children[1].getAttribute('aria-label')).toBe('現在時刻');
    const actions = container.querySelector('.center-actions')!;
    expect([...actions.querySelectorAll('button')].map((item) => item.textContent?.trim()))
      .toEqual(['流局', '🎲 サイコロ', '設定・その他']);
  });

  it('サイコロは回転後のOKで反映し、キャンセルでは以前の結果を維持する', async () => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true, value(this: HTMLDialogElement) { this.open = true; },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true, value(this: HTMLDialogElement) { this.open = false; },
    });
    const roll = vi.spyOn(diceUtils, 'rollDice').mockReturnValueOnce([2, 5]).mockReturnValueOnce([6, 1]);
    vi.useFakeTimers();
    try {
      await click(container.querySelector<HTMLButtonElement>('[aria-label="サイコロを振る"]')!);
      expect(container.querySelector('dialog[open]')).not.toBeNull();
      expect(container.querySelectorAll('.dice-rolling')).toHaveLength(2);
      expect(button('OK').disabled).toBe(true);
      expect(container.querySelector('.center-actions')?.textContent).not.toContain('2 ・ 5');
      await act(async () => { vi.advanceTimersByTime(1600); });
      expect(button('OK').disabled).toBe(false);
      expect(container.querySelector('.dice-result')?.textContent).toBe('2 ・ 5');
      await click(button('OK'));
      expect(container.querySelector('dialog')).toBeNull();
      expect(container.querySelector('.center-actions')?.textContent).toContain('2 ・ 5');
      await click(container.querySelector<HTMLButtonElement>('[aria-label="サイコロを振る"]')!);
      await act(async () => { vi.advanceTimersByTime(1600); });
      await click(button('キャンセル'));
      expect(container.querySelector('.center-actions')?.textContent).toContain('2 ・ 5');
      expect(roll).toHaveBeenCalledTimes(2);
    } finally {
      roll.mockRestore();
      vi.useRealTimers();
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    }
  });

  it('サイコロの乱数取得に失敗した場合は結果を変更せずエラーを表示する', async () => {
    const roll = vi.spyOn(diceUtils, 'rollDice').mockImplementation(() => { throw new Error('乱数エラー'); });
    try {
      await click(container.querySelector<HTMLButtonElement>('[aria-label="サイコロを振る"]')!);
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('乱数エラー');
      expect(container.querySelector('dialog')).toBeNull();
    } finally {
      roll.mockRestore();
    }
  });

  it('ダブロンを選んでから2人目を入力し、全員の変動を確認して確定する', async () => {
    await click(seatButton('B', 'ロン'));
    await click(button('A（親）'));
    expect(container.textContent).not.toContain('他のアガリ者');
    await click(input('ダブロン・トリロン'));
    expect(container.textContent).toContain('まず1人目の点数');
    await click(container.querySelector<HTMLButtonElement>('[aria-label="B 1翻30符 1,000"]')!);
    await click(input('C'));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="C 1翻30符 1,000"]')!);
    await click(button('次へ'));
    expect(container.querySelector('[aria-label="点数の確認"]')?.textContent).toContain('−2,300点');
    expect(container.querySelector('[aria-label="点数の確認"]')?.textContent).toContain('+2,300点');
    expect(onAction).not.toHaveBeenCalled();
    await click(button('確定して局を進める'));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({
      type: 'WIN', loserId: 'A', winners: [
        { playerId: 'B', value: { kind: 'HAN_FU', han: 1, fu: 30 } },
        { playerId: 'C', value: { kind: 'HAN_FU', han: 1, fu: 30 } },
      ],
    }));
  });

  it('ダブロンでは各アガリ者の役満倍率を個別に保持する', async () => {
    await click(seatButton('B', 'ロン'));
    await click(button('A（親）'));
    await click(input('ダブロン・トリロン'));
    await click(button('役満'));
    await click(button('ダブル役満'));
    await click(input('C'));
    expect(container.querySelector('[aria-label="役満の倍率"]')).toBeNull();
    await click(button('役満'));
    await click(button('トリプル役満'));
    await click(button('B ✓'));
    expect(container.textContent).toContain('選択中：ダブル役満');
    await click(button('次へ'));
    await click(button('確定して局を進める'));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({
      winners: [
        { playerId: 'B', value: { kind: 'LIMIT', limit: 'YAKUMAN', yakumanMultiplier: 2 } },
        { playerId: 'C', value: { kind: 'LIMIT', limit: 'YAKUMAN', yakumanMultiplier: 3 } },
      ],
    }));
  });

  it('トリロンは得点移動なしの確認画面を経て確定する', async () => {
    await click(seatButton('B', 'ロン'));
    await click(button('A（親）'));
    await click(input('ダブロン・トリロン'));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="B 1翻30符 1,000"]')!);
    await click(input('C'));
    await click(input('D'));
    await click(button('次へ'));
    const preview = container.querySelector('[aria-label="点数の確認"]');
    expect(preview?.textContent).toContain('トリロンは途中流局');
    expect([...preview!.querySelectorAll('p')].filter((item) => item.textContent === '0点')).toHaveLength(4);
    await click(button('確定して局を進める'));
    expect(onAction.mock.calls[0][0]).toMatchObject({ type: 'WIN', method: 'RON', loserId: 'A' });
  });

  it('ツモでは供託を反映し、直接確認画面に進む', async () => {
    await click(seatButton('B', 'ツモ'));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="B 1翻30符 300 / 500"]')!);
    await click(button('次へ'));
    expect(container.querySelector('[aria-label="点数の確認"]')?.textContent).toContain('+2,400点');
    expect(container.textContent).not.toContain('この局のリーチは？');
    await click(button('確定して局を進める'));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ type: 'WIN', method: 'TSUMO', riichiPlayerIds: [] }));
  });

  it('流局ではリーチ棒を必要な場合だけ修正し、点数差に反映する', async () => {
    await click(button('流局'));
    expect(input('ノーテン親流れ').checked).toBe(true);
    expect(input('ノーテン親流れ').closest('div')?.querySelector('h2')?.textContent).toBe('流局を入力');
    expect(container.textContent).not.toContain('親のテンパイ・ノーテンにかかわらず');
    expect(container.textContent).not.toContain('新しくリーチした人');
    await click(button('リーチ棒修正'));
    await click(input('B'));
    await click(button('修正を反映'));
    await click(input('A'));
    await click(button('次へ'));
    expect(container.querySelector('[aria-label="点数の確認"]')?.textContent).toContain('−2,000点');
    await click(button('確定して局を進める'));
    expect(onAction).toHaveBeenCalledWith({ type: 'DRAW', tenpaiPlayerIds: ['A'], riichiPlayerIds: ['B'], dealerMoves: true });
  });

  it('ノーテン親流れを解除して確定でき、次回は再びオンになる', async () => {
    await click(button('流局'));
    await click(input('ノーテン親流れ'));
    await click(button('次へ'));
    await click(button('戻る'));
    expect(input('ノーテン親流れ').checked).toBe(false);
    await click(button('次へ'));
    await click(button('確定して局を進める'));
    expect(onAction).toHaveBeenCalledWith({ type: 'DRAW', tenpaiPlayerIds: [], riichiPlayerIds: [], dealerMoves: false });
    await click(button('流局'));
    expect(input('ノーテン親流れ').checked).toBe(true);
  });

  it('本場は直接、供託は選択した人の点数と一緒に修正する', async () => {
    await click(container.querySelector<HTMLButtonElement>('[aria-label="本場を増やす"]')!);
    await click(container.querySelector<HTMLButtonElement>('[aria-label="供託を減らす"]')!);
    expect(onCorrection).toHaveBeenNthCalledWith(1, { honba: 1 });
    expect(onCorrection).toHaveBeenCalledTimes(1);
    await click(button('B'));
    expect(onCorrection).toHaveBeenNthCalledWith(2, { kyotaku: -1, scores: { B: 1000 } });
    await click(container.querySelector<HTMLButtonElement>('[aria-label="供託を増やす"]')!);
    await click(button('C'));
    expect(onCorrection).toHaveBeenNthCalledWith(3, { kyotaku: 1, scores: { C: -1000 } });
    await click(container.querySelector<HTMLButtonElement>('[aria-label="供託を増やす"]')!);
    await click(button('キャンセル'));
    expect(onCorrection).toHaveBeenCalledTimes(3);
    onCorrection.mockRejectedValueOnce(new Error('保存に失敗'));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="本場を減らす"]')!);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('保存に失敗');
  });

  it('この局のリーチ棒を供託修正で減らすことはできない', async () => {
    const declared: Match = { ...match, halfGames: [{ ...match.halfGames[0],
      state: { ...state, declaredRiichiPlayerIds: ['A'] } }] };
    await renderTable([], declared);
    await click(container.querySelector<HTMLButtonElement>('[aria-label="供託を減らす"]')!);
    await click(button('A'));
    expect(onCorrection).not.toHaveBeenCalled();
    expect(container.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain('リーチ取消');
  });

  it('供託修正が保存できないときは選択画面にエラーを残す', async () => {
    onCorrection.mockRejectedValueOnce(new Error('保存に失敗'));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="供託を増やす"]')!);
    await click(button('B'));
    expect(container.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain('保存に失敗');
    expect(onCorrection).toHaveBeenCalledWith({ kyotaku: 1, scores: { B: -1000 } });
  });

  it('設定に合計と誤差を表示し、通常表示の切替はない', async () => {
    await click(button('設定・その他'));
    expect(container.querySelector('[aria-label="持ち点の調整"]')?.textContent).toContain('持ち点合計 100,000点');
    expect(container.querySelector('[aria-label="持ち点の調整"]')?.textContent).toContain('供託込み 101,000点');
    expect(container.querySelector('[aria-label="持ち点の調整"]')?.textContent).toContain('基準との差 1,000点');
    expect(container.textContent).not.toContain('通常表示に切り替え');
    expect(button('チョンボ')).toBeTruthy();
    expect(container.textContent).toContain('直近の記録');
    await click(button('卓中央へ戻る'));
    expect(container.querySelector('[aria-label="卓中央画面"]')).not.toBeNull();
  });
});
