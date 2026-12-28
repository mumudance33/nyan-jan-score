// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { HalfGame, Match } from '../types/mahjong';
import HalfGameResults from './HalfGameResults';

const players = ['A', 'B', 'C', 'D'].map((name) => ({ id: name, name, score: 25_000 }));
const halfGame: HalfGame = {
  id: 'h', number: 1, startedAt: '', status: 'SETTLED',
  state: { playerCount: 4, players, dealerIndex: 0, roundWind: 0, roundNumber: 1, honba: 0, kyotaku: 0, ended: true },
  settlement: {
    results: [], remainingKyotaku: 0, totalPointsBeforeZeroAdjustment: 0, zeroSumAdjustment: 0,
  },
};
const match: Match = {
  id: 'm', title: '対局', status: 'IN_PROGRESS', createdAt: '', updatedAt: '',
  rules: getDefaultRules(4), players, halfGames: [halfGame],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.unstubAllGlobals();
});

describe('精算結果', () => {
  it('次の半荘へ進むボタンでコールバックを呼ぶ', async () => {
    const onNext = vi.fn();
    await act(async () => {
      root.render(<HalfGameResults match={match} halfGame={halfGame} busy={false}
        onNext={onNext} onFinish={async () => {}} onBack={() => {}} />);
    });
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === '次の半荘へ')!;
    await act(async () => { button.click(); });
    expect(onNext).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain('次の半荘の席順・起家');
  });

  it('対局終了に失敗した場合はエラーを表示する', async () => {
    await act(async () => {
      root.render(<HalfGameResults match={match} halfGame={halfGame} busy={false}
        onNext={() => {}} onFinish={async () => { throw new Error('終了できません'); }} onBack={() => {}} />);
    });
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === 'この対局を終了')!;
    await act(async () => { button.click(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('終了できません');
  });
});
