// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { HalfGame, Match, RoundState } from '../types/mahjong';
import * as diceUtils from '../utils/dice';
import HalfGameResults from './HalfGameResults';

const players = ['A', 'B', 'C', 'D'].map((name) => ({ id: name, name, score: 25_000 }));
const state: RoundState = {
  playerCount: 4, players, dealerIndex: 0, roundWind: 0, roundNumber: 1,
  honba: 0, kyotaku: 0, ended: true,
};
const halfGame: HalfGame = {
  id: 'h', number: 1, startedAt: '', status: 'SETTLED', state,
  settlement: {
    results: players.map((player, index) => ({
      playerId: player.id, name: player.name, finalScore: 25_000, rank: index + 1,
      scoreDiffPoints: 0, roundingAdjustment: 0, okaPoints: 0, umaPoints: 0, totalPoints: 0,
    })),
    remainingKyotaku: 0, totalPointsBeforeZeroAdjustment: 0, zeroSumAdjustment: 0,
  },
};
const match: Match = {
  id: 'm', title: '対局', status: 'IN_PROGRESS', createdAt: '', updatedAt: '',
  rules: getDefaultRules(4), players, halfGames: [halfGame],
};

let container: HTMLDivElement;
let root: Root;

async function click(element: HTMLElement) {
  await act(async () => { element.click(); });
}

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
  vi.useRealTimers();
});

describe('次半荘の席順・起家選択', () => {
  it('サイコロの合計を席1から数え、OKで起家を設定する', async () => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true, value(this: HTMLDialogElement) { this.open = true; },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true, value(this: HTMLDialogElement) { this.open = false; },
    });
    vi.spyOn(diceUtils, 'rollDice').mockReturnValue([1, 2]);
    vi.useFakeTimers();

    await act(async () => {
      root.render(<HalfGameResults match={match} halfGame={halfGame} busy={false}
        onNext={async () => {}} onFinish={async () => {}} onBack={() => {}} />);
    });
    await click([...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === '次の半荘へ')!);
    await click([...container.querySelectorAll('button')].find((button) => button.textContent?.includes('サイコロで起家を決める'))!);

    expect(container.querySelector('.dice-result')?.textContent).toBe('サイコロを振っています…');
    await act(async () => { vi.advanceTimersByTime(1600); });
    expect(container.querySelector('.dice-result')?.textContent).toBe('1 ・ 2');
    await click([...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'OK')!);

    const dealerFieldset = [...container.querySelectorAll('fieldset')].find((fieldset) => fieldset.querySelector('legend')?.textContent === '起家（東家）');
    expect(dealerFieldset?.querySelector('button[aria-pressed="true"]')?.textContent).toBe('C');
  });
});
