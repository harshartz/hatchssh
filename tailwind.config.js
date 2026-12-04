/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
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
    },
  },
  plugins: [],
};
