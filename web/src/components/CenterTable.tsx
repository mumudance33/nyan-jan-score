import { useState } from 'react';
import type { RoundState } from '../types/mahjong';
import { getCurrentSeatLabel } from '../utils/mahjongEngine';
import { rollDice } from '../utils/dice';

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
  const angles = state.playerCount === 4 ? [0, 90, 180, 270] : [0, 90, 270];
  const positions = state.playerCount === 4 ? ['bottom', 'right', 'top', 'left'] : ['bottom', 'right', 'left'];

  function speakRiichi() {
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setError('音声読み上げに対応していないため、リーチ音声を再生できません。');
      return;
    }
    const utterance = new SpeechSynthesisUtterance('リーチ');
    utterance.lang = 'ja-JP';
    utterance.onerror = () => setError('リーチ音声を再生できませんでした。端末の音量と音声設定を確認してください。');
    window.speechSynthesis.speak(utterance);
  }

  async function declare(id: string, cancel: boolean) {
    if (cancel && !window.confirm('リーチ宣言を取り消して1,000点を戻しますか？')) return;
    setError('');
    try {
      await onRiichi(id, cancel);
      if (!cancel) speakRiichi();
    } catch (cause) {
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
        return (
          <div className={`center-seat center-seat-${positions[index]}`} key={player.id}>
            <div className={`center-seat-content ${dealer ? 'center-dealer' : ''}`} style={{ transform: `translate(-50%, -50%) rotate(${angles[index]}deg)` }}>
              <div className="center-seat-heading"><span>{getCurrentSeatLabel(state, player.id)}{dealer ? '・親' : ''}</span>
                <button type="button" className="center-player-name" disabled={busy || locked} onClick={() => onWin(player.id, angles[index])}>{player.name}</button>
              </div>
              <div className="center-score">{player.score.toLocaleString('ja-JP')}</div>
              <div className="center-player-actions">
                <button type="button" disabled={busy || locked} aria-pressed={declared} onClick={() => void declare(player.id, declared)}>{declared ? 'リーチ取消' : 'リーチ'}</button>
                <button type="button" disabled={busy || locked} onClick={() => onWin(player.id, angles[index])}>和了</button>
              </div>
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
