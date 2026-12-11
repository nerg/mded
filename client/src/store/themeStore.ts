import { create } from "zustand";

export type ThemeName = "light" | "dark" | "dracula" | "nord" | "solarized";

export const THEMES: { id: ThemeName; label: string }[] = [
  { id: "light", label: "Clair" },
  { id: "dark", label: "Sombre" },
  { id: "dracula", label: "Dracula" },
  { id: "nord", label: "Nord" },
  { id: "solarized", label: "Solarized" },
];

interface ThemeState {
  theme: ThemeName;
  setTheme: (t: ThemeName) => void;
}

const STORAGE_KEY = "mded-theme";

function applyTheme(theme: ThemeName) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(STORAGE_KEY, theme);
}

const initial = (localStorage.getItem(STORAGE_KEY) as ThemeName | null) ?? "dark";
applyTheme(initial);

export const useThemeStore = create<ThemeState>((set) => ({
  theme: initial,
  setTheme: (t) => {
    applyTheme(t);
    set({ theme: t });
  },
}));
