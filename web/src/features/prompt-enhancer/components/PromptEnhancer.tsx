"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";

import { api } from "@/src/utils/api";
import { Button } from "@/src/components/ui/button";
import { Textarea } from "@/src/components/ui/textarea";
import { useCopyToClipboard } from "@/src/hooks/useCopyToClipboard";
import { useTranslation } from "@/src/features/prompt-platform/i18n";

/**
 * 5.2 自动正/负向提示词 —— 前端面板。
 * 输入草稿 → 调用 promptEnhancer.enhance → 展示 正向/负向/改进说明 三栏，支持复制。
 */
export function PromptEnhancer({ projectId }: { projectId: string }) {
  const { t } = useTranslation("promptPlatform");
  const [draft, setDraft] = useState("");
  const [instructions, setInstructions] = useState("");
  const [mode, setMode] = useState<"text" | "image">("text");

  const enhance = api.promptEnhancer.enhance.useMutation();  // 5.2 自动正/负向提示词
  const result = enhance.data;  // 5.2 自动正/负向提示词 结果

  const onRun = () => {
    if (!draft.trim() || enhance.isPending) return;
    enhance.mutate({
      projectId,
      draft,
      mode,
      instructions: instructions.trim() || undefined,
    });
  };

  return (
    <div className="flex max-w-5xl flex-col gap-4 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Sparkles className="h-5 w-5" />
          {t("enhancer.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("title")}</p>
      </div>

      <div className="flex gap-2">
        <Button
          variant={mode === "text" ? "default" : "outline"}
          size="sm"
          onClick={() => setMode("text")}
        >
          文本
        </Button>
        <Button
          variant={mode === "image" ? "default" : "outline"}
          size="sm"
          onClick={() => setMode("image")}
        >
          图像
        </Button>
      </div>

      <div className="flex flex-col gap-2">
        <label className="text-sm font-medium">{t("enhancer.draft")}</label>
        <Textarea
          rows={6}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            mode === "image"
              ? "描述你想要的图片（主体 / 场景 / 风格）…"
              : "粘贴或撰写你的草稿提示词…"
          }
        />
        <Textarea
          rows={2}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="可选：额外要求（品类 / 渠道 / 语气 / 语言等）"
        />
      </div>

      <div>
        <Button onClick={onRun} disabled={enhance.isPending || !draft.trim()}>
          {enhance.isPending ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="mr-1 h-4 w-4" />
          )}
          {t("enhancer.run")}
        </Button>
      </div>

      {enhance.error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          {enhance.error.message}
        </div>
      )}

      {result && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <ResultPanel title={t("enhancer.positive")} text={result.positive} />
          <ResultPanel title={t("enhancer.negative")} text={result.negative} />
          <ResultPanel title={t("enhancer.critique")} text={result.critique} />
        </div>
      )}
    </div>
  );
}
// 5.2 自动正/负向提示词 结果面板 
function ResultPanel({ title, text }: { title: string; text: string }) {
  // useCopyToClipboard 带非安全上下文(http)回退与临时成功状态
  const { copy, isCopied } = useCopyToClipboard();
  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <span className="text-sm font-medium">{title}</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void copy(text)}
          title="复制"
        >
          {isCopied ? (
            <Check className="h-3.5 w-3.5 text-green-600" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
      <pre className="whitespace-pre-wrap break-words p-3 text-sm">{text}</pre>
    </div>
  );
}
