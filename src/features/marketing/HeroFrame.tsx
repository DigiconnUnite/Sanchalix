'use client';

import { type ReactNode, useEffect, useRef } from 'react';

/**
 * Makes the hero exactly one screen tall (viewport minus the nav bar) and
 * cancels whatever padding ContentLayout puts above it, so the hero starts
 * directly under the nav and everything in it is visible without scrolling.
 */
export function HeroFrame({
  children,
  navHeight = 56, // height of your top navigation bar in px
  minHeight = 544, // never get shorter than this (very short windows scroll instead)
}: {
  children: ReactNode;
  navHeight?: number;
  minHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const fit = () => {
      // 1. reset, so we measure the natural position
      el.style.marginTop = '0px';
      el.style.marginBottom = '0px';

      // 2. one screen tall under the nav
      const height = `${Math.max(minHeight, window.innerHeight - navHeight)}px`;
      el.style.height = height;
      el.style.setProperty('--vw-hero-h', height);

      // 3. pull the hero up over the header padding above it
      const top = el.getBoundingClientRect().top + window.scrollY;
      const offset = Math.max(0, top - navHeight);
      el.style.marginTop = `${-offset}px`;

      // 4. pull the next section up over the padding below the hero
      const parent = el.parentElement;
      if (parent) {
        const gap = parent.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
        if (gap > 0) el.style.marginBottom = `${-gap}px`;
      }
    };

    fit();
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('resize', fit);
    };
  }, [navHeight, minHeight]);

  return (
    <div ref={ref} className="vw-hero">
      {children}
    </div>
  );
}
