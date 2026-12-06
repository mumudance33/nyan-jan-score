import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseRiichiSoundIndex, prepareRiichiSound } from './riichiSound';

afterEach(() => vi.unstubAllGlobals());

describe('リーチ音声', () => {
  it('5種類を均等に選び、端数の乱数を除外する', () => {
    let value = 0;
    const counts = Array(5).fill(0) as number[];
    for (let i = 0; i < 255; i += 1) {
      counts[chooseRiichiSoundIndex((values) => { values[0] = value++; return values; })] += 1;
    }
    expect(counts).toEqual([51, 51, 51, 51, 51]);
    let calls = 0;
    expect(chooseRiichiSoundIndex((values) => { values[0] = calls++ === 0 ? 255 : 4; return values; })).toBe(4);
    expect(calls).toBe(2);
  });

  it('操作時に無音で再生準備し、保存成功時だけ冒頭から音を出す', async () => {
    const audio = { muted: false, loop: false, currentTime: 3, play: vi.fn().mockResolvedValue(undefined), pause: vi.fn() };
    vi.stubGlobal('Audio', vi.fn(function () { return audio; }));
    const sound = prepareRiichiSound('blob:test');
    expect(audio).toMatchObject({ muted: true, loop: true });
    expect(audio.play).toHaveBeenCalledOnce();
    await sound.play();
    expect(audio).toMatchObject({ muted: false, loop: false, currentTime: 0 });
    sound.cancel();
    expect(audio.pause).toHaveBeenCalledOnce();
  });

  it('再生拒否を呼び出し側に伝える', async () => {
    const error = new Error('再生拒否');
    vi.stubGlobal('Audio', vi.fn(function () {
      return { muted: false, loop: false, play: vi.fn().mockRejectedValue(error), pause: vi.fn() };
    }));
    const sound = prepareRiichiSound('blob:test');
    await expect(sound.play()).rejects.toThrow('再生拒否');
  });
});
