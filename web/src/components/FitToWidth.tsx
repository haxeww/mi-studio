import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Scales fixed-width content (the A4 invoice) down to the available width. */
export function FitToWidth({ width = 794, max = 1, children, className }: { width?: number; max?: number; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(Math.min(max, Math.max(0.2, el.clientWidth / width)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, max]);
  return (
    <div ref={ref} className={className} style={{ width: '100%' }}>
      <div style={{ zoom: scale, width }}>{children}</div>
    </div>
  );
}
