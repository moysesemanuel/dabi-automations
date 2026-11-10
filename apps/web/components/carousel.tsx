"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Faixa horizontal de cartões com rolagem por setas (e por toque/teclado). Setas desativam nas pontas. */
export function Carousel({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const update = useCallback(() => {
    const el = ref.current; if (!el) return;
    setEdge({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    update();
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(update); ro.observe(el);
    return () => ro.disconnect();
  }, [update]);
  const go = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * Math.max(240, ref.current.clientWidth * 0.8), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return (
    <div className="carousel">
      <div className="carousel-nav">
        <button type="button" className="icon-btn" aria-label={`${label}: anterior`} disabled={edge.start} onClick={() => go(-1)}>‹</button>
        <button type="button" className="icon-btn" aria-label={`${label}: próximo`} disabled={edge.end} onClick={() => go(1)}>›</button>
      </div>
      <ul className="carousel-track" ref={ref} onScroll={update} aria-label={label} tabIndex={0}>{children}</ul>
    </div>
  );
}
