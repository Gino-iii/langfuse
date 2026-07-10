import { z } from "zod";

import {
  createTRPCRouter,
  protectedProjectProcedure,
} from "@/src/server/api/trpc";
import { throwIfNoProjectAccess } from "@/src/features/rbac/utils/checkProjectAccess";
import { auditLog } from "@/src/features/audit-logs/auditLog";
import { promptChangeEventSourcing } from "@/src/features/prompts/server/promptChangeEventSourcing";
import {
  EvalTemplateType,
  createNumericEvalOutputDefinition,
} from "@langfuse/shared";
import { Prisma } from "@langfuse/shared/src/db";
import { PromptService, redis } from "@langfuse/shared/src/server";
import { BEST_PRACTICE_TAG } from "@/src/features/prompt-platform/taxonomy";

/**
 * 5.5 行业最佳实践沉淀（Prompt Collection）
 *
 * - list：按名称去重返回项目内提示词（每个名称取最新版本），供沉淀库浏览/筛选。
 *   打标/撤标复用现有 prompts.updateTags（自带缓存失效与审计），本路由只读。
 * - seedJudgeTemplates：一键预置 4 个跨境电商 LLM-as-judge 评审模板（5.4 配套）。
 *   provider/model 留空 = 运行时使用项目默认评估模型（与原生 createTemplate 的
 *   推荐形态一致）；不走 testModelCall，因此在尚未配置 LLM 密钥时也可预置。
 */

/** 预置的电商评审模板（LLM-as-judge，NUMERIC 0-1 分） */
const JUDGE_TEMPLATES: {
  name: string;
  description: string;
  prompt: string;
}[] = [
    {
      name: "ecom-listing-quality",
      description: "Listing 文案质量",
      prompt: [
        "你是资深亚马逊 Listing 评审专家。请评估下方生成结果的 Listing 文案质量：",
        "关键词覆盖、卖点清晰度、利益点表达、可读性与规范性（标题长度/五点结构）。",
        "",
        "输入（需求/上下文）：{{input}}",
        "生成结果：{{output}}",
        "",
        "给出 0 到 1 的连续分数（1 为最佳），并简要说明理由。",
      ].join("\n"),
    },
    {
      name: "ecom-brand-tone",
      description: "品牌调性合规",
      prompt: [
        "你是品牌管理专家。请评估生成结果是否符合品牌调性要求：",
        "语气一致性、用词风格、目标人群匹配度；是否存在与品牌形象冲突的表述。",
        "",
        "输入（需求/品牌要求）：{{input}}",
        "生成结果：{{output}}",
        "",
        "给出 0 到 1 的连续分数（1 为完全符合），并简要说明理由。",
      ].join("\n"),
    },
    {
      name: "ecom-policy-compliance",
      description: "平台政策合规",
      prompt: [
        "你是亚马逊平台政策合规审核员。请检查生成结果是否存在违规风险：",
        "夸大/绝对化宣传（如 best、No.1、治疗功效）、违禁词、侵权表述、",
        "虚假承诺（如保证退款）、诱导评价等。",
        "",
        "输入（需求/上下文）：{{input}}",
        "生成结果：{{output}}",
        "",
        "给出 0 到 1 的连续分数（1 为完全合规），并指出具体风险点。",
      ].join("\n"),
    },
    {
      name: "ecom-factual-consistency",
      description: "事实一致性",
      prompt: [
        "你是事实核查员。请评估生成结果与输入所给事实（规格、材质、功能、数据）",
        "是否一致：是否编造了输入中不存在的参数、功能或认证。",
        "",
        "输入（事实/上下文）：{{input}}",
        "生成结果：{{output}}",
        "",
        "给出 0 到 1 的连续分数（1 为完全一致无编造），并列出不一致之处。",
      ].join("\n"),
    },
  ];

export const promptCollectionRouter = createTRPCRouter({
  list: protectedProjectProcedure  // 5.5 行业最佳实践沉淀（Prompt Collection）
    .input(z.object({ projectId: z.string() }))
    .query(async ({ input, ctx }) => {
      throwIfNoProjectAccess({
        session: ctx.session,
        projectId: input.projectId,
        scope: "prompts:read",
      });

      // 每个名称取最新版本。用数据库端 DISTINCT ON：Prisma 的 distinct 是
      // 内存去重、take 却是 SQL LIMIT（按版本行数截断），版本总数 >500 的
      // 项目会静默丢失排序靠后的名称。
      const prompts = await ctx.prisma.$queryRaw<
        {
          id: string;
          name: string;
          version: number;
          type: string;
          tags: string[];
          labels: string[];
          updatedAt: Date;
        }[]
      >`
        SELECT DISTINCT ON (name)
          id, name, version, type, tags, labels, updated_at AS "updatedAt"
        FROM prompts
        WHERE project_id = ${input.projectId}
        ORDER BY name ASC, version DESC
        LIMIT 500`;

      return prompts;
    }),

  /**
   * 原子化地为某提示词（全部版本）打上/移除 best-practice 标签。
   * 用数据库端 array_append/array_remove 原子更新单个标签，避免
   * 客户端读-改-写全量 tags 数组时并发覆盖他人标签修改；
   * 其余（审计、缓存失效、webhook 事件）与原生 prompts.updateTags 管线对齐。
   */
  setBestPractice: protectedProjectProcedure
    .input(
      z.object({
        projectId: z.string(),
        name: z.string(),
        promoted: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // 权限：复用通用「对象打标」权限域 objects:tag，与原生 prompts.updateTags 同域，
      // 即凡是能给 prompt 改标签的人，就能推荐/取消最佳实践，不另设更细粒度。
      throwIfNoProjectAccess({
        session: ctx.session,
        projectId: input.projectId,
        scope: "objects:tag",
      });

      // 审计：只记录本次针对 best-practice 单个标签的切换（true=打标 / false=撤标），
      // 不像原生 updateTags 那样记录整个 tags 数组，聚焦表达"最佳实践状态"这一业务语义。
      await auditLog({
        session: ctx.session,
        resourceType: "prompt",
        resourceId: input.name,
        action: "updateTags",
        after: { [BEST_PRACTICE_TAG]: input.promoted },
      });

      // 数据库端原子更新：用 array_append / array_remove 在 SQL 层直接增删单个标签，
      // 规避客户端「读出全量 tags → 改 → 写回」模式下并发覆盖他人标签的问题。
      // WHERE 按 name 维度命中该提示词的全部版本，保证"是否最佳实践"跨版本一致；
      // 附加 NOT/ANY 守卫使重复打标/撤标成为幂等 no-op，不产生多余写入。
      if (input.promoted) {
        await ctx.prisma.$executeRaw`
          UPDATE prompts
          SET tags = array_append(tags, ${BEST_PRACTICE_TAG}), updated_at = NOW()
          WHERE project_id = ${input.projectId} AND name = ${input.name}
            AND NOT (${BEST_PRACTICE_TAG} = ANY(tags))`;
      } else {
        await ctx.prisma.$executeRaw`
          UPDATE prompts
          SET tags = array_remove(tags, ${BEST_PRACTICE_TAG}), updated_at = NOW()
          WHERE project_id = ${input.projectId} AND name = ${input.name}
            AND ${BEST_PRACTICE_TAG} = ANY(tags)`;
      }

      // 失效该项目的 prompt 缓存：PromptService 用 Redis epoch token 做命名空间轮转，
      // 旧 key 自然过期，后续 resolvePrompt 会从 DB 重新读取并重建缓存，避免读到旧 tags。
      const promptService = new PromptService(ctx.prisma, redis);
      await promptService.invalidateCache({ projectId: input.projectId });

      // 重新拉取该 name 下全部版本，逐版本触发变更事件，
      // 与原生 prompts.updateTags 的下游管线（webhook / 集成）对齐；
      // resolvePrompt 会解析引用图并附带最新 tags 一并发出。
      const prompts = await ctx.prisma.prompt.findMany({
        where: { projectId: input.projectId, name: input.name },
      });
      await Promise.all(
        prompts.map(async (prompt) =>
          promptChangeEventSourcing(
            await promptService.resolvePrompt(prompt),
            "updated",
            {
              id: ctx.session.user.id,
              name: ctx.session.user.name ?? null,
              email: ctx.session.user.email ?? null,
            },
          ),
        ),
      );
    }),

  seedJudgeTemplates: protectedProjectProcedure
    .input(z.object({ projectId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      throwIfNoProjectAccess({
        session: ctx.session,
        projectId: input.projectId,
        scope: "evalTemplate:CUD",
      });

      const created: string[] = [];
      const skipped: string[] = [];

      for (const tpl of JUDGE_TEMPLATES) {
        const existing = await ctx.prisma.evalTemplate.findFirst({
          where: { projectId: input.projectId, name: tpl.name },
          select: { id: true },
        });
        if (existing) {
          skipped.push(tpl.name);
          continue;
        }
        try {
          const created_ = await ctx.prisma.evalTemplate.create({
            data: {
              projectId: input.projectId,
              name: tpl.name,
              version: 1,
              type: EvalTemplateType.LLM_AS_JUDGE,
              prompt: tpl.prompt,
              // 留空 → 运行时使用项目默认评估模型
              provider: null,
              model: null,
              modelParams: undefined,
              vars: ["input", "output"],
              outputDefinition: createNumericEvalOutputDefinition({
                reasoningDescription:
                  "用一两句中文说明打分理由，指出主要问题或亮点。",
                scoreDescription: `0 到 1 的连续分数，1 表示${tpl.description}最佳。`,
              }),
            },
          });
          await auditLog({
            session: ctx.session,
            resourceType: "evalTemplate",
            resourceId: created_.id,
            action: "create",
            after: { name: tpl.name },
          });
          created.push(tpl.name);
        } catch (e) {
          // 并发（如双击按钮）时 findFirst 检查可能同时通过，
          // 依赖 @@unique([projectId, name, version]) 兜底，视为已存在
          if (
            e instanceof Prisma.PrismaClientKnownRequestError &&
            e.code === "P2002"
          ) {
            skipped.push(tpl.name);
            continue;
          }
          throw e;
        }
      }

      return { created, skipped };
    }),
});
