// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultRules } from './constants/rules';
import type { Match } from './types/mahjong';
import App from './App';

const storage = vi.hoisted(() => ({
  matches: [] as import('./types/mahjong').Match[],
  startNextHalf: vi.fn(async (matchId: string, previousId: string, order: string[], dealerId: string) => {
    const match = storage.matches.find((item) => item.id === matchId);
    if (!match || !match.halfGames.some((half) => half.id === previousId && half.status === 'SETTLED')) throw new Error('前の半荘が見つかりません');
    const half = {
      id: 'next', number: 2, startedAt: '', status: 'IN_PROGRESS' as const,
      state: {
        playerCount: match.rules.playerCount,
        players: order.map((id) => ({ ...match.players.find((player) => player.id === id)!, score: match.rules.initialPoints })),
        dealerIndex: order.indexOf(dealerId), roundWind: 0 as const, roundNumber: 1, honba: 0, kyotaku: 0, ended: false,
      },
    };
    storage.matches = storage.matches.map((item) => item.id === matchId ? { ...item, halfGames: [...item.halfGames, half] } : item);
    return half.id;
  }),
}));
vi.mock('./db/mahjongDb', () => ({
  db: {
    getMatches: async () => storage.matches,
    getActiveMatches: async () => storage.matches.filter((match) => match.status === 'IN_PROGRESS'),
    getLastSetup: async () => undefined,
    getPlayerRoster: async () => [],
    loadLocalMemo: async () => '',
    getMatch: async (id: string) => storage.matches.find((match) => match.id === id),
    getMatchEvents: async () => [],
    createMatch: async (match: import('./types/mahjong').Match) => { storage.matches = [match]; },
    startNextHalf: storage.startNextHalf,
  },
}));

let container: HTMLDivElement;
let root: Root;

async function click(text: string) {
  const found = [...container.querySelectorAll('button')]
    .find((element) => element.textContent?.trim().startsWith(text) && !element.closest('[hidden]'));
  if (!found) throw new Error(`Button not found: ${text}`);
  await act(async () => { found.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}

beforeEach(async () => {
  storage.matches = [];
  storage.startNextHalf.mockClear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<App />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.unstubAllGlobals();
});

describe('卓中央表示の初期設定', () => {
  it('場決めで各席を選び、選択した起家で開始して再開する', async () => {
    await click('新しい対局を設定');
    expect(container.textContent).not.toContain('東家');
    await click('この設定で対局開始');
    expect(container.querySelector('[aria-label="場決め・親決め"]')).not.toBeNull();
    expect(storage.matches).toHaveLength(0);
    const seats = [...container.querySelectorAll<HTMLElement>('.seat-setup-members')];
    expect(seats).toHaveLength(4);
    expect([...container.querySelectorAll<HTMLButtonElement>('.seat-setup-seat button')].filter((item) => item.textContent === '親で始める').every((item) => item.disabled)).toBe(true);
    for (const [index, seat] of seats.entries()) {
      await act(async () => {
        const buttons = [...seat.querySelectorAll('button')];
        buttons[index].click();
      });
    }
    const startButtons = [...container.querySelectorAll<HTMLButtonElement>('.seat-setup-seat button')].filter((item) => item.textContent === '親で始める');
    await act(async () => { startButtons[2].click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('[aria-label="卓中央画面"]')).not.toBeNull();
    expect(storage.matches[0].halfGames[0].state.dealerIndex).toBe(2);
    expect(container.querySelector('.center-seat-top .center-initial-dealer')).not.toBeNull();
    await click('設定・その他');
    expect(container.querySelector('[aria-label="卓中央画面"]')).toBeNull();
    expect(container.textContent).not.toContain('通常表示に切り替え');
    await click('トップ');
    await click('対局を再開');
    expect(container.querySelector('[aria-label="卓中央画面"]')).not.toBeNull();
  });

  it.each([3, 4] as const)('精算後は%i人分の場決めで待機者を選び、起家を指定して次半荘を開始する', async (count) => {
    const rules = getDefaultRules(count);
    const players = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ id: name, name }));
    const previousOrder = ['C', 'A', 'B', 'D'].slice(0, count);
    const match: Match = {
      id: 'm', title: '結果', status: 'IN_PROGRESS', createdAt: '', updatedAt: '', rules, players,
      halfGames: [{
        id: 'h', number: 1, startedAt: '', status: 'SETTLED',
        state: { playerCount: count, players: previousOrder.map((id) => ({ ...players.find((player) => player.id === id)!, score: rules.initialPoints })),
          dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: true },
        settlement: { results: [], remainingKyotaku: 0, totalPointsBeforeZeroAdjustment: 0, zeroSumAdjustment: 0 },
      }],
    };
    storage.matches = [match];
    await act(async () => {
      root.unmount();
      root = createRoot(container);
      root.render(<App />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await click('精算後の結果・次の操作');
    expect(container.querySelector('[aria-label="卓中央画面"]')).toBeNull();
    expect(container.textContent).toContain('次の半荘');
    await click('次の半荘へ');
    expect(container.querySelector('[aria-label="場決め・親決め"]')).not.toBeNull();
    expect(container.textContent).not.toContain('次の半荘の席順・起家');
    expect(storage.startNextHalf).not.toHaveBeenCalled();
    await click('精算結果へ戻る');
    expect(container.textContent).toContain('精算結果');
    await click('次の半荘へ');
    const seats = [...container.querySelectorAll<HTMLElement>('.seat-setup-members')];
    expect(seats).toHaveLength(count);
    expect(seats.map((seat) => seat.querySelector('button[aria-pressed="true"]')?.textContent)).toEqual(previousOrder);
    for (const seat of seats) {
      const selected = seat.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!;
      await act(async () => { selected.click(); });
    }
    const order = ['E', 'C', 'A', 'B'].slice(0, count);
    for (const [index, seat] of seats.entries()) {
      const selected = [...seat.querySelectorAll('button')].find((item) => item.textContent === order[index])!;
      await act(async () => { selected.click(); });
    }
    const startButtons = [...container.querySelectorAll<HTMLButtonElement>('.seat-setup-actions button')]
      .filter((item) => item.textContent === '親で始める');
    storage.startNextHalf.mockRejectedValueOnce(new Error('保存に失敗しました'));
    await act(async () => { startButtons[count - 1].click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('保存に失敗しました');
    expect(container.querySelector('[aria-label="場決め・親決め"]')).not.toBeNull();
    expect(storage.matches[0].halfGames).toHaveLength(1);
    await act(async () => { startButtons[count - 1].click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(storage.startNextHalf).toHaveBeenCalledWith('m', 'h', order, order[count - 1]);
    expect(storage.matches[0].halfGames).toHaveLength(2);
    expect(storage.matches[0].halfGames[1].state.players.map((player) => player.id)).toEqual(order);
    expect(storage.matches[0].halfGames[1].state.dealerIndex).toBe(count - 1);
    expect(container.querySelector('[aria-label="卓中央画面"]')).not.toBeNull();
    expect(container.querySelector('.center-initial-dealer')?.closest('.center-seat')?.querySelector('.center-player-name')?.textContent)
      .toContain(order[count - 1]);
  });
});
