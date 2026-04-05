import React, { useEffect } from "react";
import { motion, useMotionValue, useTransform, animate } from "framer-motion";

export default function AnimatedCounter({ value }) {
  const count = useMotionValue(0);
  const rounded = useTransform(count, (v) => `$${Math.round(v).toLocaleString()}`);

  useEffect(() => {
    const controls = animate(count, value, { duration: 1.5, ease: "easeOut" });
    return controls.stop;
  }, [value, count]);

  return (
    <motion.span
      className="text-2xl font-bold tabular-nums"
      style={{ display: "inline-block", color: "var(--accent-primary)" }}
    >
      {rounded}
    </motion.span>
  );
}
