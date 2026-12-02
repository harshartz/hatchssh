/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        nex: {
          bg: "#0B1020",
          sidebar: "#10182B",
          card: "#151F35",
          border: "#1E293B",
          primary: "#5865F2",
          secondary: "#7C3AED",
          accent: "#00C2FF",
          success: "#22C55E",
          warning: "#F59E0B",
          error: "#EF4444",
          text: "#F8FAFC",
          muted: "#94A3B8",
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
