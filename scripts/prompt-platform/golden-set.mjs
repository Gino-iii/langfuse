/**
 * 第三层 · 黄金集人工校准（CSV 导出 → 运营 Excel 填写 → 导入 → 裁判一致率）。
 *
 * 三个子命令：
 *   export     导出成对样本 CSV（每行随机 A/B 顺序防位置偏差；机器列承载映射）
 *   import     导入填好的 CSV，写 trace 级 human-win 分数（确定性 id，幂等）
 *   agreement  计算 LLM 裁判（pairwise-win）与人工（human-win）的一致率 + Cohen's kappa
 *
 * 用法：
 *   node scripts/prompt-platform/golden-set.mjs export --dataset listing-ab-eval --run-a "..." --run-b "..." --out golden.csv
 *   node scripts/prompt-platform/golden-set.mjs import golden.csv
 *   node scripts/prompt-platform/golden-set.mjs agreement --dataset listing-ab-eval --run-a "..." --run-b "..."
 *
 * 填写说明（给运营）：只填「人工判定」列——候选1更好填 1，候选2更好填 2，难分高下填 平。
 * 请勿修改下划线开头的机器列。文件可用 Excel 直接打开（UTF-8 BOM），另存时保持 CSV 格式。
 *
 * 环境变量同 lib.mjs（LF_BASE_URL / LF_PUBLIC_KEY / LF_SECRET_KEY）。
 */

import fs from "node:fs";
import {
  getDatasetRun,
  getDatasetItemsMap,
  getTrace,
  postScore,
  listScoresV2,
  extractOutputText,
  validateRunAlignment,
  parseArgs,
  requireArgs,
  csvStringify,
  csvParse,
  decodeCsvBytes,
} from "./lib.mjs";

const HUMAN_HEADERS = ["输入摘要", "输出1", "输出2", "人工判定(1/2/平)", "备注"];
const MACHINE_HEADERS = [
  "_dataset",
  "_run_a_name",
  "_run_b_name",
  "_run_a_id",
  "_run_b_id",
  "_item_id",
  "_trace_1_id",
  "_trace_2_id",
  "_mapping", // "1=A" 表示候选1是 run A 的输出；"1=B" 反之
];
const HEADERS = [...HUMAN_HEADERS, ...MACHINE_HEADERS];

/** 确定性伪随机：按 itemId 字符和决定候选顺序（重复导出结果一致，便于核对）。 */
function mappingFor(itemId) {
  let h = 0;
  for (const ch of itemId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 2 === 0 ? "1=A" : "1=B";
}

function summarizeInput(input) {
  if (input == null) return "";
  if (typeof input === "string") return input.slice(0, 300);
  return JSON.stringify(input).slice(0, 300);
}

/* ------------------------------ export ------------------------------ */

async function cmdExport(args) {
  requireArgs(
    args,
    ["dataset", "run-a", "run-b", "out"],
    'golden-set.mjs export --dataset <名称> --run-a "<runName>" --run-b "<runName>" --out golden.csv',
  );
  const [runA, runB, itemsMap] = await Promise.all([
    getDatasetRun(args.dataset, args["run-a"]),
    getDatasetRun(args.dataset, args["run-b"]),
    getDatasetItemsMap(args.dataset),
  ]);
  const pairs = validateRunAlignment(runA, runB);

  const rows = [HEADERS];
  let skipped = 0;
  for (const pair of pairs) {
    const [traceA, traceB] = await Promise.all([
      getTrace(pair.traceIdA),
      getTrace(pair.traceIdB),
    ]);
    const outA = extractOutputText(traceA).trim();
    const outB = extractOutputText(traceB).trim();
    if (!outA && !outB) {
      skipped++;
      continue;
    }
    const mapping = mappingFor(pair.itemId);
    const [out1, out2, trace1, trace2] =
      mapping === "1=A"
        ? [outA, outB, pair.traceIdA, pair.traceIdB]
        : [outB, outA, pair.traceIdB, pair.traceIdA];
    rows.push([
      summarizeInput(itemsMap.get(pair.itemId)?.input),
      out1,
      out2,
      "", // 人工判定，留空待填
      "", // 备注
      args.dataset,
      runA.name,
      runB.name,
      runA.id,
      runB.id,
      pair.itemId,
      trace1,
      trace2,
      mapping,
    ]);
  }

  fs.writeFileSync(args.out, csvStringify(rows), "utf8");
  console.log(
    `✓ 已导出 ${rows.length - 1} 行到 ${args.out}（跳过双侧空输出 ${skipped} 行）。`,
  );
  console.log(
    "  请运营用 Excel 打开，仅填「人工判定(1/2/平)」列（候选顺序已随机化，请勿参考机器列）。",
  );
}

/* ------------------------------ import ------------------------------ */

function normalizeVerdict(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (["1", "候选1", "a1"].includes(s)) return "1";
  if (["2", "候选2", "a2"].includes(s)) return "2";
  if (["平", "平手", "tie", "t", "=", "draw", "0"].includes(s)) return "tie";
  return null;
}

async function cmdImport(args) {
  const file = args._[0];
  if (!file) {
    console.error("✗ 用法：golden-set.mjs import <golden.csv>");
    process.exit(1);
  }
  const rows = csvParse(decodeCsvBytes(fs.readFileSync(file)));
  const header = rows[0] ?? [];
  const col = Object.fromEntries(HEADERS.map((h) => [h, header.indexOf(h)]));
  const missing = HEADERS.filter((h) => col[h] === -1);
  if (missing.length) {
    console.error(`✗ CSV 缺少列：${missing.join(", ")}（表头是否被修改？）`);
    process.exit(1);
  }

  // 按 run 组合回查 API，校验 item/trace 映射仍然对应
  const runCache = new Map(); // "dataset|runName" -> run
  async function getRunCached(dataset, runName) {
    const key = `${dataset}|${runName}`;
    if (!runCache.has(key)) runCache.set(key, await getDatasetRun(dataset, runName));
    return runCache.get(key);
  }

  let written = 0;
  let empty = 0;
  let invalid = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const verdict = normalizeVerdict(r[col["人工判定(1/2/平)"]]);
    if (verdict === null) {
      if (String(r[col["人工判定(1/2/平)"]] ?? "").trim() === "") empty++;
      else {
        invalid++;
        console.warn(`  ○ 第 ${i + 1} 行判定值无法识别：「${r[col["人工判定(1/2/平)"]]}」，跳过`);
      }
      continue;
    }

    const dataset = r[col["_dataset"]];
    const [runA, runB] = await Promise.all([
      getRunCached(dataset, r[col["_run_a_name"]]),
      getRunCached(dataset, r[col["_run_b_name"]]),
    ]);
    const itemId = r[col["_item_id"]];
    const traceOf = (run) =>
      run.datasetRunItems.find((ri) => ri.datasetItemId === itemId)?.traceId;
    const traceA = traceOf(runA);
    const traceB = traceOf(runB);
    const mapping = r[col["_mapping"]];
    const [expect1, expect2] =
      mapping === "1=A" ? [traceA, traceB] : [traceB, traceA];
    if (
      runA.id !== r[col["_run_a_id"]] ||
      runB.id !== r[col["_run_b_id"]] ||
      expect1 !== r[col["_trace_1_id"]] ||
      expect2 !== r[col["_trace_2_id"]]
    ) {
      invalid++;
      console.warn(
        `  ○ 第 ${i + 1} 行映射校验失败（run/item/trace 与服务器不一致，可能 run 已被重跑或删除），跳过`,
      );
      continue;
    }

    // 候选1/2 → A/B
    const winnerIsA =
      verdict === "tie" ? null : (verdict === "1") === (mapping === "1=A");
    const valueA = verdict === "tie" ? 0.5 : winnerIsA ? 1 : 0;
    const base = `${runA.id}_${runB.id}`;
    await postScore({
      id: `human-win_${base}_${traceA}`,
      name: "human-win",
      traceId: traceA,
      value: valueA,
      dataType: "NUMERIC",
      comment: `人工判定（对阵 ${runB.name}）备注：${r[col["备注"]] ?? ""}`,
    });
    await postScore({
      id: `human-win_${base}_${traceB}`,
      name: "human-win",
      traceId: traceB,
      value: 1 - valueA,
      dataType: "NUMERIC",
      comment: `人工判定（对阵 ${runA.name}）备注：${r[col["备注"]] ?? ""}`,
    });
    written++;
  }
  console.log(
    `✓ 导入完成：写入 ${written} 对 human-win 分数；未填 ${empty} 行；校验失败/无效 ${invalid} 行。`,
  );
  if (written)
    console.log("  下一步：golden-set.mjs agreement 查看裁判与人工的一致率。");
}

/* ----------------------------- agreement ----------------------------- */

/** score value → 三分类判定（以 run A 视角）。 */
function toVerdict(value) {
  if (value >= 0.999) return "A";
  if (value <= 0.001) return "B";
  return "tie";
}

async function cmdAgreement(args) {
  requireArgs(
    args,
    ["dataset", "run-a", "run-b"],
    'golden-set.mjs agreement --dataset <名称> --run-a "<runName>" --run-b "<runName>"',
  );
  const [runA, runB] = await Promise.all([
    getDatasetRun(args.dataset, args["run-a"]),
    getDatasetRun(args.dataset, args["run-b"]),
  ]);
  const pairs = validateRunAlignment(runA, runB);
  const base = `${runA.id}_${runB.id}`;

  // 由确定性 scoreId 精确拉取（分批，不按 name 拉全项目历史）
  const wantIds = pairs.flatMap((p) => [
    `pairwise-win_${base}_${p.traceIdA}`,
    `human-win_${base}_${p.traceIdA}`,
  ]);
  const byId = new Map();
  for (let i = 0; i < wantIds.length; i += 30) {
    const scores = await listScoresV2({ scoreIds: wantIds.slice(i, i + 30) });
    for (const s of scores) byId.set(s.id, s);
  }

  const classes = ["A", "B", "tie"];
  const confusion = new Map(); // "judge|human" -> count
  const joined = [];
  const disagreements = [];
  for (const p of pairs) {
    const judge = byId.get(`pairwise-win_${base}_${p.traceIdA}`);
    const human = byId.get(`human-win_${base}_${p.traceIdA}`);
    if (!judge || !human) continue;
    const jv = toVerdict(judge.value);
    const hv = toVerdict(human.value);
    joined.push({ itemId: p.itemId, jv, hv });
    confusion.set(`${jv}|${hv}`, (confusion.get(`${jv}|${hv}`) ?? 0) + 1);
    if (jv !== hv) disagreements.push({ itemId: p.itemId, jv, hv });
  }

  const n = joined.length;
  if (n === 0) {
    const judgeN = pairs.filter((p) =>
      byId.has(`pairwise-win_${base}_${p.traceIdA}`),
    ).length;
    const humanN = pairs.filter((p) =>
      byId.has(`human-win_${base}_${p.traceIdA}`),
    ).length;
    console.error(
      `✗ 没有可对比的样本（查到裁判分 ${judgeN} 条、人工分 ${humanN} 条，需两者同时存在）。\n` +
        "  请先跑 ab-pairwise-judge.mjs 与 golden-set.mjs import；" +
        "分数经异步管道入库，刚写入的分数约需 1 分钟可查，稍候重试。",
    );
    process.exit(1);
  }
  const agree = joined.filter((x) => x.jv === x.hv).length;
  const po = agree / n;
  // Cohen's kappa
  let pe = 0;
  for (const c of classes) {
    const rowM = classes.reduce((a, h) => a + (confusion.get(`${c}|${h}`) ?? 0), 0);
    const colM = classes.reduce((a, j) => a + (confusion.get(`${j}|${c}`) ?? 0), 0);
    pe += (rowM * colM) / (n * n);
  }
  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);

  console.log("══════════ 裁判-人工一致性 ══════════");
  console.log(`样本数（两方都有判定）：${n}`);
  console.log(`一致率：${(po * 100).toFixed(1)}%   Cohen's kappa：${kappa.toFixed(3)}`);
  console.log("混淆矩阵（行=LLM 裁判，列=人工）：");
  console.log(`         人工A   人工B   人工平`);
  for (const j of classes) {
    const cells = classes.map((h) => String(confusion.get(`${j}|${h}`) ?? 0).padStart(6));
    console.log(`  裁判${j === "tie" ? "平" : j}  ${cells.join(" ")}`);
  }
  if (disagreements.length) {
    console.log("分歧样本（可作为裁判提示词的 few-shot 锚点）：");
    for (const d of disagreements)
      console.log(`  item=${d.itemId}  裁判=${d.jv}  人工=${d.hv}`);
  }
  console.log(
    po >= 0.8
      ? "结论：一致率 ≥80%，LLM 裁判可信，可放量使用 pairwise 结论。"
      : "结论：一致率 <80%，请以上述分歧样本为锚点迭代裁判提示词（补充评分细则/few-shot 示例）后重跑。",
  );
}

/* ------------------------------- main ------------------------------- */

async function main() {
  const [sub, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (sub === "export") return cmdExport(args);
  if (sub === "import") return cmdImport(args);
  if (sub === "agreement") return cmdAgreement(args);
  console.error(
    "用法：golden-set.mjs <export|import|agreement> ...\n" +
      '  export    --dataset <名称> --run-a "<runName>" --run-b "<runName>" --out golden.csv\n' +
      "  import    <golden.csv>\n" +
      '  agreement --dataset <名称> --run-a "<runName>" --run-b "<runName>"',
  );
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
