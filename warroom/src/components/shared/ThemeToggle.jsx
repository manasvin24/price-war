import React from "react";
import { Sun, Moon } from "lucide-react";
import { motion } from "framer-motion";
import { useTheme } from "../../hooks/useTheme";

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const isDark = theme === "dark";

  return (
    <motion.button
      onClick={toggle}
      whileTap={{ scale: 0.92 }}
      className="relative flex items-center justify-center w-8 h-8 rounded-lg transition-all"
      style={{
        background: isDark ? "rgba(0,255,136,0.06)" : "rgba(0,153,204,0.08)",
        border: isDark ? "1px solid rgba(0,255,136,0.2)" : "1px solid rgba(0,153,204,0.2)",
        color: isDark ? "var(--accent-primary)" : "var(--neon-blue)",
      }}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
    >
      <motion.div
        key={theme}
        initial={{ rotate: -30, opacity: 0 }}
        animate={{ rotate: 0, opacity: 1 }}
        transition={{ duration: 0.2 }}
      >
        {isDark ? <Sun size={15} /> : <Moon size={15} />}
      </motion.div>
    </motion.button>
  );
}

export default ThemeToggle;
