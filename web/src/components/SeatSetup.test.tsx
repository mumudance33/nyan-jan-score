// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultRules } from '../constants/rules';
import type { PlayerCount } from '../types/mahjong';
import * as dice from '../utils/dice';
import SeatSetup from './SeatSetup';

let container: HTMLDivElement;
let root: Root;
let onStart: ReturnType<typeof vi.fn>;
const players = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ id: name, name }));

async function render(count: PlayerCount, initialSeats?: string[]) {
  await act(async () => root.render(<SeatSetup setup={{ title: '', rules: getDefaultRules(count), players }}
    busy={false} initialSeats={initialSeats} onBack={() => {}} onStart={onStart} />));
}

async function select(index: number, id: string) {
  const group = container.querySelectorAll<HTMLElement>('.seat-setup-members')[index];
  const button = [...group.querySelectorAll('button')].find((item) => item.textContent === id)!;
  await act(async () => { button.click(); });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  onStart = vi.fn(async () => {});
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('場決め・親決め', () => {
  it.each([3, 4] as const)('%i人分の席で名前と起家を選ぶ', async (count) => {
    await render(count);
    const seats = [...container.querySelectorAll<HTMLElement>('.center-seat')];
    expect(seats).toHaveLength(count);
    expect(seats.map((seat) => seat.className)).toEqual(count === 3
      ? ['center-seat center-seat-bottom', 'center-seat center-seat-right', 'center-seat center-seat-left']
      : ['center-seat center-seat-bottom', 'center-seat center-seat-right', 'center-seat center-seat-top', 'center-seat center-seat-left']);
    const startButtons = [...container.querySelectorAll<HTMLButtonElement>('.seat-setup-seat button')]
      .filter((button) => button.textContent === '親で始める');
    const diceButtons = [...container.querySelectorAll<HTMLButtonElement>('.seat-setup-seat button')]
      .filter((button) => button.textContent === '🎲 サイコロ');
    expect(diceButtons).toHaveLength(count);
    expect(startButtons).toHaveLength(count);
    for (const action of [...diceButtons, ...startButtons]) {
      expect(action.querySelector('.seat-setup-fitted-text')?.textContent).toBe(action.textContent);
    }
    expect(startButtons.every((button) => button.disabled)).toBe(true);
    await select(0, 'E');
    const secondSeat = container.querySelectorAll<HTMLElement>('.seat-setup-members')[1];
    expect([...secondSeat.querySelectorAll('button')].find((button) => button.textContent === 'E')?.disabled).toBe(true);
    for (let index = 1; index < count; index += 1) await select(index, players[index - 1].id);
    expect(startButtons.every((button) => !button.disabled)).toBe(true);
    await act(async () => { startButtons[1].click(); });
    expect(onStart).toHaveBeenCalledWith(['E', 'A', 'B', 'C'].slice(0, count), 'A');
  });

  it.each([3, 4] as const)('%i人の前回席を選択し、解除・入れ替えできる', async (count) => {
    const initial = ['C', 'A', 'B', 'D'].slice(0, count);
    await render(count, initial);
    const groups = [...container.querySelectorAll<HTMLElement>('.seat-setup-members')];
    const selected = () => groups.map((group) => group.querySelector('button[aria-pressed="true"]')?.textContent ?? '');
    const starts = [...container.querySelectorAll<HTMLButtonElement>('.seat-setup-actions button')]
      .filter((button) => button.textContent === '親で始める');
    expect(selected()).toEqual(initial);
    expect(starts.every((button) => !button.disabled)).toBe(true);
    await act(async () => { starts[0].click(); });
    expect(onStart).toHaveBeenLastCalledWith(initial, 'C');
    await select(0, 'C');
    expect(selected()[0]).toBe('');
    expect(starts.every((button) => button.disabled)).toBe(true);
    expect([...groups[1].querySelectorAll('button')].find((button) => button.textContent === 'C')?.disabled).toBe(false);
    await select(1, 'A');
    await select(0, 'A');
    await select(1, 'C');
    expect(selected()).toEqual(['A', 'C', ...initial.slice(2)]);
    expect(starts.every((button) => !button.disabled)).toBe(true);
    await act(async () => { starts[1].click(); });
    expect(onStart).toHaveBeenLastCalledWith(['A', 'C', ...initial.slice(2)], 'C');
  });

  it('各席から振れて最後の席だけを強調し、失敗時は結果を維持する', async () => {
    const roll = vi.spyOn(dice, 'rollDice').mockReturnValueOnce([1, 2]).mockReturnValueOnce([5, 6])
      .mockImplementationOnce(() => { throw new Error('乱数エラー'); });
    await render(4);
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.seat-setup-seat button')]
      .filter((button) => button.textContent?.includes('サイコロ'));
    await act(async () => { buttons[0].click(); });
    expect(container.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('サイコロの出目 1と2');
    expect(container.querySelectorAll('.dice-rolling')).toHaveLength(2);
    await act(async () => { buttons[1].click(); });
    expect(container.querySelectorAll('.seat-setup-last-roll')).toHaveLength(1);
    expect(container.querySelector('.center-seat-right .seat-setup-last-roll')).not.toBeNull();
    expect(container.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('サイコロの出目 5と6');
    await act(async () => { buttons[2].click(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('乱数エラー');
    expect(container.querySelector('.center-seat-right .seat-setup-last-roll')).not.toBeNull();
    expect(roll).toHaveBeenCalledTimes(3);
  });
});
