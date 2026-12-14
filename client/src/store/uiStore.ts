import { create } from "zustand";

/** Must match the `max-width` of the mobile media query in index.css. */
const MOBILE_QUERY = "(max-width: 768px)";

export function isMobileLayout(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches;
}

interface UIState {
  sidebarOpen: boolean;
  zenMode: boolean;
  toggleSidebar: () => void;
  /** On mobile the sidebar is an overlay drawer, so it gets out of the way
   * once the user has picked what to work on. No-op on desktop. */
  closeSidebarOnMobile: () => void;
  toggleZen: () => void;
  exitZen: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  sidebarOpen: !isMobileLayout(),
  zenMode: false,
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  closeSidebarOnMobile: () => {
    if (isMobileLayout()) set({ sidebarOpen: false });
  },
  toggleZen: () => set((s) => ({ zenMode: !s.zenMode })),
  exitZen: () => set({ zenMode: false }),
}));
