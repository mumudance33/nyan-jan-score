// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultRules } from './constants/rules';
import type { Match } from './types/mahjong';
import App from './App';

const storage = vi.hoisted(() => ({ matches: [] as import('./types/mahjong').Match[] }));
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

  it('精算済み半荘を開く場合は結果画面を表示する', async () => {
    const rules = getDefaultRules(4);
    const players = ['A', 'B', 'C', 'D'].map((name) => ({ id: name, name }));
    const match: Match = {
      id: 'm', title: '結果', status: 'IN_PROGRESS', createdAt: '', updatedAt: '', rules, players,
      halfGames: [{
        id: 'h', number: 1, startedAt: '', status: 'SETTLED',
        state: { playerCount: 4, players: players.map((player) => ({ ...player, score: 25_000 })),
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
  });
});
