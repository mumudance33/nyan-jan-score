export function chooseRiichiSoundIndex(random: (values: Uint8Array) => Uint8Array = (values) => crypto.getRandomValues(values)): number {
  const values = new Uint8Array(1);
  do {
    random(values);
  } while (values[0] >= 255);
  return values[0] % 5;
}

export function prepareRiichiSound(url: string, onError?: () => void) {
  const audio = new Audio(url);
  audio.onerror = () => onError?.();
  audio.muted = true;
  audio.loop = true;
  const ready = audio.play().then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  return {
    async play() {
      const result = await ready;
      if (!result.ok) throw result.error;
      audio.currentTime = 0;
      audio.loop = false;
      audio.muted = false;
    },
    cancel() {
      audio.pause();
    },
  };
}
