/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    // One step (+1px) larger than Tailwind's defaults for readability.
    fontSize: {
      xs: ["0.8125rem", { lineHeight: "1.125rem" }], // 13px (default 12)
      sm: ["0.9375rem", { lineHeight: "1.375rem" }], // 15px (default 14)
      base: ["1.0625rem", { lineHeight: "1.625rem" }], // 17px (default 16)
      lg: ["1.1875rem", { lineHeight: "1.75rem" }], // 19px (default 18)
      xl: ["1.3125rem", { lineHeight: "1.875rem" }], // 21px (default 20)
      "2xl": ["1.5625rem", { lineHeight: "2rem" }], // 25px (default 24)
      "3xl": ["1.9375rem", { lineHeight: "2.375rem" }], // 31px (default 30)
      "4xl": ["2.3125rem", { lineHeight: "2.5rem" }], // 37px (default 36)
    },
    extend: {
      colors: {
        nex: {
          bg: "rgb(var(--nex-bg) / <alpha-value>)",
          sidebar: "rgb(var(--nex-sidebar) / <alpha-value>)",
          card: "rgb(var(--nex-card) / <alpha-value>)",
          border: "rgb(var(--nex-border) / <alpha-value>)",
          primary: "rgb(var(--nex-primary) / <alpha-value>)",
          secondary: "rgb(var(--nex-secondary) / <alpha-value>)",
          accent: "rgb(var(--nex-accent) / <alpha-value>)",
          success: "rgb(var(--nex-success) / <alpha-value>)",
          warning: "rgb(var(--nex-warning) / <alpha-value>)",
          error: "rgb(var(--nex-error) / <alpha-value>)",
          text: "rgb(var(--nex-text) / <alpha-value>)",
          muted: "rgb(var(--nex-muted) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "ui-monospace", "monospace"],
      },
      transitionTimingFunction: {
        "out-soft": "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      transitionDuration: {
        DEFAULT: "180ms",
      },
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "view-in": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "pop-in": {
          from: { opacity: "0", transform: "translateY(8px) scale(0.97)" },
          to: { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "menu-in": {
          from: { opacity: "0", transform: "scale(0.95)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
        "tab-in": {
          from: { opacity: "0", transform: "translateY(-4px) scale(0.96)" },
          to: { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "row-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "pane-in": {
          from: { opacity: "0", transform: "scale(0.985)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
        "slide-down": {
          from: { opacity: "0", transform: "translateY(-100%)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "fade-in": "fade-in 160ms ease-out backwards",
        "view-in": "view-in 220ms cubic-bezier(0.22, 1, 0.36, 1) backwards",
        "pop-in": "pop-in 280ms cubic-bezier(0.34, 1.4, 0.64, 1) backwards",
        "row-in": "row-in 200ms cubic-bezier(0.22, 1, 0.36, 1) backwards",
        "pane-in": "pane-in 220ms cubic-bezier(0.22, 1, 0.36, 1) backwards",
        "menu-in": "menu-in 120ms cubic-bezier(0.22, 1, 0.36, 1) backwards",
        "tab-in": "tab-in 200ms cubic-bezier(0.22, 1, 0.36, 1) backwards",
        "slide-down": "slide-down 200ms cubic-bezier(0.22, 1, 0.36, 1) backwards",
      },
    },
  },
  plugins: [],
};
