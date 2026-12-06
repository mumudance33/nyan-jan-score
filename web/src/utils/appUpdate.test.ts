import { afterEach, describe, expect, it, vi } from 'vitest';
import { updateApp } from './appUpdate';

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(fetchResponse: Response, registration?: object) {
  const fetchMock = vi.fn().mockResolvedValue(fetchResponse);
  const getRegistration = vi.fn().mockResolvedValue(registration);
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration } });
  return { fetchMock, getRegistration };
}

describe('アプリ更新', () => {
  it('ネットワークからアプリを確認してService Workerの更新を実行する', async () => {
    const registration = { update: vi.fn().mockResolvedValue(undefined), installing: null, waiting: null };
    const { fetchMock, getRegistration } = setup(new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }), registration);
    await updateApp();
    expect(fetchMock).toHaveBeenCalledWith('/', expect.objectContaining({ cache: 'no-store' }));
    expect(getRegistration).toHaveBeenCalledWith('/');
    expect(registration.update).toHaveBeenCalledOnce();
  });

  it('更新待ちのWorkerを有効化してから完了する', async () => {
    class Worker extends EventTarget {
      state = 'installed';
      postMessage = vi.fn(() => {
        this.state = 'activated';
        this.dispatchEvent(new Event('statechange'));
      });
    }
    const worker = new Worker();
    const registration = { update: vi.fn().mockResolvedValue(undefined), installing: null, waiting: worker };
    setup(new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }), registration);
    await updateApp();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('オフラインや不正な応答では更新完了としない', async () => {
    const registration = { update: vi.fn(), installing: null, waiting: null };
    setup(new Response('not found', { status: 404 }), registration);
    await expect(updateApp()).rejects.toThrow('更新データ');
    expect(registration.update).not.toHaveBeenCalled();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(updateApp()).rejects.toThrow('offline');
  });

  it('インストールが失敗した場合は更新完了としない', async () => {
    class Worker extends EventTarget {
      state = 'installing';
    }
    const worker = new Worker();
    setup(new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }), {
      update: vi.fn().mockResolvedValue(undefined), installing: worker, waiting: null,
    });
    const result = updateApp();
    const assertion = expect(result).rejects.toThrow('更新の準備に失敗しました');
    worker.state = 'redundant';
    worker.dispatchEvent(new Event('statechange'));
    await assertion;
  });
});
