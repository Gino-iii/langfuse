"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  LanguageContext,
  normalizeLanguage,
  type Language,
} from "./index";

/**
 * 语言上下文 Provider。挂载于 _app 顶层。
 * 首帧固定使用默认语言（中文），挂载后再从 localStorage 读取用户偏好，
 * 从而避免 SSR/CSR 首帧不一致的水合告警。
 */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(DEFAULT_LANGUAGE);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored) setLangState(normalizeLanguage(stored));
  }, []);

  const value = useMemo(
    () => ({
      lang,
      setLang: (lng: Language) => {
        setLangState(lng);
        if (typeof window !== "undefined") {
          window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lng);
        }
      },
    }),
    [lang],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}
