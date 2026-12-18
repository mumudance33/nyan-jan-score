import { useEffect, useRef, useState } from 'react';
import DiceDisplay from './DiceDisplay';

const ROLL_DURATION = 1600;

interface Props {
  result: [number, number];
  onConfirm: () => void;
  onCancel: () => void;
}

export default function DiceDialog({ result, onConfirm, onCancel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [rolling, setRolling] = useState(true);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setRolling(false), reducedMotion ? 0 : ROLL_DURATION);
    return () => {
      window.clearTimeout(timer);
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog ref={dialogRef} className="dice-dialog" aria-labelledby="dice-dialog-title"
      onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <h2 id="dice-dialog-title">サイコロ</h2>
      <DiceDisplay result={result} rolling={rolling} />
      <p className="dice-result" role="status">{rolling ? 'サイコロを振っています…' : `${result[0]} ・ ${result[1]}`}</p>
      <div className="dice-dialog-actions">
        <button type="button" onClick={onCancel} autoFocus>キャンセル</button>
        <button type="button" onClick={onConfirm} disabled={rolling}>OK</button>
      </div>
    </dialog>
  );
}
