"use client";

import { Languages } from "lucide-react";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/src/components/ui/sidebar";
import { useTranslation } from "./index";

/**
 * 语言切换按钮（中文 <-> English），放置于侧边栏底部。
 * 使用侧边栏原生按钮样式，在收起(icon)模式下也能正常显示。
 */
export function LanguageSwitcher() {
  const { t, lang, setLang } = useTranslation("common");
  const next = lang === "zh" ? "en" : "zh";
  const currentLabel = lang === "zh" ? "中文" : "English";

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={t("switchLanguage")}
          onClick={() => setLang(next)}
        >
          <Languages className="h-4 w-4" />
          <span>{currentLabel}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
