/**
 * 提示词工程平台 — 种子脚本 (P1)
 *
 * 通过 Langfuse 公开 API 创建「收集 / 分析 / 生成」分类下的起步模板，
 * 演示 5.1（分类模板库）与 5.5（best-practice 沉淀）的骨架。
 * 依赖零（使用 Node 内置 fetch，Node >= 18）。
 *
 * 用法（PowerShell，容器已在 3001 端口运行）：
 *   node scripts/prompt-platform/seed.mjs
 * 可选环境变量覆盖：
 *   $env:LF_BASE_URL="http://localhost:3001"
 *   $env:LF_PUBLIC_KEY="pk-lf-..."; $env:LF_SECRET_KEY="sk-lf-..."
 * 默认值与 .env 中的 LANGFUSE_INIT_* 一致。
 */

const BASE_URL = process.env.LF_BASE_URL || "http://localhost:3001";
const PUBLIC_KEY = process.env.LF_PUBLIC_KEY || "pk-lf-prompt-platform-0001";
const SECRET_KEY = process.env.LF_SECRET_KEY || "sk-lf-prompt-platform-0001";

/**
 * ⚠️ 同步锚点：与 web/src/features/prompt-platform/taxonomy.ts 的
 * STAGES[].folder 保持一致（.mjs 无法 import TS）。两边同改。
 * main() 会校验所有种子名称落在这些目录下，漂移时报错而非静默错位。
 */
const STAGE_FOLDERS = ["收集", "分析", "生成"];

const auth = "Basic " + Buffer.from(`${PUBLIC_KEY}:${SECRET_KEY}`).toString("base64");

/** 起步模板：name = 阶段中文文件夹 / 场景 / 标题（变量用 {{var}}） */
const PROMPTS = [
  // ───────── 收集 ─────────
  {
    name: "收集/关键词调研/亚马逊关键词头脑风暴",
    tags: ["amazon", "best-practice"],
    prompt:
      "你是亚马逊跨境电商关键词研究专家。请针对产品「{{product}}」（品类：{{category}}，目标站点：{{marketplace}}）生成关键词清单：\n1. 10 个高相关核心词\n2. 15 个长尾词（含使用场景/痛点）\n3. 5 个竞品/品牌相关词（如适用）\n以表格输出：关键词 | 类型 | 预估搜索意图。仅输出与产品强相关的词。",
  },
  {
    name: "收集/竞品采集/竞品Listing要素提取",
    tags: ["amazon"],
    prompt:
      "从下列竞品 Listing 原文中提取结构化信息：标题、五点卖点、主要材质/规格、价格区间、差异化卖点。以 JSON 输出。竞品原文：\n{{competitor_listing}}",
  },
  {
    name: "收集/评论采集/评论要点抽取",
    tags: ["amazon"],
    prompt:
      "从下列用户评论中抽取：好评点、差评点、被提及的使用场景、被提及的竞品。以 JSON 输出。评论：\n{{reviews}}",
  },
  {
    name: "收集/供应商询盘/1688供应商询价邮件",
    tags: ["邮件"],
    prompt:
      "以专业采购口吻撰写一封中文询价邮件，向供应商询问产品「{{product}}」的：起订量、单价阶梯、打样费、交期、认证（{{certifications}}）。语气礼貌、条理清晰。",
  },

  // ───────── 分析 ─────────
  {
    name: "分析/评论分析/差评根因分析",
    tags: ["amazon", "best-practice"],
    prompt:
      "你是资深产品运营。基于以下差评，归纳 Top5 差评主题及各自占比，并给出针对性的产品/文案改进建议。差评数据：\n{{negative_reviews}}",
  },
  {
    name: "分析/竞品分析/竞品优劣势SWOT",
    tags: ["amazon"],
    prompt:
      "对比本品与竞品，从价格、卖点、评分、评论量、图片质量维度做 SWOT 分析，并给出 3 条可执行打法。\n本品：{{our_product}}\n竞品：{{competitors}}",
  },
  {
    name: "分析/选品分析/选品机会评估",
    tags: ["best-practice"],
    prompt:
      "作为选品分析师，根据以下数据评估该品的机会与风险：市场需求、竞争度、利润空间、季节性、合规风险，输出 0-100 的机会评分与理由。数据：\n{{market_data}}",
  },
  {
    name: "分析/广告数据分析/广告投放诊断",
    tags: ["amazon"],
    prompt:
      "根据以下 Amazon 广告数据（ACOS、CTR、CVR、花费、订单），诊断问题并给出优化建议（关键词、竞价、否词、预算）。数据：\n{{ad_metrics}}",
  },

  // ───────── 生成 ─────────
  {
    name: "生成/Listing文案/标题与五点描述",
    tags: ["amazon", "best-practice"],
    prompt:
      "你是亚马逊 Listing 文案专家。为产品「{{product}}」撰写：\n1. 一个不超过 200 字符、含核心关键词、符合 {{marketplace}} 规范的标题；\n2. 五点描述（每点以大写利益点开头，兼顾卖点与关键词）。\n目标人群：{{audience}}。关键词：{{keywords}}。语言：{{language}}。避免夸大与违规用词。",
  },
  {
    name: "生成/A+页面/A+模块文案",
    tags: ["amazon"],
    prompt:
      "为产品「{{product}}」规划 4 个 A+ 内容模块（含小标题 + 正文 + 建议配图说明），突出材质、使用场景、差异化与信任背书。语言：{{language}}。",
  },
  {
    name: "生成/邮件营销/新品上市EDM",
    tags: ["邮件", "独立站"],
    prompt:
      "撰写一封新品上市营销邮件：主题行（<50 字符，含情绪钩子）+ 正文（痛点-方案-证据-CTA）。产品：{{product}}，优惠：{{offer}}，品牌调性：{{brand_voice}}。",
  },
  {
    name: "生成/差评回复/差评公开回复",
    tags: ["amazon", "best-practice"],
    prompt:
      "以真诚、专业、合规的口吻，针对以下差评撰写公开回复：先共情，再说明改进/解决方案，避免辩解与赔偿之外的敏感表述，控制在 120 字以内。差评：{{review}}",
  },
  {
    // 图像提示词：正/负向文本模板 + 参数存 config（平台内不出图）
    name: "生成/图像提示词/产品主图-正负向",
    tags: ["image", "best-practice"],
    config: { image: true, model: "sdxl", size: "1024x1024" },
    prompt:
      "【正向 positive】\nprofessional product photography of {{product}}, clean white background, soft studio lighting, high detail, 4k, commercial e-commerce style\n\n【负向 negative】\nlowres, blurry, watermark, text, extra objects, distorted, deformed, jpeg artifacts, cluttered background",
  },
];

/** 幂等：已存在同名 prompt（任意版本）则跳过，避免重复执行叠加版本 */
async function promptExists(name) {
  const res = await fetch(
    `${BASE_URL}/api/public/v2/prompts/${encodeURIComponent(name)}?label=production`,
    { headers: { Authorization: auth } },
  );
  if (res.ok) return true;
  if (res.status === 404) return false;
  const txt = await res.text().catch(() => "");
  throw new Error(`${res.status} ${txt.slice(0, 300)}`);
}

async function createPrompt(p) {
  const body = {
    name: p.name,
    type: "text",
    prompt: p.prompt,
    labels: ["production"],
    tags: p.tags || [],
    config: p.config || {},
    commitMessage: "seed: 提示词工程平台起步模板 (P1)",
  };
  const res = await fetch(`${BASE_URL}/api/public/v2/prompts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: auth },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`${res.status} ${txt.slice(0, 300)}`);
  }
  return res.json();
}

async function main() {
  for (const p of PROMPTS) {
    if (!STAGE_FOLDERS.some((s) => p.name.startsWith(`${s}/`))) {
      throw new Error(
        `Prompt name 未落在已知分类目录 (${STAGE_FOLDERS.join("/")}) 下: ${p.name}`,
      );
    }
  }
  console.log(`Seeding ${PROMPTS.length} prompts -> ${BASE_URL}`);
  let created = 0;
  let skipped = 0;
  for (const p of PROMPTS) {
    try {
      if (await promptExists(p.name)) {
        skipped++;
        console.log(`  ○ ${p.name}（已存在，跳过）`);
        continue;
      }
      await createPrompt(p);
      created++;
      console.log(`  ✓ ${p.name}`);
    } catch (e) {
      console.error(`  ✗ ${p.name}: ${e.message}`);
    }
  }
  console.log(
    `Done. ${created} created, ${skipped} skipped (of ${PROMPTS.length}).`,
  );
  if (created + skipped < PROMPTS.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
