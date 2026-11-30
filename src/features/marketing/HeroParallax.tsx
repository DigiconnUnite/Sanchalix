"use client";

import { type ReactNode, useEffect, useRef } from "react";

const SINK = 0.85;

export function HeroParallax({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    const hero = el?.parentElement;
    // Browsers with scroll-driven animations run the effect in CSS on the compositor; JS here would only add lag.
    if (!el || !hero || CSS.supports("animation-timeline: view()")) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;

    const update = () => {
      frame = 0;
      if (reduce.matches) {
        el.style.translate = "";
        el.style.opacity = "";
        return;
      }
      const rect = hero.getBoundingClientRect();
      const travelled = Math.min(Math.max(0, -rect.top), rect.height);
      const p = travelled / rect.height;
      const fade = Math.min(1, Math.max(0, 1 - (p - 0.55) / 0.3));
      el.style.translate = `0 ${(travelled * SINK).toFixed(1)}px`;
      el.style.opacity = fade.toFixed(3);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    reduce.addEventListener("change", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      reduce.removeEventListener("change", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
