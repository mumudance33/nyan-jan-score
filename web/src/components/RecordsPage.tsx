import { useEffect, useMemo, useRef, useState } from 'react';
import type { Match, RoundEvent } from '../types/mahjong';
import { db, type RosterPlayer } from '../db/mahjongDb';
import { buildMatchResultsCsv, buildPlayerStatisticsCsv } from '../utils/exports';
import { calculatePlayerStatistics } from '../utils/statistics';
import { copyText, matchSummary } from '../utils/share';

interface RecordsPageProps {
  matches: Match[];
  playerRoster: RosterPlayer[];
  onBack: () => void;
  onImported: () => Promise<void>;
  onDelete: (match: Match) => Promise<void>;
}

function downloadFile(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function points(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}pt`;
}

export default function RecordsPage({ matches, playerRoster, onBack, onImported, onDelete }: RecordsPageProps) {
  const [eventsByHalf, setEventsByHalf] = useState<Map<string, RoundEvent[]>>(new Map());
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const shareFileInput = useRef<HTMLInputElement>(null);
  const [shareText, setShareText] = useState('');
  const [importText, setImportText] = useState('');

  useEffect(() => {
    let active = true;
    const halfGames = matches.flatMap((match) => match.halfGames.map((halfGame) => ({ match, halfGame })));
    Promise.all(halfGames.map(async ({ match, halfGame }) => (
      [halfGame.id, await db.getMatchEvents(match.id, halfGame.id)] as const
    ))).then((entries) => {
      if (active) setEventsByHalf(new Map(entries));
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : '局の記録を読み込めませんでした。');
    });
    return () => { active = false; };
  }, [matches]);

  const statistics = useMemo(
    () => calculatePlayerStatistics(matches, eventsByHalf, playerRoster),
    [matches, eventsByHalf, playerRoster],
  );

  async function exportBackup() {
    setError('');
    try {
      const backup = await db.exportBackup();
      downloadFile(`nyan-jan-score-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(backup, null, 2), 'application/json;charset=utf-8');
      setStatus('JSONバックアップを保存しました。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'バックアップを作成できませんでした。');
    }
  }

  async function importBackup(file?: File) {
    if (!file) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const accepted = window.confirm('現在このブラウザーに保存されている対局・局記録・設定を、選択したバックアップの内容で全置換します。続行しますか？');
      if (!accepted) return;
      await db.importBackup(parsed);
      setStatus('バックアップを復元しました。');
      await onImported();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'バックアップの復元または一覧の更新に失敗しました。');
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function copySummary(match: Match) {
    const text = matchSummary(match);
    setShareText(text);
    setError('');
    setStatus('');
    try {
      await copyText(text);
      setStatus('対局結果をコピーしました。LINEなどに貼り付けてください。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'コピーできませんでした。表示されたテキストを手動でコピーしてください。');
    }
  }

  async function exportMatch(match: Match) {
    setError('');
    setStatus('');
    try {
      const share = await db.exportMatch(match.id);
      downloadFile(`nyan-jan-score-match-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(share, null, 2), 'application/json;charset=utf-8');
      setStatus('対局共有JSONを保存しました。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '対局共有JSONを保存できませんでした。');
    }
  }

  async function importMatch(text: string) {
    setError('');
    setStatus('');
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError('JSONを読み取れません。対局共有JSONの内容を確認してください。');
      return;
    }
    if (!window.confirm('現在の全対局・局記録・設定・名簿を消去し、この1対局に置き換えます。必要な場合は先に全件バックアップを保存してください。続行しますか？')) return;
    setBusy(true);
    try {
      await db.importMatch(parsed);
      setStatus('対局を読み込みました。以前の保存データは置き換えられました。');
      setImportText('');
      await onImported();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '対局の読み込みまたは一覧の更新に失敗しました。');
    } finally {
      setBusy(false);
    }
  }

  async function importMatchFile(file?: File) {
    if (!file) return;
    try {
      await importMatch(await file.text());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ファイルを読み込めませんでした。');
    } finally {
      if (shareFileInput.current) shareFileInput.current.value = '';
    }
  }

  function exportCsv(kind: 'matches' | 'statistics') {
    const content = kind === 'matches'
      ? buildMatchResultsCsv(matches)
      : buildPlayerStatisticsCsv(statistics);
    const name = kind === 'matches' ? 'nyan-jan-score-match-results.csv' : 'nyan-jan-score-player-statistics.csv';
    downloadFile(name, content, 'text/csv;charset=utf-8');
  }

  async function deleteMatch(match: Match) {
    const warning = match.status === 'IN_PROGRESS'
      ? '進行中の対局を破棄し、'
      : '';
    const accepted = window.confirm(
      `${warning}「${match.title}」と、関連するすべての半荘・局イベントを削除します。この操作は取り消せません。削除しますか？`,
    );
    if (!accepted) return;
    setError('');
    setStatus('');
    setBusy(true);
    try {
      await onDelete(match);
      setStatus(`「${match.title}」を削除しました。`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '対局を削除できませんでした。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold tracking-widest text-emerald-700">HISTORY & STATS</p>
          <h1 className="mt-1 text-3xl font-black text-emerald-950">対局履歴・戦績</h1>
        </div>
        <button type="button" onClick={onBack} className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 font-bold">トップへ戻る</button>
      </header>
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-4 font-bold text-red-800">{error}</p>}
      {status && <p role="status" className="mb-4 rounded-xl bg-emerald-50 p-4 font-bold text-emerald-900">{status}</p>}

      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black">個人戦績（精算済み半荘）</h2>
          <button type="button" onClick={() => exportCsv('statistics')} className="min-h-11 rounded-xl border px-4 font-bold">個人戦績CSV</button>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="bg-slate-100"><tr>{['名前', '対局数', '平均順位', '通算pt', 'トップ率', 'ラス率', '参加局', '和了/ツモ', '放銃', '和了率', '放銃率', 'リーチ率', '平均アガリ点'].map((label) => <th key={label} className="p-2">{label}</th>)}</tr></thead>
            <tbody>{statistics.map((player) => (
              <tr key={player.playerId} className="border-t border-slate-100">
                <th className="p-2">{player.name}</th><td className="p-2">{player.games}</td>
                <td className="p-2">{player.averageRank.toFixed(2)}</td><td className="p-2">{points(player.totalPoints)}</td>
                <td className="p-2">{percent(player.topRate)}</td><td className="p-2">{percent(player.lastRate)}</td>
                <td className="p-2">{player.rounds}</td><td className="p-2">{player.wins}/{player.tsumos}</td>
                <td className="p-2">{player.dealIns}</td><td className="p-2">{percent(player.winRate)}</td>
                <td className="p-2">{percent(player.dealInRate)}</td><td className="p-2">{percent(player.riichiRate)}</td>
                <td className="p-2">{!player.agariDataComplete ? '記録不足' : player.averageAgariPoints === null ? '—' : `${Math.round(player.averageAgariPoints).toLocaleString('ja-JP')}点`}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      <section className="mt-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black">対局履歴</h2>
          <button type="button" onClick={() => exportCsv('matches')} className="min-h-11 rounded-xl border px-4 font-bold">対局結果CSV</button>
        </div>
        {matches.length === 0 ? <p className="mt-3 text-slate-600">保存された対局はありません。</p> : (
          <div className="mt-4 space-y-3">
            {matches.map((match) => (
              <details key={match.id} className="rounded-xl border border-slate-200 p-4">
                <summary className="cursor-pointer font-bold">{match.title} ・ {match.status === 'FINISHED' ? '終了' : '進行中'} ・ {new Date(match.createdAt).toLocaleString('ja-JP')}</summary>
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" disabled={busy} onClick={() => void copySummary(match)}
                      className="min-h-10 rounded-lg border px-3 text-sm font-bold disabled:opacity-50">LINE用結果をコピー</button>
                    <button type="button" disabled={busy} onClick={() => void exportMatch(match)}
                      className="min-h-10 rounded-lg border px-3 text-sm font-bold disabled:opacity-50">この対局のJSONを保存</button>
                    <button type="button" disabled={busy} onClick={() => void deleteMatch(match)}
                      className="min-h-10 rounded-lg border border-red-300 bg-red-50 px-3 text-sm font-bold text-red-800 disabled:opacity-50">
                      対局と関連記録を削除
                    </button>
                  </div>
                  {match.halfGames.map((halfGame) => (
                    <section key={halfGame.id} className="rounded-lg bg-slate-50 p-3">
                      <h3 className="font-bold">第{halfGame.number}半荘 ・ {halfGame.status === 'SETTLED' ? '精算済み' : '進行中'}</h3>
                      {halfGame.settlement && (
                        <ol className="mt-2 grid gap-1 sm:grid-cols-2">
                          {halfGame.settlement.results.map((result) => (
                            <li key={result.playerId} className="flex justify-between gap-3">
                              <span>{result.rank}位 {result.name} ・ {result.finalScore.toLocaleString('ja-JP')}点</span>
                              <strong className={result.totalPoints < 0 ? 'text-red-700' : 'text-emerald-700'}>{points(result.totalPoints)}</strong>
                            </li>
                          ))}
                        </ol>
                      )}
                      <p className="mt-2 text-sm text-slate-600">局イベント: {(eventsByHalf.get(halfGame.id) ?? []).length}件</p>
                      <details className="mt-2 rounded-lg border border-slate-200 bg-white p-3">
                        <summary className="cursor-pointer font-semibold">イベント履歴を表示</summary>
                        {(eventsByHalf.get(halfGame.id) ?? []).length === 0 ? (
                          <p className="mt-2 text-sm text-slate-600">記録されたイベントはありません。</p>
                        ) : (
                          <ol className="mt-3 space-y-3">
                            {(eventsByHalf.get(halfGame.id) ?? []).map((event) => (
                              <li key={event.id} className="rounded-lg border border-slate-200 p-3">
                                <div className="flex flex-wrap justify-between gap-2">
                                  <strong>{event.description}</strong>
                                  <time className="text-sm text-slate-500">{new Date(event.occurredAt).toLocaleString('ja-JP')}</time>
                                </div>
                                <p className="mt-1 text-sm text-slate-600">
                                  前: {eventStateLabel(event.before.players, event.before.dealerIndex, event.before.roundWind, event.before.roundNumber, event.before.honba, event.before.kyotaku)}
                                  {' → '}
                                  後: {eventStateLabel(event.after.players, event.after.dealerIndex, event.after.roundWind, event.after.roundNumber, event.after.honba, event.after.kyotaku)}
                                </p>
                                <p className="mt-1 text-sm font-semibold text-slate-700">
                                  点数変動: {Object.entries(event.scoreDeltas).filter(([, delta]) => delta !== 0).map(([playerId, delta]) => {
                                    const player = event.after.players.find((candidate) => candidate.id === playerId)
                                      ?? event.before.players.find((candidate) => candidate.id === playerId);
                                    return `${player?.name ?? playerId} ${delta > 0 ? '+' : ''}${delta.toLocaleString('ja-JP')}点`;
                                  }).join('、') || 'なし'}
                                </p>
                              </li>
                            ))}
                          </ol>
                        )}
                      </details>
                    </section>
                  ))}
                </div>
              </details>
            ))}
          </div>
        )}
      </section>

      <section className="mt-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <h2 className="text-xl font-black">対局の共有・読み込み</h2>
        <p className="mt-2 text-sm text-slate-600">LINE用の結果は復元できません。復元には共有JSONを使います。読み込みは、この端末の全対局・局記録・設定・名簿を消去し、共有された1対局に置き換えます。必要なデータは先に全件バックアップしてください。</p>
        {shareText && <label className="mt-3 block text-sm font-bold">LINE用結果（手動でもコピーできます）
          <textarea readOnly value={shareText} rows={6} className="mt-1 w-full rounded-lg border p-2 font-normal" />
        </label>}
        <label className="mt-3 block text-sm font-bold">対局共有JSONを貼り付け
          <textarea value={importText} onChange={(event) => setImportText(event.target.value)} rows={5}
            className="mt-1 w-full rounded-lg border p-2 font-normal" />
        </label>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" disabled={busy || !importText.trim()} onClick={() => void importMatch(importText)}
            className="min-h-11 rounded-xl border px-4 font-bold disabled:opacity-50">貼り付けたJSONを読み込む</button>
          <button type="button" disabled={busy} onClick={() => shareFileInput.current?.click()}
            className="min-h-11 rounded-xl border px-4 font-bold disabled:opacity-50">対局JSONファイルを読み込む</button>
          <input ref={shareFileInput} type="file" accept=".json,.txt,application/json,text/plain" className="hidden"
            onChange={(event) => void importMatchFile(event.target.files?.[0])} />
        </div>
      </section>

      <section className="mt-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <h2 className="text-xl font-black">バックアップ・復元</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">JSONには全対局・半荘・局イベント・設定が含まれます。復元すると現在の保存データはすべて置き換わります。ブラウザーデータの消去に備えて定期的に保存してください。</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={() => void exportBackup()} className="min-h-12 rounded-xl bg-emerald-700 px-5 font-bold text-white disabled:opacity-50">JSONを保存</button>
          <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className="min-h-12 rounded-xl border px-5 font-bold disabled:opacity-50">JSONから復元</button>
          <input ref={fileInput} type="file" accept="application/json,.json" className="hidden"
            onChange={(event) => void importBackup(event.target.files?.[0])} />
        </div>
        {busy && <p className="mt-3" role="status">復元中…</p>}
      </section>
    </main>
  );
}

function eventStateLabel(
  players: RoundEvent['before']['players'],
  dealerIndex: number,
  roundWind: number,
  roundNumber: number,
  honba: number,
  kyotaku: number,
): string {
  const winds = ['東', '南', '西'];
  return `${winds[roundWind] ?? '?'}${roundNumber}局・親${players[dealerIndex]?.name ?? '不明'}・${honba}本場・供託${kyotaku}本`;
}
