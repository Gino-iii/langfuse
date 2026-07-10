/**
 * Prompt Engineering Platform — 轻量 i18n（零依赖）
 *
 * 为什么自研而非引入 react-i18next：
 * 1) 本仓库锁定 pnpm@11.4.0 且对 next-auth 打了 patch；本机 pnpm/corepack 版本不匹配，
 *    新增依赖会触发依赖重解析并破坏该 patch。零依赖方案完全规避此风险，
 *    保持 frozen lockfile 不变（docker 构建与本地 dev 均不受影响）。
 * 2) 内部工具的 i18n 需求简单：key→文案 + 一个语言开关，无需 SSR/复数/格式化等重特性。
 * 如需更强能力，后续可平滑替换为 react-i18next（保持 useTranslation/t 的调用形态）。
 *
 * 用法：
 *   const { t } = useTranslation("nav");
 *   t("Prompts", { defaultValue: "Prompts" }); // 未翻译则回退英文/默认值，绝不报错
 */
import { createContext, useCallback, useContext } from "react";
import { resources, type AppResources } from "./resources";

export const SUPPORTED_LANGUAGES = ["zh", "en"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export type Namespace = keyof AppResources["zh"];

export const LANGUAGE_STORAGE_KEY = "pp-language";
/** 公司为中文团队，默认中文 */
export const DEFAULT_LANGUAGE: Language = "zh";

export function normalizeLanguage(lng: string | null | undefined): Language {
  return lng === "en" ? "en" : "zh";
}

export interface LanguageContextValue {
  lang: Language;
  setLang: (lng: Language) => void;
}

export const LanguageContext = createContext<LanguageContextValue>({
  lang: DEFAULT_LANGUAGE,
  setLang: () => {},
});

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

type TOptions = { defaultValue?: string };

/** 在命名空间对象内解析 key：先直接扁平命中（兼容含空格/点的字面标题），再按点路径回退 */
function resolve(nsObj: unknown, key: string): string | undefined {
  if (nsObj == null || typeof nsObj !== "object") return undefined;
  const flat = (nsObj as Record<string, unknown>)[key];
  if (typeof flat === "string") return flat;
  let cur: unknown = nsObj;
  for (const part of key.split(".")) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === "string" ? cur : undefined;
}

function translate(
  lang: Language,
  ns: Namespace,
  key: string,
  opts?: TOptions,
): string {
  const nsCurrent = (resources[lang] as Record<string, unknown>)?.[ns];
  const nsFallback = (resources.en as Record<string, unknown>)?.[ns];
  return (
    resolve(nsCurrent, key) ??
    resolve(nsFallback, key) ??
    opts?.defaultValue ??
    key
  );
}

/** 兼容 react-i18next 形态的翻译 hook */
export function useTranslation(ns: Namespace = "common") {
  const { lang, setLang } = useLanguage();
  const t = useCallback(
    (key: string, opts?: TOptions) => translate(lang, ns, key, opts),
    [lang, ns],
  );
  return { t, lang, setLang };
}
