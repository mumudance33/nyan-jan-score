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
  it('新規開始は卓中央で開き、通常表示に切り替えても再開時は卓中央に戻る', async () => {
    await click('新しい対局を設定');
    await click('この設定で対局開始');
    expect(container.querySelector('[aria-label="卓中央画面"]')).not.toBeNull();
    await click('設定・その他');
    await click('通常表示に切り替え');
    expect(container.querySelector('[aria-label="卓中央画面"]')).toBeNull();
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
