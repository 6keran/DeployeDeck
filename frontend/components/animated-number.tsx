"use client";

import { useEffect, useRef } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";

export default function AnimatedNumber({
  value,
  className = "",
}: {
  value: number;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  const motionValue = useMotionValue(0);
  const initialised = useRef(false);
  const display = useTransform(motionValue, (latest) =>
    Math.round(latest).toLocaleString(),
  );

  useEffect(() => {
    if (reducedMotion) {
      motionValue.set(value);
      return;
    }

    const controls = animate(motionValue, value, {
      duration: initialised.current ? 0.45 : 0.7,
      ease: [0.22, 1, 0.36, 1],
    });
    initialised.current = true;

    return () => controls.stop();
  }, [motionValue, reducedMotion, value]);

  return <motion.span className={className}>{display}</motion.span>;
}
