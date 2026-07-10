import { z } from "zod";

import {
  createTRPCRouter,
  protectedProjectProcedure,
} from "@/src/server/api/trpc";
import { throwIfNoProjectAccess } from "@/src/features/rbac/utils/checkProjectAccess";
import {
  ChatMessageRole,
  ChatMessageType,
  InvalidRequestError,
  type ChatMessage,
} from "@langfuse/shared";
import {
  fetchLLMCompletion,
  DefaultEvalModelService,
} from "@langfuse/shared/src/server";

/**
 * 5.2 自动正/负向提示词（Prompt Enhancer）
 *
 * 复用项目「默认模型」(DefaultEvalModelService) 与 fetchLLMCompletion，
 * 通过元提示词（meta-prompt）+ 结构化输出，把用户草稿增强为：
 *   positive（增强后的正向提示词） / negative（负向约束） / critique（改进说明）
 * 文本与图像两种模式。结果可在前端一键复制或另存为 Prompt 版本。
 */

const EnhanceResultSchema = z.object({
  positive: z.string(),
  negative: z.string(),
  critique: z.string(),
});
export type EnhanceResult = z.infer<typeof EnhanceResultSchema>;

const enhanceInput = z.object({
  projectId: z.string(),
  draft: z.string().min(1).max(20000),
  mode: z.enum(["text", "image"]).default("text"),
  instructions: z.string().max(2000).optional(),  // 额外要求
});

function buildMessages(
  mode: "text" | "image",
  draft: string,
  instructions?: string,
): ChatMessage[] {
  const extra = instructions ? `\n\n额外要求：${instructions}` : "";

  const system =
    mode === "image"
      ? [
        "你是资深 AI 绘图（Stable Diffusion / Midjourney 风格）提示词专家，服务于亚马逊跨境电商团队。",
        "根据用户的图像需求，输出三部分：",
        "1) positive：英文正向出图提示词，逗号分隔的关键词，覆盖主体、风格、构图、光照、材质、画质（如 4k, high detail）；",
        "2) negative：英文负向提示词，排除低质与常见缺陷（如 lowres, blurry, watermark, text, deformed, extra objects）；",
        "3) critique：中文，简要说明思路并给出建议参数（如模型、尺寸、采样步数）。",
        "以 JSON 返回，键为 positive、negative、critique。",
      ].join("\n")
      : [
        "你是资深提示词工程专家，服务于亚马逊跨境电商团队。",
        "根据用户提供的『草稿提示词』，输出三部分：",
        "1) positive：增强后的高质量提示词——清晰的角色、目标、上下文、约束、输出格式，必要时含变量占位（{{变量}}）与示例；",
        "2) negative：负向/约束清单——需要避免或禁止的内容（如夸大宣传、违规用词、跑题、泄露隐私、编造事实）；",
        "3) critique：对草稿的简要改进说明。",
        "全部使用中文（提示词正文可含必要的英文术语）。以 JSON 返回，键为 positive、negative、critique。",
      ].join("\n");

  const user =
    (mode === "image" ? `图像需求：\n${draft}` : `草稿提示词：\n${draft}`) +
    extra +
    "\n\n只输出一个 JSON 对象（不要 markdown 代码块、不要额外解释文字），" +
    "包含三个字符串字段：positive、negative、critique。";

  return [
    { type: ChatMessageType.System, role: ChatMessageRole.System, content: system },
    { type: ChatMessageType.User, role: ChatMessageRole.User, content: user },
  ];
}

/**
 * 从模型的纯文本输出中稳健解析出 { positive, negative, critique }。
 * 兼容：直接 JSON、被 ```json 包裹、前后带解释文字等情况。
 * 不依赖 provider 侧结构化输出（DeepSeek/LiteLLM 等 OpenAI 兼容网关不一定支持）。
 */
function parseEnhanceResult(raw: string): EnhanceResult | null {
  if (!raw) return null;
  const tryParse = (s: string) => {
    try {
      return EnhanceResultSchema.parse(JSON.parse(s));
    } catch {
      return null;
    }
  };
  // 1) 直接解析
  const direct = tryParse(raw.trim());
  if (direct) return direct;
  // 2) 去掉 ```json ... ``` 代码块围栏
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) {
    const inner = tryParse(fence[1].trim());
    if (inner) return inner;
  }
  // 3) 截取第一个 { 到最后一个 }
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const slice = tryParse(raw.slice(start, end + 1));
    if (slice) return slice;
  }
  return null;
}

export const promptEnhancerRouter = createTRPCRouter({
  enhance: protectedProjectProcedure
    .input(enhanceInput)
    .mutation(async ({ input, ctx }): Promise<EnhanceResult> => {
      throwIfNoProjectAccess({
        session: ctx.session,
        projectId: input.projectId,
        scope: "prompts:CUD",
      });

      const modelConfig = await DefaultEvalModelService.fetchValidModelConfig(
        input.projectId,
      );
      if (!modelConfig.valid) {
        throw new InvalidRequestError(
          `${modelConfig.error}。请先在「设置 → LLM Connections」添加模型密钥，` +
          `并在「Evaluators → Default model」设置默认模型后再使用增强器。`,
        );
      }

      const { provider, model, modelParams, apiKey } = modelConfig.config;
      // 注意：fetchValidModelConfig 返回的 config 在运行时不带 adapter
      // （其类型守卫声明了 adapter 却未真正赋值），真正的 adapter 在 LLM 连接记录上。
      const adapter = apiKey.adapter;

      // 用纯文本补全 + 手动解析 JSON（不依赖 provider 侧结构化输出，
      // 兼容 DeepSeek / LiteLLM 等 OpenAI 兼容网关）。
      let raw: string;
      try {
        const completion = await fetchLLMCompletion({  // 5.2 自动正/负向提示词 调用模型
          llmConnection: apiKey,
          messages: buildMessages(input.mode, input.draft, input.instructions),
          modelParams: { provider, adapter, model, ...(modelParams ?? {}) },
          streaming: false,
        });
        raw = typeof completion === "string" ? completion : completion.text;
      } catch (err) {
        // 5xx 的 message 会被 tRPC 中间件对客户端屏蔽，故包装为 400 的
        // BaseError（InvalidRequestError），把真实的模型/网关报错透传到前端。
        const message = err instanceof Error ? err.message : String(err);
        throw new InvalidRequestError(`模型调用失败：${message}`);
      }

      const parsed = parseEnhanceResult(raw);
      if (!parsed) {
        throw new InvalidRequestError(
          "模型未返回可解析的 JSON。原始输出片段：" + raw.slice(0, 300),
        );
      }
      return parsed;
    }),
});
