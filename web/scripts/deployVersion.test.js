import { describe, expect, it, vi } from 'vitest';
import { resolveDeployVersion } from './deployVersion.mjs';

const push = (id, createdAt, sha = `sha${id}`) => ({
  id, created_at: createdAt, head_branch: 'main', event: 'push', head_sha: sha,
});
const first = push(10, '2026-12-07T15:00:00Z');
const second = push(11, '2026-12-08T14:59:59Z');
const nextDay = push(12, '2026-12-08T15:00:00Z');

function mockApi(current, history) {
  return vi.fn(async (url) => {
    if (!url.includes('/workflows/')) return { ok: true, json: async () => current };
    const query = new URL(url).searchParams;
    let runs = history;
    if (query.has('head_sha')) runs = runs.filter((run) => run.head_sha === query.get('head_sha'));
    if (query.has('created')) {
      const [start, end] = query.get('created').split('..').map(Date.parse);
      runs = runs.filter((run) => Date.parse(run.created_at) >= start && Date.parse(run.created_at) <= end);
    }
    const page = Number(query.get('page'));
    return { ok: true, json: async () => ({ total_count: runs.length, workflow_runs: runs.slice((page - 1) * 100, page * 100) }) };
  });
}

function versionFor(current, history) {
  return resolveDeployVersion({
    apiUrl: 'https://api.github.test', repository: 'owner/repo', token: 'test-token',
    runId: String(current.id), fetchImpl: mockApi(current, history),
  });
}

describe('公開バージョン', () => {
  it('日本時間の日付ごとにmainへのプッシュを1から数える', async () => {
    expect(await versionFor(first, [first, second, nextDay])).toBe('20261208.1');
    expect(await versionFor(second, [first, second, nextDay])).toBe('20261208.2');
    expect(await versionFor(nextDay, [first, second, nextDay])).toBe('20261209.1');
  });

  it('同日後続のプッシュや再実行によって過去の番号が変わらない', async () => {
    expect(await versionFor({ ...first, run_attempt: 2 }, [first, second])).toBe('20261208.1');
  });

  it('手動デプロイでは対象コミットのプッシュ番号を使う', async () => {
    const manual = { ...nextDay, id: 20, event: 'workflow_dispatch', head_sha: second.head_sha };
    expect(await versionFor(manual, [first, second, nextDay])).toBe('20261208.2');
  });

  it('100件を超える同日のプッシュもすべて数える', async () => {
    const runs = Array.from({ length: 101 }, (_, index) => push(index + 1, '2026-12-08T00:00:00Z'));
    expect(await versionFor(runs[100], runs)).toBe('20261208.101');
  });

  it('main以外やAPIエラーは明示的に失敗する', async () => {
    await expect(versionFor({ ...first, head_branch: 'feature' }, [first])).rejects.toThrow('only be calculated for main');
    await expect(resolveDeployVersion({
      apiUrl: 'https://api.github.test', repository: 'owner/repo', token: 'test-token', runId: '10',
      fetchImpl: async () => ({ ok: false, status: 403, statusText: 'Forbidden' }),
    })).rejects.toThrow('403');
  });
});
