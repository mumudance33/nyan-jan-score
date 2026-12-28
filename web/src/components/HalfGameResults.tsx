import { useState } from 'react';
import type { HalfGame, Match } from '../types/mahjong';

interface HalfGameResultsProps {
  match: Match;
  halfGame: HalfGame;
  busy: boolean;
  onNext: () => void;
  onFinish: () => Promise<void>;
  onBack: () => void;
}

function points(value: number): string {
  return `${value > 0 ? '+' : ''}${new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 }).format(value)}`;
}

export default function HalfGameResults({ match, halfGame, busy, onNext, onFinish, onBack }: HalfGameResultsProps) {
  const result = halfGame.settlement;
  const [error, setError] = useState('');

  if (!result) {
    return <main className="mx-auto max-w-3xl p-8"><p role="alert">精算結果が見つかりません。</p></main>;
  }

  async function finishMatch() {
    setError('');
    try {
      await onFinish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '対局を終了できませんでした。');
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="mb-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold tracking-widest text-emerald-700">SETTLEMENT</p>
            <h1 className="mt-1 text-3xl font-black text-emerald-950">{match.title} ・ 第{halfGame.number}半荘 精算結果</h1>
          </div>
          <button type="button" onClick={onBack} className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 font-bold">トップ</button>
        </div>
      </header>
      <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left">
            <thead className="bg-emerald-950 text-sm text-white">
              <tr><th className="p-3">順位・名前</th><th className="p-3">最終持ち点</th><th className="p-3">点棒差＋オカ</th><th className="p-3">ウマ</th><th className="p-3">端数調整</th><th className="p-3">合計</th></tr>
            </thead>
            <tbody>
              {result.results.map((player) => (
                <tr key={player.playerId} className="border-t border-slate-100">
                  <th className="p-3">{player.rank}位 {player.name}</th>
                  <td className="p-3 tabular-nums">{new Intl.NumberFormat('ja-JP').format(player.finalScore)}</td>
                  <td className={`p-3 font-bold tabular-nums ${player.scoreDiffPoints + player.okaPoints < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                    {points(player.scoreDiffPoints + player.okaPoints)}
                  </td>
                  <td className={`p-3 tabular-nums ${player.umaPoints < 0 ? 'text-red-700' : 'text-emerald-700'}`}>ウマ{points(player.umaPoints)}pt</td>
                  <td className="p-3 tabular-nums">{points(player.roundingAdjustment)}pt</td>
                  <td className={`p-3 text-lg font-black tabular-nums ${player.totalPoints < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{points(player.totalPoints)}pt</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 p-3 text-sm text-slate-600">精算後の供託: {result.remainingKyotaku}本</p>
      </section>

      {match.status === 'IN_PROGRESS' && (
        <section className="mt-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-col gap-3 sm:flex-row">
            <button type="button" disabled={busy} onClick={onNext}
              className="min-h-12 rounded-xl bg-emerald-700 px-5 font-bold text-white disabled:opacity-50">次の半荘へ</button>
            <button type="button" disabled={busy} onClick={() => void finishMatch()}
              className="min-h-12 rounded-xl border border-slate-300 px-5 font-bold disabled:opacity-50">この対局を終了</button>
          </div>
          {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 font-bold text-red-800">{error}</p>}
        </section>
      )}
    </main>
  );
}
