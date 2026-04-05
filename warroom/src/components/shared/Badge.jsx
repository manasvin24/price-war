import React from "react";

const variants = {
  green:  { color: "var(--color-success)", bg: "rgba(22,163,74,0.08)",   border: "rgba(22,163,74,0.2)"   },
  yellow: { color: "var(--color-amber)",   bg: "rgba(255,140,66,0.08)",  border: "rgba(255,140,66,0.2)"  },
  red:    { color: "var(--color-danger)",  bg: "rgba(232,54,107,0.08)",  border: "rgba(232,54,107,0.2)"  },
  accent: { color: "var(--accent-primary)", bg: "rgba(255,92,0,0.08)",   border: "rgba(255,92,0,0.2)"    },
  muted:  { color: "var(--text-muted)",    bg: "rgba(0,0,0,0.03)",      border: "rgba(0,0,0,0.06)"      },
  purple: { color: "var(--color-purple)",  bg: "rgba(200,75,234,0.08)", border: "rgba(200,75,234,0.2)"  },
  info:   { color: "var(--color-purple)",  bg: "rgba(200,75,234,0.08)", border: "rgba(200,75,234,0.2)"  },
};

export default function Badge({ children, variant = "accent" }) {
  const v = variants[variant] || variants.accent;
  return (
    <span
      className="inline-flex items-center rounded px-2 py-0.5 text-xs font-bold tracking-wide uppercase"
      style={{ color: v.color, background: v.bg, border: `1px solid ${v.border}` }}
    >
      {children}
    </span>
  );
}
