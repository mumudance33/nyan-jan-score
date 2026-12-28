import { useEffect, useRef, useState } from 'react';
import type { ManualCorrection, RoundEvent, RoundPlayer, RoundState } from '../types/mahjong';
import { rollDice } from '../utils/dice';
import { centerSeat } from '../utils/centerSeats';
import { chooseRiichiSoundIndex, prepareRiichiSound } from '../utils/riichiSound';
import DiceDialog from './DiceDialog';
import FittedText from './FittedText';

interface Props {
  state: RoundState;
  rankedPlayers: RoundPlayer[];
  initialDealerId: string;
  winEvents: RoundEvent[];
  busy: boolean;
  locked: boolean;
  onWin: (id: string, angle: number, method: 'RON' | 'TSUMO') => void;
  onRiichi: (id: string, cancel: boolean) => Promise<void>;
  onCorrection: (correction: ManualCorrection) => Promise<void>;
  correctionLocked: boolean;
  onDraw: () => void;
  onSettings: () => void;
}

export default function CenterTable({ state, rankedPlayers, initialDealerId, winEvents, busy, locked, correctionLocked, onWin, onRiichi, onCorrection, onDraw, onSettings }: Props) {
  const [dice, setDice] = useState<[number, number] | null>(null);
  const [pendingDice, setPendingDice] = useState<[number, number] | null>(null);
  const [error, setError] = useState('');
  const [kyotakuChange, setKyotakuChange] = useState<1 | -1 | null>(null);
  const [riichiEffect, setRiichiEffect] = useState<{ playerId: string; sequence: number } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const soundUrls = useRef<string[] | null>(null);
  const soundLoadError = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const urls: string[] = [];
    soundUrls.current = null;
    soundLoadError.current = false;
    void Promise.all(Array.from({ length: 5 }, async (_, index) => {
      const response = await fetch(`${import.meta.env.BASE_URL}Riichi${index + 1}.mp3`, { signal: controller.signal });
      if (!response.ok) throw new Error(`音声の読み込みに失敗しました: ${response.status}`);
      const blob = await response.blob();
      if (!active) return '';
      const url = URL.createObjectURL(blob);
      urls.push(url);
      return url;
    })).then((loaded) => {
      if (active) soundUrls.current = loaded;
    }).catch((cause: unknown) => {
      if (!active) return;
      controller.abort();
      soundLoadError.current = true;
      console.error('Unable to load riichi sounds.', cause);
    });
    return () => {
      active = false;
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
      soundUrls.current = null;
    };
  }, []);

  useEffect(() => {
    if (!riichiEffect) return;
    const timer = window.setTimeout(() => setRiichiEffect(null), 2200);
    return () => window.clearTimeout(timer);
  }, [riichiEffect]);

  async function declare(id: string, cancel: boolean) {
    if (cancel && !window.confirm('リーチ宣言を取り消して1,000点を戻しますか？')) return;
    setError('');
    let sound: ReturnType<typeof prepareRiichiSound> | undefined;
    let soundError = '';
    if (!cancel) {
      try {
        const urls = soundUrls.current;
        if (urls) sound = prepareRiichiSound(urls[chooseRiichiSoundIndex()], () => {
          setError('リーチ音声を再生できませんでした。端末の音量と音声設定を確認してください。');
        });
        else soundError = soundLoadError.current ? 'リーチ音声を読み込めませんでした。' : 'リーチ音声の準備中です。';
      } catch (cause) {
        console.error('Unable to prepare riichi sound.', cause);
        soundError = 'リーチ音声を準備できませんでした。';
      }
    }
    try {
      await onRiichi(id, cancel);
      if (!cancel) {
        setRiichiEffect((current) => ({ playerId: id, sequence: (current?.sequence ?? 0) + 1 }));
        if (sound) {
          try {
            await sound.play();
          } catch (cause) {
            sound.cancel();
            console.error('Unable to play riichi sound.', cause);
            soundError = 'リーチ音声を再生できませんでした。端末の音量と音声設定を確認してください。';
          }
        }
        if (soundError) setError(soundError);
      } else {
        setRiichiEffect((current) => current?.playerId === id ? null : current);
      }
    } catch (cause) {
      sound?.cancel();
      setError(cause instanceof Error ? cause.message : 'リーチを記録できませんでした。');
    }
  }

  function roll() {
    setError('');
    try {
      setPendingDice(rollDice());
    } catch (cause) {
      setError(cause instanceof Error ? `サイコロを振れませんでした: ${cause.message}` : 'サイコロを振れませんでした。');
    }
  }

  async function correct(correction: ManualCorrection): Promise<boolean> {
    setError('');
    try {
      await onCorrection(correction);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '補正を保存できませんでした。');
      return false;
    }
  }

  async function correctKyotaku(playerId: string) {
    if (kyotakuChange === null) return;
    if (kyotakuChange < 0 && state.kyotaku - 1 < (state.declaredRiichiPlayerIds?.length ?? 0)) {
      setError('この局のリーチ棒はリーチ取消から戻してください。');
      return;
    }
    if (await correct({ kyotaku: kyotakuChange, scores: { [playerId]: -1000 * kyotakuChange } })) {
      setKyotakuChange(null);
    }
  }

  function changeCounter(key: 'honba' | 'kyotaku', delta: 1 | -1) {
    if (key === 'honba') {
      void correct({ honba: delta });
    } else {
      setError('');
      setKyotakuChange(delta);
    }
  }

  return (
    <section className="center-table" aria-label="卓中央画面">
    <aside className="center-history" aria-label="アガリ履歴" tabIndex={0}>
      <h2>アガリ履歴</h2>
      {winEvents.length === 0 ? <p>履歴なし</p> : (
        <ol>
          {winEvents.map((event) => (
            <li key={event.id}>
              <strong>{['東', '南', '西'][event.before.roundWind]}{event.before.roundNumber}局 {event.before.honba}本場</strong>
              {event.before.players.map((player) => {
                const recordedDelta = event.scoreDeltas[player.id];
                if (recordedDelta === undefined) return null;
                const delta = recordedDelta - (event.before.declaredRiichiPlayerIds?.includes(player.id) ? 1_000 : 0);
                if (!delta) return null;
                return <span key={player.id} className="center-history-score">
                  {' '}{player.name}
                  <span className={delta > 0 ? 'center-history-positive' : 'center-history-negative'}>
                    {delta > 0 ? '+' : '-'}{Math.abs(delta).toLocaleString('ja-JP')}
                  </span>
                </span>;
              })}
              {' '}<time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleTimeString('ja-JP', {
                hour: '2-digit', minute: '2-digit', hour12: false,
              })}</time>
            </li>
          ))}
        </ol>
      )}
    </aside>
      {state.players.map((player, index) => {
        const declared = state.declaredRiichiPlayerIds?.includes(player.id) ?? false;
        const dealer = index === state.dealerIndex;
        const rank = rankedPlayers.findIndex((candidate) => candidate.id === player.id);
        const topDifference = rankedPlayers[0].score - player.score;
        const nextDifference = rank > 0 ? rankedPlayers[rank - 1].score - player.score : undefined;
        const { position, rotation } = centerSeat(state.playerCount, index);
        return (
          <div className={`center-seat center-seat-${position}`} key={player.id}>
            <div className={`center-seat-content ${dealer ? 'center-dealer' : ''} ${declared ? 'center-riichi-active' : ''}`} style={{ transform: `translate(-50%, -50%) rotate(${rotation}deg)` }}>
              <div className="center-score-row">
                <div className="center-dealer-slot">
                  {player.id === initialDealerId && <span className="center-initial-dealer">起家</span>}
                </div>
                <div className="center-score">{player.score.toLocaleString('ja-JP')}</div>
                <div className="center-rank-slot">
                  {rank > 0 && <span className="center-rank">{rank + 1}位</span>}
                  {rank === 0 && <span className="center-top-badge">TOP</span>}
                </div>
              </div>
              <div className="center-seat-heading">
                <span className="center-player-name" title={player.name}>{dealer && '親 '}{player.name}</span>
                <p className="center-score-differences">
                  <span>トップ差 {topDifference.toLocaleString('ja-JP')}</span>
                  {nextDifference !== undefined && <span>次位差 {nextDifference.toLocaleString('ja-JP')}</span>}
                </p>
              </div>
              <div className="center-player-actions">
                <button type="button" disabled={busy || locked} aria-pressed={declared} onClick={() => void declare(player.id, declared)}><FittedText text={declared ? 'リーチ取消' : 'リーチ'} /></button>
                <button type="button" disabled={busy || locked} onClick={() => onWin(player.id, rotation, 'TSUMO')}><FittedText text="ツモ" /></button>
                <button type="button" disabled={busy || locked} onClick={() => onWin(player.id, rotation, 'RON')}><FittedText text="ロン" /></button>
              </div>
              {riichiEffect?.playerId === player.id && (
                <div key={riichiEffect.sequence} className="center-riichi-effect" role="status" aria-label={`${player.name}がリーチ`}>
                  <span aria-hidden="true">リーチ!</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
      <div className="center-controls">
        <div className="center-status">
          <div className="center-round-info">
            <strong className="center-round">{['東', '南', '西'][state.roundWind]}{state.roundNumber}局</strong>
            <div className="center-corrections">
              {([
                { label: '本場', value: state.honba, key: 'honba' },
                { label: '供託', value: state.kyotaku, key: 'kyotaku' },
              ] as const).map(({ label, value, key }) => (
                <div key={key} className="center-correction">
                  <button type="button" aria-label={`${label}を減らす`} disabled={busy || correctionLocked || value === 0}
                    onClick={() => changeCounter(key, -1)}>−</button>
                  <span>{label} {value}</span>
                  <button type="button" aria-label={`${label}を増やす`} disabled={busy || correctionLocked}
                    onClick={() => changeCounter(key, 1)}>＋</button>
                </div>
              ))}
            </div>
          </div>
          <time className="center-clock" aria-label="現在時刻" dateTime={now.toISOString()}>
            {now.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false })}
          </time>
        </div>
        <div className="center-actions">
          <button type="button" className="center-draw-button" disabled={busy || locked} onClick={onDraw}>流局</button>
          <button type="button" onClick={roll} aria-label="サイコロを振る">🎲 {dice ? `${dice[0]} ・ ${dice[1]}` : 'サイコロ'}</button>
          <button type="button" onClick={onSettings}>設定・その他</button>
        </div>
      </div>
      {error && kyotakuChange === null && <p role="alert" className="center-error">{error}</p>}
      {kyotakuChange !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <section role="dialog" aria-modal="true" aria-label="供託するプレーヤーを選択"
            className="w-full max-w-lg rounded-2xl bg-white p-5 text-slate-900">
            <h2 className="text-xl font-black">{kyotakuChange > 0 ? '誰から供託しますか？' : '誰に供託を戻しますか？'}</h2>
            <p className="mt-2">選んだプレーヤーの持ち点を{kyotakuChange > 0 ? '1,000点減らします' : '1,000点戻します'}。</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {state.players.map((player) => (
                <button key={player.id} type="button" disabled={busy} onClick={() => void correctKyotaku(player.id)}
                  className="min-h-12 rounded-xl border border-slate-300 px-3 font-bold">{player.name}</button>
              ))}
            </div>
            {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
            <button type="button" disabled={busy} onClick={() => { setKyotakuChange(null); setError(''); }}
              className="mt-3 min-h-11 rounded-xl border border-slate-300 px-4 font-bold">キャンセル</button>
          </section>
        </div>
      )}
      {pendingDice && <DiceDialog result={pendingDice} onCancel={() => setPendingDice(null)}
        onConfirm={() => { setDice(pendingDice); setPendingDice(null); }} />}
    </section>
  );
}
