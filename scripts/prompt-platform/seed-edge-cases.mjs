/**
 * 边界案例回归集 — 试金石货号 Dataset
 *
 * input 键名必须用英文（sku / holiday_type / …），否则 A/B 实验跑批时
 * worker 的 compileTemplateString 无法替换中文 {{变量}}（仅支持 [\w.]+）。
 *
 * 用法（容器已在 3001 运行）：
 *   1) UI 删除 uk-new-product-edge-cases 里旧的 3 条 item（若有中文键的旧数据）
 *   2) node scripts/prompt-platform/seed-edge-cases.mjs
 *
 * ⚠️ 非幂等：每次调用都新增 item，重跑会叠加。
 */

const BASE_URL = process.env.LF_BASE_URL || "http://localhost:3001";
const PUBLIC_KEY = process.env.LF_PUBLIC_KEY || "pk-lf-prompt-platform-0001";
const SECRET_KEY = process.env.LF_SECRET_KEY || "sk-lf-prompt-platform-0001";

const DATASET_NAME = "uk-new-product-edge-cases";
const DATASET_DESC =
  "UK 新品达成边界回归集：18415 / 32399-Q / 15351。input 键名为英文以兼容 A/B 变量替换。";

const auth = "Basic " + Buffer.from(`${PUBLIC_KEY}:${SECRET_KEY}`).toString("base64");

/** 与「单品判定」prompt 的 {{变量}} 一一对应，键名仅限 ASCII */
const EDGE_CASES = [
  {
    input: {
      sku: "18415",
      holiday_type: "非节日",
      first_txn_date: "2026-01-01",
      months_online: 5,
      cumulative_margin: -15.9,
      monthly_data: [
        { month: "202601", qty: 0, revenue: 0, profit: 0, margin_pct: 0 },
        { month: "202604", qty: 1, revenue: 1.83, profit: 0.23, margin_pct: 12.3 },
      ],
    },
    expectedOutput: {
      判定: "失败",
      命中规则: "上线超3月+非节日：累计<0 且不满足(任一月条件 AND 趋势优化)",
      理由: "累计利润率 -15.9% < 0；4月单月转正属偶然（1件1.83美元），整体趋势未优化",
      历史误判: "v1 因'任一月>0'误判成功",
    },
  },
  {
    input: {
      sku: "32399-Q",
      holiday_type: "非节日",
      first_txn_date: "2025-11-01",
      months_online: 6,
      cumulative_margin: -28.6,
      monthly_data: [
        { month: "202601", qty: 12, revenue: 120.5, profit: -8.2, margin_pct: -6.8 },
        { month: "202602", qty: 3, revenue: -31.87, profit: -47.64, margin_pct: 149.48 },
        { month: "202603", qty: 8, revenue: 65, profit: -12.5, margin_pct: -19.23 },
        { month: "202604", qty: 5, revenue: 42, profit: -9.8, margin_pct: -23.33 },
        { month: "202605", qty: 6, revenue: 38.5, profit: -11.2, margin_pct: -29.09 },
      ],
    },
    expectedOutput: {
      判定: "失败",
      命中规则: "当月收入>0 约束：2月收入-31.87<0，该月利润率149.48%不计入'任一月>0'",
      理由: "2月收入为负导致两负相除得正假阳性；剔除该月后累计仍不达标",
      历史误判: "v1/v2 因负数比率 bug 误判成功",
    },
  },
  {
    input: {
      sku: "15351",
      holiday_type: "非节日",
      first_txn_date: "2026-03-01",
      months_online: 3,
      cumulative_margin: -3.12,
      monthly_data: [
        { month: "202603", qty: 4, revenue: 85, profit: -2.1, margin_pct: -2.47 },
        { month: "202604", qty: 6, revenue: 102.5, profit: -3.8, margin_pct: -3.71 },
        { month: "202605", qty: 5, revenue: 78, profit: -2.5, margin_pct: -3.21 },
      ],
    },
    expectedOutput: {
      判定: "成功",
      命中规则: "不足3月规则：累计利润率 -3.12% >= -5%",
      理由: "上线月数=3 临界，按不足3月规则累计仍在 -5% 阈值内",
      历史误判: "无",
    },
  },
];

async function datasetExists(name) {
  const res = await fetch(
    `${BASE_URL}/api/public/v2/datasets/${encodeURIComponent(name)}`,
    { headers: { Authorization: auth } },
  );
  if (res.ok) return true;
  if (res.status === 404) return false;
  const txt = await res.text().catch(() => "");
  throw new Error(`datasetExists ${res.status} ${txt.slice(0, 300)}`);
}

async function createDataset(name, desc) {
  const res = await fetch(`${BASE_URL}/api/public/v2/datasets`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: auth },
    body: JSON.stringify({ name, description: desc }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`createDataset ${res.status} ${txt.slice(0, 300)}`);
  }
  return res.json();
}

async function addItem(datasetName, input, expectedOutput) {
  const res = await fetch(`${BASE_URL}/api/public/dataset-items`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: auth },
    body: JSON.stringify({ datasetName, input, expectedOutput }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`addItem ${res.status} ${txt.slice(0, 300)}`);
  }
  return res.json();
}

async function main() {
  console.log(`Seeding edge-case dataset -> ${BASE_URL}`);
  if (!(await datasetExists(DATASET_NAME))) {
    await createDataset(DATASET_NAME, DATASET_DESC);
    console.log(`  ✓ created dataset "${DATASET_NAME}"`);
  } else {
    console.log(`  ○ dataset "${DATASET_NAME}" 已存在`);
  }
  for (const item of EDGE_CASES) {
    const id = item.input.sku;
    try {
      await addItem(DATASET_NAME, item.input, item.expectedOutput);
      console.log(`  ✓ added item sku=${id}`);
    } catch (e) {
      console.error(`  ✗ item sku=${id}: ${e.message}`);
    }
  }
  console.log("Done. 请删旧 item 后只保留英文键的 3 条，再跑 A/B。");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
