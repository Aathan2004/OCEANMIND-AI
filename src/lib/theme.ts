import { useEffect, useState } from "react";

/**
 * AquaIntel 3.0 theme infrastructure.
 * Themes are applied as classes on <html>. The preference is a non-sensitive UI
 * setting stored in this browser only.
 */
export type ThemeId = "ocean" | "navy" | "light";

export const THEMES: Array<{ id: ThemeId; name: string; description: string }> = [
  { id: "ocean", name: "Ocean Dark", description: "Default deep-ocean glass theme" },
  { id: "navy", name: "Deep Navy", description: "Darker, lower-glare navy for long sessions" },
  { id: "light", name: "Light Scientific", description: "Bright, high-contrast theme for print and daylight" },
];

const KEY = "aquaintel_theme";

export function getTheme(): ThemeId {
  if (typeof window === "undefined") return "ocean";
  try {
    const v = localStorage.getItem(KEY);
    return v === "navy" || v === "light" ? v : "ocean";
  } catch {
    return "ocean";
  }
}

export function applyTheme(t: ThemeId) {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.classList.toggle("light", t === "light");
  el.classList.toggle("theme-navy", t === "navy");
  el.style.colorScheme = t === "light" ? "light" : "dark";
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new CustomEvent("aquaintel-theme", { detail: t }));
}

/** Inline script run before paint to avoid a flash of the wrong theme. */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${KEY}");var e=document.documentElement;if(t==="light"){e.classList.add("light");e.style.colorScheme="light"}else{if(t==="navy")e.classList.add("theme-navy");e.style.colorScheme="dark"}}catch(_){}`;

/** Current theme, kept in sync with the theme switcher. */
export function useThemeId(): ThemeId {
  const [t, setT] = useState<ThemeId>("ocean");
  useEffect(() => {
    setT(getTheme());
    const on = (e: Event) => setT((e as CustomEvent<ThemeId>).detail);
    window.addEventListener("aquaintel-theme", on);
    return () => window.removeEventListener("aquaintel-theme", on);
  }, []);
  return t;
}
