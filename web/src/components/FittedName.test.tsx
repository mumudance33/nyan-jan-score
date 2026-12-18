// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import FittedName from './FittedName';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('名前の長さとボタンのサイズに合わせ、収まる最大の文字サイズを計算する', async () => {
  let width = 100;
  let height = 50;
  let resize: ResizeObserverCallback | undefined;
  let observer: { observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> } | undefined;
  vi.stubGlobal('ResizeObserver', class {
    observe = vi.fn();
    disconnect = vi.fn();
    constructor(callback: ResizeObserverCallback) {
      resize = callback;
      observer = this;
    }
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'BUTTON' ? width : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'BUTTON' ? height : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return (parseFloat(this.style.fontSize) || 0) * (this.textContent?.length ?? 0) * 0.6;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return parseFloat(this.style.fontSize) || 0;
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const render = async (name: string) => {
    await act(async () => root.render(<button style={{ padding: 0 }}><FittedName name={name} /></button>));
    return parseFloat(container.querySelector('span')!.style.fontSize);
  };
  const short = await render('AB');
  expect(short).toBeGreaterThan(49);
  expect(short).toBeLessThanOrEqual(50);
  const long = await render('ABCDEFGHIJ');
  expect(long).toBeGreaterThan(16.5);
  expect(long).toBeLessThanOrEqual(100 / 6);
  width = 60;
  height = 30;
  await act(async () => { resize?.([], {} as ResizeObserver); });
  expect(parseFloat(container.querySelector('span')!.style.fontSize)).toBeCloseTo(10, 1);
  await act(async () => root.unmount());
  expect(observer?.disconnect).toHaveBeenCalled();
  container.remove();
});
