import type { Transition, Variants } from 'framer-motion';

export const EASE_IN_OUT: [number, number, number, number] = [0.4, 0, 0.2, 1];

export const VIEWPORT_CONFIG = {
  once: true,
  amount: 0.15,
} as const;

export const hoverTransition: Transition = {
  duration: 0.28,
  ease: EASE_IN_OUT,
};

export const hoverLift = {
  y: -5,
  transition: hoverTransition,
};

export const hoverScale = {
  scale: 1.02,
  transition: hoverTransition,
};

export const tapPress = {
  scale: 0.98,
  transition: { duration: 0.14, ease: EASE_IN_OUT },
};

export const fadeUpVariants: Variants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: EASE_IN_OUT },
  },
};

export const staggerContainerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.07,
      delayChildren: 0.05,
    },
  },
};

export const cardItemVariants: Variants = {
  hidden: { opacity: 0, y: 18, scale: 0.98 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.42, ease: EASE_IN_OUT },
  },
};
