"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { FlaskConical, Loader2, Rocket, Scale } from "lucide-react";

import { api } from "@/src/utils/api";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
import { ZodModelConfig } from "@langfuse/shared";
import { useTranslation } from "@/src/features/prompt-platform/i18n";

/**
 * 5.4 Prompt A/B 评估启动器。
 * 选择：同名 Prompt 的两个版本 + 一个数据集 → 复用原生 experiments.createExperiment
 * 各建一个 DatasetRun（worker 队列执行）→ 深链到数据集 compare 页并排对比。
 * 模型统一使用项目默认评估模型（与增强器相同的前置要求）。
 */
export function AbExperimentLauncher({ projectId }: { projectId: string }) {
  const { t } = useTranslation("promptPlatform");
  const router = useRouter();

  const [promptName, setPromptName] = useState("");
  const [versionAId, setVersionAId] = useState("");
  const [versionBId, setVersionBId] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [baseName, setBaseName] = useState("");
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  const promptNames = api.prompts.allNames.useQuery({ projectId });  // 
  const versions = api.prompts.allVersions.useQuery(
    { projectId, name: promptName },
    { enabled: !!promptName },
  );
  const datasets = api.datasets.allDatasetMeta.useQuery({ projectId });
  const defaultModel = api.defaultLlmModel.fetchDefaultModel.useQuery({
    projectId,
  });

  const createExperiment = api.experiments.createExperiment.useMutation();
  const seedJudges = api.promptCollection.seedJudgeTemplates.useMutation();

  const versionOptions = useMemo(
    () =>
      (versions.data?.promptVersions ?? []).map((v) => ({
        id: v.id,
        label: `v${v.version}${v.labels.length ? ` (${v.labels.join(", ")})` : ""}`,
      })),
    [versions.data],
  );

  const modelReady = !!defaultModel.data;
  const canLaunch =  // 当promptName 不为空时，版本A和B不能相同，数据集不能为空，模型不能为空，启动器不能正在启动
    modelReady &&
    !!promptName &&
    !!versionAId &&
    !!versionBId &&
    versionAId !== versionBId &&
    !!datasetId &&
    !launching;

  const onLaunch = async () => {
    if (!canLaunch || !defaultModel.data) return;
    setLaunching(true);
    setLaunchError(null);

    const dm = defaultModel.data;
    const parsedParams = ZodModelConfig.safeParse(dm.modelParams);
    const modelConfig = {
      provider: dm.provider,
      model: dm.model,
      modelParams: parsedParams.success ? parsedParams.data : {},
    };
    const prefix =
      baseName.trim() ||
      `AB-${promptName.split("/").pop()}-${Date.now().toString(36)}`;
    const labelOf = (id: string) =>
      versionOptions.find((v) => v.id === id)?.label ?? id;
    const launchOne = (variant: "A" | "B", versionId: string) =>
      createExperiment.mutateAsync({
        projectId,
        name: `${prefix} ${variant}`,
        runName: `${prefix} ${variant} ${labelOf(versionId)}`,
        promptId: versionId,
        datasetId,
        modelConfig,
      });

    try {
      // compare 页按 runs 查询参数顺序展示，两次创建可安全并行
      const [runA, runB] = await Promise.all([
        launchOne("A", versionAId),
        launchOne("B", versionBId),
      ]);
      await router.push({
        pathname: `/project/${projectId}/datasets/${datasetId}/compare`,
        query: { runs: [runA.runId, runB.runId] },
      });
    } catch (e) {
      setLaunchError(e instanceof Error ? e.message : "启动失败，请重试。");
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Scale className="h-5 w-5" />
          {t("abtest.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          选择同一提示词的两个版本与一个数据集，分别生成 Dataset Run
          后并排对比输出与评分。
        </p>
      </div>

      {!modelReady && !defaultModel.isLoading && (
        <div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
          尚未设置默认评估模型：请先在「设置 → LLM Connections」添加密钥，
          并在「Evaluators → Default model」设置默认模型。
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1 text-sm md:col-span-2">
          <span className="font-medium">提示词</span>
          <Select
            value={promptName || undefined}
            onValueChange={(v) => {
              setPromptName(v);
              setVersionAId("");
              setVersionBId("");
              setLaunchError(null);
            }}
          >
            <SelectTrigger className="h-8">
              <SelectValue placeholder="选择提示词…" />
            </SelectTrigger>
            <SelectContent>
              {(promptNames.data ?? []).map((p) => (
                <SelectItem key={p.id} value={p.name}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium">版本 A</span>
          <Select
            key={`a-${promptName}`}
            value={versionAId || undefined}
            onValueChange={(v) => {
              setVersionAId(v);
              setLaunchError(null);
            }}
            disabled={!promptName}
          >
            <SelectTrigger className="h-8">
              <SelectValue placeholder="选择版本…" />
            </SelectTrigger>
            <SelectContent>
              {versionOptions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium">版本 B</span>
          <Select
            key={`b-${promptName}`}
            value={versionBId || undefined}
            onValueChange={(v) => {
              setVersionBId(v);
              setLaunchError(null);
            }}
            disabled={!promptName}
          >
            <SelectTrigger className="h-8">
              <SelectValue placeholder="选择版本…" />
            </SelectTrigger>
            <SelectContent>
              {versionOptions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium">数据集</span>
          <Select
            value={datasetId || undefined}
            onValueChange={(v) => {
              setDatasetId(v);
              setLaunchError(null);
            }}
          >
            <SelectTrigger className="h-8">
              <SelectValue placeholder="选择数据集…" />
            </SelectTrigger>
            <SelectContent>
              {(datasets.data ?? []).map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">实验名称前缀（可选）</span>
          <Input
            className="h-8"
            value={baseName}
            onChange={(e) => setBaseName(e.target.value)}
            placeholder="默认自动生成"
          />
        </label>
      </div>

      {versionAId && versionAId === versionBId && (
        <p className="text-sm text-destructive">版本 A 与 B 不能相同。</p>
      )}
      {(datasets.data ?? []).length === 0 && !datasets.isLoading && (
        <p className="text-sm text-muted-foreground">
          还没有数据集：请先在
          <Link
            className="mx-1 underline"
            href={`/project/${projectId}/datasets`}
          >
            Datasets
          </Link>
          创建测试数据集（含 input / expected output）。
        </p>
      )}

      <div>
        <Button onClick={onLaunch} disabled={!canLaunch}>
          {launching ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Rocket className="mr-1 h-4 w-4" />
          )}
          {t("abtest.launch")}
        </Button>
      </div>

      {launchError && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          {launchError}
        </div>
      )}

      <div className="mt-4 rounded-lg border p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <FlaskConical className="h-4 w-4" />
          电商评审模板（LLM-as-judge）
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          预置 4 个评审模板：Listing 质量 / 品牌调性合规 / 平台政策合规 /
          事实一致性。预置后在「Evaluators」为数据集运行挂载评估器即可自动打分。
        </p>
        <div className="mt-2 flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={seedJudges.isPending}
            onClick={() => seedJudges.mutate({ projectId })}
          >
            {seedJudges.isPending && (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            )}
            {t("abtest.seedJudges")}
          </Button>
          {seedJudges.data && (
            <span className="text-sm text-muted-foreground">
              新建 {seedJudges.data.created.length} 个，已存在{" "}
              {seedJudges.data.skipped.length} 个
            </span>
          )}
          {seedJudges.error && (
            <span className="text-sm text-destructive">
              {seedJudges.error.message}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
