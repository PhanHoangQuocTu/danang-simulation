'use client';

import { motion, useReducedMotion } from 'framer-motion';
import type { ComponentProps } from 'react';

type FadeInProps = Omit<ComponentProps<typeof motion.div>, 'initial' | 'animate' | 'transition'> & {
  /** Rendered element. */
  as?: 'div' | 'section' | 'article' | 'ul' | 'li';
  delay?: number;
  duration?: number;
  /** Start offset in px (slides up while fading in). */
  y?: number;
};

/** Fade + slide-up on mount. Honours `prefers-reduced-motion` via `useReducedMotion`. */
export const FadeIn = ({ as = 'div', delay = 0, duration = 0.4, y = 12, children, ...props }: FadeInProps) => {
  const prefersReducedMotion = useReducedMotion();
  const Component = motion[as] as typeof motion.div;

  return (
    <Component
      initial={prefersReducedMotion ? false : { opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReducedMotion ? { duration: 0 } : { duration, delay, ease: 'easeOut' }}
      {...props}
    >
      {children}
    </Component>
  );
};
