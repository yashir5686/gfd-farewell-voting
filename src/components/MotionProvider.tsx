"use client";

import { MotionConfig } from "framer-motion";

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.65, ease: [0.32, 0.72, 0, 1] }}>
      {children}
    </MotionConfig>
  );
}
