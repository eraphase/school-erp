import React, { createContext, useContext } from "react";

const palette = {
  mode: "light",
  statusBar: "dark",
  bg: "#ffffff",
  aurora: ["#ffffff", "#ffffff", "#ffffff"],
  blobs: ["transparent", "transparent", "transparent"],
  card: "#ffffff",
  cardBorder: "#e2e8f0",
  cardSoft: "#f8fafc",
  shadow: "#0f172a",
  shadowOpacity: 0.05,
  ink: "#111827",
  inkSoft: "#475569",
  inkFaint: "#64748b",
  inkLabel: "#334155",
  accent: "#2563eb",
  accentDeep: "#1d4ed8",
  tile: "#eff6ff",
  tileBorder: "#dbeafe",
  inputBg: "#ffffff",
  inputBorder: "#94a3b8",
  headerInk: "#111827",
  headerChipBg: "#ffffff",
};

const noop = () => {};
const ThemeContext = createContext({
  mode: "light",
  palette,
  setMode: noop,
  toggle: noop,
  isDark: false,
});

export function ThemeProvider({ children }) {
  return (
    <ThemeContext.Provider value={{ mode: "light", palette, setMode: noop, toggle: noop, isDark: false }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
