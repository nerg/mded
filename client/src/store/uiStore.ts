import { create } from "zustand";

interface UIState {
  sidebarOpen: boolean;
  zenMode: boolean;
  toggleSidebar: () => void;
  toggleZen: () => void;
  exitZen: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  sidebarOpen: true,
  zenMode: false,
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleZen: () => set((s) => ({ zenMode: !s.zenMode })),
  exitZen: () => set({ zenMode: false }),
}));
