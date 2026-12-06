import { useEffect, useRef, useState } from 'react';
import type { RoundState } from '../types/mahjong';
import { getCurrentSeatLabel } from '../utils/mahjongEngine';
import { rollDice } from '../utils/dice';
import { centerSeat } from '../utils/centerSeats';
import { chooseRiichiSoundIndex, prepareRiichiSound } from '../utils/riichiSound';

interface Props {
  state: RoundState;
  busy: boolean;
  locked: boolean;
  onWin: (id: string, angle: number) => void;
  onRiichi: (id: string, cancel: boolean) => Promise<void>;
  onDraw: () => void;
  onSettings: () => void;
}

export default function CenterTable({ state, busy, locked, onWin, onRiichi, onDraw, onSettings }: Props) {
  const [dice, setDice] = useState<[number, number] | null>(null);
  const [error, setError] = useState('');
  const [riichiEffect, setRiichiEffect] = useState<{ playerId: string; sequence: number } | null>(null);
  const soundUrls = useRef<string[] | null>(null);
  const soundLoadError = useRef(false);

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
      setDice(rollDice());
    } catch (cause) {
      setError(cause instanceof Error ? `サイコロを振れませんでした: ${cause.message}` : 'サイコロを振れませんでした。');
    }
  }

  return (
    <section className="center-table" aria-label="卓中央画面">
      {state.players.map((player, index) => {
        const declared = state.declaredRiichiPlayerIds?.includes(player.id) ?? false;
        const dealer = index === state.dealerIndex;
        const { position, rotation } = centerSeat(state.playerCount, index);
        return (
          <div className={`center-seat center-seat-${position}`} key={player.id}>
            <div className={`center-seat-content ${dealer ? 'center-dealer' : ''} ${declared ? 'center-riichi-active' : ''}`} style={{ transform: `translate(-50%, -50%) rotate(${rotation}deg)` }}>
              <div className="center-seat-heading"><span>{getCurrentSeatLabel(state, player.id)}{dealer ? '・親' : ''}</span>
                <button type="button" className="center-player-name" disabled={busy || locked} onClick={() => onWin(player.id, rotation)}>{player.name}</button>
              </div>
              <div className="center-score">{player.score.toLocaleString('ja-JP')}</div>
              <div className="center-player-actions">
                <button type="button" disabled={busy || locked} aria-pressed={declared} onClick={() => void declare(player.id, declared)}>{declared ? 'リーチ取消' : 'リーチ'}</button>
                <button type="button" disabled={busy || locked} onClick={() => onWin(player.id, rotation)}>和了</button>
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
        <strong className="center-round">{['東', '南', '西'][state.roundWind]}{state.roundNumber}局</strong>
        <span>本場 {state.honba}　供託 {state.kyotaku}</span>
        <button type="button" disabled={busy || locked} onClick={onDraw}>流局</button>
        <button type="button" onClick={roll} aria-label="サイコロを振る">🎲 {dice ? `${dice[0]} ・ ${dice[1]}` : 'サイコロ'}</button>
        <button type="button" onClick={onSettings}>設定・その他</button>
      </div>
      {error && <p role="alert" className="center-error">{error}</p>}
    </section>
  );
}
