import { createHash } from "node:crypto";

export const THEME_INIT_SCRIPT = `try{const t=localStorage.getItem("theme");if(t==="silk"||t==="dark"){document.documentElement.setAttribute("data-theme",t);const m=document.querySelector('meta[name="theme-color"]');if(m){m.setAttribute("content",t==="silk"?"#f9f6f2":"#0c0c0c")}}const c=localStorage.getItem("contrast");if(c==="high"||c==="normal"){document.documentElement.setAttribute("data-contrast",c)}}catch{}`;

export const THEME_INIT_SCRIPT_HASH =
  `sha256-${createHash("sha256").update(THEME_INIT_SCRIPT).digest("base64")}` as const;
