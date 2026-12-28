import { useLayoutEffect, useRef } from 'react';

export default function FittedText({ text: value }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const text = ref.current;
    const button = text?.parentElement;
    if (!text || !button) return;

    let active = true;
    const resize = () => {
      if (!active) return;
      const style = window.getComputedStyle(button);
      const width = button.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = button.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (width <= 0 || height <= 0) return;

      let low = 0;
      let high = height;
      for (let i = 0; i < 12; i += 1) {
        const size = (low + high) / 2;
        text.style.fontSize = `${size}px`;
        if (text.offsetWidth <= width && text.offsetHeight <= height) low = size;
        else high = size;
      }
      text.style.fontSize = `${low}px`;
    };

    resize();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resize);
    observer?.observe(button);
    window.addEventListener('resize', resize);
    void document.fonts?.ready.then(resize);
    document.fonts?.addEventListener('loadingdone', resize);
    return () => {
      active = false;
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      document.fonts?.removeEventListener('loadingdone', resize);
    };
  }, [value]);

  return <span ref={ref} className="seat-setup-fitted-text">{value}</span>;
}
