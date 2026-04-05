/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        accent: {
          DEFAULT: "var(--accent-primary)",
          light: "var(--accent-glow)",
          muted: "var(--accent-muted)",
        },
        surface: {
          primary: "var(--bg-primary)",
          secondary: "var(--bg-secondary)",
          tertiary: "var(--bg-tertiary)",
        },
        pw: {
          bg: "var(--bg-primary)",
          surface: "var(--bg-secondary)",
          tertiary: "var(--bg-tertiary)",
          hover: "var(--bg-hover)",
          border: "var(--border-primary)",
          accent: "var(--accent-primary)",
          "accent-glow": "var(--accent-glow)",
          "accent-muted": "var(--accent-muted)",
          orange: "var(--color-orange)",
          pink: "var(--color-pink)",
          purple: "var(--color-purple)",
          amber: "var(--color-amber)",
          green: "var(--color-success)",
          yellow: "var(--color-warning)",
          red: "var(--color-danger)",
          info: "var(--color-info)",
          muted: "var(--text-muted)",
          text: "var(--text-primary)",
          "text-secondary": "var(--text-secondary)",
        },
      },
      fontFamily: {
        display: ["Satoshi", "Inter", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        body: ["Satoshi", "Inter", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
      },
      animation: {
        "pulse-glow": "pulseGlow 2s ease-in-out infinite",
        "counter-tick": "counterTick 0.3s ease-out",
      },
      keyframes: {
        pulseGlow: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.5" },
        },
        counterTick: {
          "0%": { transform: "scale(1.2)" },
          "100%": { transform: "scale(1)" },
        },
      },
    },
  },
  plugins: [],
};
