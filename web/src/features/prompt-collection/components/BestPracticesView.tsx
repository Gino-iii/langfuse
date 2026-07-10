"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Star, StarOff } from "lucide-react";

import { api } from "@/src/utils/api";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  BEST_PRACTICE_TAG,
  STAGES,
} from "@/src/features/prompt-platform/taxonomy";
import { useTranslation } from "@/src/features/prompt-platform/i18n";

/**
 * 5.5 行业最佳实践沉淀 —— 浏览 + 沉淀/撤销。
 * 列表来自 promptCollection.list（每个名称最新版本）；
 * 「沉淀/移除」通过现有 prompts.updateTags 增删 best-practice 标签。
 */
export function BestPracticesView({ projectId }: { projectId: string }) {
  const { t } = useTranslation("promptPlatform");
  const [stage, setStage] = useState<string>("");
  const [search, setSearch] = useState("");
  const [onlyPromoted, setOnlyPromoted] = useState(true);

  const utils = api.useUtils();
  const list = api.promptCollection.list.useQuery({ projectId });
  // 服务端原子增删单个标签（避免全量 tags 读改写的并发覆盖）；
  // 本地乐观更新该行，失败回滚，settled 后与服务端对账
  const setBestPractice = api.promptCollection.setBestPractice.useMutation({
    onMutate: async (vars) => {
      await utils.promptCollection.list.cancel({ projectId });
      const prev = utils.promptCollection.list.getData({ projectId });

      const applyBestPracticeTag = (tags: string[]) => {
        const withoutTag = tags.filter((tag) => tag !== BEST_PRACTICE_TAG);
        return vars.promoted ? [...withoutTag, BEST_PRACTICE_TAG] : withoutTag;
      };

      utils.promptCollection.list.setData({ projectId }, (old) =>
        old?.map((p) =>
          p.name === vars.name
            ? { ...p, tags: applyBestPracticeTag(p.tags) }
            : p,
        ),
      );
      return { prev };
    },
    onError: (_err, _vars, mutateCtx) => {
      if (mutateCtx?.prev)
        utils.promptCollection.list.setData({ projectId }, mutateCtx.prev);
    },
    onSettled: () =>
      void utils.promptCollection.list.invalidate({ projectId }),
  });

  const rows = useMemo(() => {
    const data = list.data ?? [];
    return data.filter((p) => {
      if (onlyPromoted && !p.tags.includes(BEST_PRACTICE_TAG)) return false;
      if (stage && !p.name.startsWith(`${stage}/`)) return false;
      if (search && !p.name.toLowerCase().includes(search.toLowerCase()))
        return false;
      return true;
    });
  }, [list.data, stage, search, onlyPromoted]);

  const toggle = (name: string, tags: string[]) => {
    setBestPractice.mutate({
      projectId,
      name,
      promoted: !tags.includes(BEST_PRACTICE_TAG),
    });
  };

  return (
    <div className="flex max-w-5xl flex-col gap-4 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Star className="h-5 w-5" />
          {t("collection.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          按「收集 / 分析 / 生成」分类浏览，沉淀团队公认的高质量提示词。
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={stage === "" ? "default" : "outline"}
          size="sm"
          onClick={() => setStage("")}
        >
          全部
        </Button>
        {STAGES.map((s) => (
          <Button
            key={s.key}
            variant={stage === s.folder ? "default" : "outline"}
            size="sm"
            onClick={() => setStage(s.folder)}
          >
            {s.label}
          </Button>
        ))}
        <Input
          className="ml-2 h-8 w-56"
          placeholder="搜索提示词名称…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="ml-2 flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            checked={onlyPromoted}
            onChange={(e) => setOnlyPromoted(e.target.checked)}
          />
          仅显示已沉淀
        </label>
      </div>

      {list.isLoading ? (
        <div className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> 加载中…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-md border p-8 text-center text-sm text-muted-foreground">
          {onlyPromoted
            ? "暂无已沉淀的最佳实践。取消勾选「仅显示已沉淀」，为提示词点星即可沉淀。"
            : "没有匹配的提示词。"}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">名称</th>
                <th className="px-3 py-2 font-medium">标签</th>
                <th className="w-20 px-3 py-2 font-medium">最新版本</th>
                <th className="w-28 px-3 py-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const promoted = p.tags.includes(BEST_PRACTICE_TAG);
                return (
                  <tr key={p.id} className="border-t">
                    <td className="px-3 py-2">
                      <Link
                        className="hover:underline"
                        href={`/project/${projectId}/prompts/${p.name
                          .split("/")
                          .map(encodeURIComponent)
                          .join("/")}`}
                      >
                        {p.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {p.tags.map((tag) => (
                          <span
                            key={tag}
                            className={
                              "rounded-sm border px-1.5 py-0.5 text-xs " +
                              (tag === BEST_PRACTICE_TAG
                                ? "border-amber-500 text-amber-600"
                                : "text-muted-foreground")
                            }
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2">v{p.version}</td>
                    <td className="px-3 py-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={setBestPractice.isPending}
                        onClick={() => toggle(p.name, p.tags)}
                        title={promoted ? "移出最佳实践" : t("collection.promote")}
                      >
                        {promoted ? (
                          <StarOff className="mr-1 h-3.5 w-3.5" />
                        ) : (
                          <Star className="mr-1 h-3.5 w-3.5" />
                        )}
                        {promoted ? "移除" : "沉淀"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
