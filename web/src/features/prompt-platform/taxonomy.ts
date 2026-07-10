/**
 * Prompt Engineering Platform — 分类体系 (taxonomy)
 *
 * 提示词库按「收集 / 分析 / 生成」三阶段做一级分类，二级为业务场景。
 * 约定：Prompt.name 采用 `${stageFolder}/${场景}/${标题}` 路径，
 * Langfuse 会把 name 中的 '/' 视为文件夹层级，天然支持按分类浏览。
 *
 * ⚠️ 同步锚点：scripts/prompt-platform/seed.mjs 顶部的 STAGE 常量
 * 硬编码了相同的阶段文件夹名（.mjs 无法 import 本 TS 文件）。
 * 修改 STAGES[].folder 时必须同步修改 seed.mjs，否则已种子的数据
 * 会脱离最佳实践库的分类筛选。
 */

export type StageKey = "collect" | "analyze" | "generate";

export interface Stage {
  key: StageKey;
  /** 一级文件夹名（中文，用于 Prompt.name 路径与 UI 展示） */
  folder: string;
  label: string;
  description: string;
}

export const STAGES: Stage[] = [
  {
    key: "collect",
    folder: "收集",
    label: "收集",
    description: "信息与素材采集：关键词、竞品、评论、需求、供应商询盘等",
  },
  {
    key: "analyze",
    folder: "分析",
    label: "分析",
    description: "对已收集数据做分析洞察：评论、竞品、销售、选品、广告等",
  },
  {
    key: "generate",
    folder: "生成",
    label: "生成",
    description: "内容与文案生成：Listing、A+、EDM、广告、差评回复、图像提示词等",
  },
];

/** 标记为「行业最佳实践沉淀」(5.5) 的受控标签 */
export const BEST_PRACTICE_TAG = "best-practice";
