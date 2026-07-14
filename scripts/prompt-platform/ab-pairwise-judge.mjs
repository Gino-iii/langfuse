/**
 * 第二层 · Pairwise 成对裁判（A/B 主结论）。
 *
 * 对同一数据集的两个 dataset run 逐条做成对偏好判定：
 * - 双向判定（A 先 / B 先各问一次）消除位置偏差，两次一致才计胜负，否则记平
 * - 一侧空输出 → 对侧自动胜（不调 LLM）；两侧全空 → 跳过
 * - 写分（确定性 id，重跑幂等）：
 *     trace 级 NUMERIC pairwise-win（胜 1 / 平 0.5 / 负 0，comment 带裁判理由）
 *     run 级 NUMERIC pairwise-win-rate
 * - 报告 wins / losses / ties / n + 双侧符号检验 p 值
 *
 * 裁判模型必须显式配置（与生成模型分开，避免自我偏好偏差；不回退 LLM_*）：
 *   $env:JUDGE_BASE_URL = "https://<你的网关>/v1"   # OpenAI 兼容
 *   $env:JUDGE_API_KEY  = "sk-..."
 *   $env:JUDGE_MODEL    = "deepseek-chat"
 *
 * ⚠ 数据外传提醒：样本输入、双方输出、评分要点会发送到 JUDGE_BASE_URL 网关，
 *   请仅使用公司可信网关。
 *
 * 用法：
 *   node scripts/prompt-platform/ab-pairwise-judge.mjs --dataset listing-ab-eval --run-a "AB-x A v1" --run-b "AB-x B v2"
 */

import {
  getDatasetRun,
  getDatasetItemsMap,
  getTrace,
  postScore,
  extractOutputText,
  validateRunAlignment,
  parseArgs,
  requireArgs,
  withRetry,
  sleep,
  signTestP,
} from "./lib.mjs";

const JUDGE_BASE_URL = process.env.JUDGE_BASE_URL;
const JUDGE_API_KEY = process.env.JUDGE_API_KEY;
const JUDGE_MODEL = process.env.JUDGE_MODEL;

const JUDGE_SYSTEM = [
  "你是跨境电商 Listing 评审专家。你将看到一条生成需求和两个候选文案（候选1、候选2）。",
  "请综合以下维度判断哪个候选整体更好：",
  "1. 需求符合度：是否满足需求中的产品、受众、语言、关键词要求；",
  "2. 规则合规：标题长度、五点结构、无夸大/医疗/违禁表述；",
  "3. 信息真实：不编造需求中不存在的参数或功效；",
  "4. 表达质量：卖点清晰、语言地道、有说服力。",
  "只输出一个 JSON 对象，不要输出其他内容：",
  '{"winner":"1"或"2"或"tie","reason":"不超过80字的中文理由"}',
  "两者质量接近、难分高下时才判 tie。",
].join("\n");

function buildUserPrompt(item, first, second) {
  const rubric = item?.expectedOutput
    ? `\n评分要点（参考）：${typeof item.expectedOutput === "string" ? item.expectedOutput : JSON.stringify(item.expectedOutput)}`
    : "";
  return [
    `生成需求：${JSON.stringify(item?.input ?? {}, null, 0)}${rubric}`,
    "",
    "── 候选1 ──",
    first,
    "",
    "── 候选2 ──",
    second,
  ].join("\n");
}

async function chatComplete(messages) {
  const res = await fetch(`${JUDGE_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${JUDGE_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: JUDGE_MODEL, messages, temperature: 0 }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`裁判网关 ${res.status}: ${text.slice(0, 300)}`);
  const body = JSON.parse(text);
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error(`裁判返回无 content: ${text.slice(0, 300)}`);
  return content;
}

/** 健壮 JSON 解析：直接 parse → 剥 ```json 围栏 → 取首 { 至尾 }。 */
function parseJudgeJson(raw) {
  const candidates = [raw];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) candidates.push(fenced[1]);
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(raw.slice(start, end + 1));
  for (const c of candidates) {
    try {
      const obj = JSON.parse(c.trim());
      if (obj && ["1", "2", "tie", 1, 2].includes(obj.winner))
        return { winner: String(obj.winner), reason: String(obj.reason ?? "") };
    } catch {
      /* try next */
    }
  }
  throw new Error(`无法解析裁判输出：${raw.slice(0, 200)}`);
}

/** 单向判定一次：first/second 是文本，返回 "first" | "second" | "tie" 及理由。 */
async function judgeOnce(item, first, second) {
  const raw = await withRetry(() =>
    chatComplete([
      { role: "system", content: JUDGE_SYSTEM },
      { role: "user", content: buildUserPrompt(item, first, second) },
    ]),
  );
  const { winner, reason } = parseJudgeJson(raw);
  return {
    pick: winner === "1" ? "first" : winner === "2" ? "second" : "tie",
    reason,
  };
}

/** 双向判定：返回 { verdict: "A"|"B"|"tie", detail } */
async function judgePair(item, outputA, outputB) {
  const r1 = await judgeOnce(item, outputA, outputB); // A 为候选1
  await sleep(200);
  const r2 = await judgeOnce(item, outputB, outputA); // B 为候选1（位置互换）
  const v1 = r1.pick === "first" ? "A" : r1.pick === "second" ? "B" : "tie";
  const v2 = r2.pick === "first" ? "B" : r2.pick === "second" ? "A" : "tie";
  const verdict = v1 === v2 ? v1 : "tie";
  const detail =
    v1 === v2
      ? `双向一致判 ${verdict}。正序：${r1.reason}；换序：${r2.reason}`
      : `双向不一致（正序判 ${v1}，换序判 ${v2}），记平。正序：${r1.reason}；换序：${r2.reason}`;
  return { verdict, detail };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  requireArgs(
    args,
    ["dataset", "run-a", "run-b"],
    'node ab-pairwise-judge.mjs --dataset <名称> --run-a "<runName>" --run-b "<runName>"',
  );
  if (!JUDGE_BASE_URL || !JUDGE_API_KEY || !JUDGE_MODEL) {
    console.error(
      "✗ 缺少裁判模型配置：请设置 JUDGE_BASE_URL / JUDGE_API_KEY / JUDGE_MODEL。\n" +
        "  说明：裁判必须与生成模型分开配置（避免自我偏好），本脚本不会回退到其他模型环境变量。",
    );
    process.exit(1);
  }
  const isLocalJudge = /localhost|127\.0\.0\.1|\[::1\]/.test(JUDGE_BASE_URL);

  console.log(`Pairwise 裁判 · dataset=${args.dataset}`);
  console.log(`裁判模型：${JUDGE_MODEL} @ ${JUDGE_BASE_URL}`);
  if (isLocalJudge)
    console.log(
      "⚠ 检测到本地裁判网关——本次结果仅用于验证链路，不代表质量结论。",
    );
  console.log(
    "⚠ 样本输入与双方输出将发送至上述网关，请确认其为可信环境。\n",
  );

  const [runA, runB, itemsMap] = await Promise.all([
    getDatasetRun(args.dataset, args["run-a"]),
    getDatasetRun(args.dataset, args["run-b"]),
    getDatasetItemsMap(args.dataset),
  ]);
  const pairs = validateRunAlignment(runA, runB);
  console.log(`✓ 两 run 对齐通过，共 ${pairs.length} 对样本\n`);

  let wins = 0; // A 胜
  let losses = 0; // B 胜
  let ties = 0;
  let skipped = 0;

  for (const [idx, pair] of pairs.entries()) {
    const [traceA, traceB] = await Promise.all([
      getTrace(pair.traceIdA),
      getTrace(pair.traceIdB),
    ]);
    const outA = extractOutputText(traceA).trim();
    const outB = extractOutputText(traceB).trim();
    const item = itemsMap.get(pair.itemId);

    let verdict;
    let detail;
    if (!outA && !outB) {
      skipped++;
      console.log(`  ○ [${idx + 1}/${pairs.length}] 双侧空输出，跳过`);
      continue;
    } else if (!outA) {
      verdict = "B";
      detail = "A 侧空输出，B 自动胜（未调用裁判）";
    } else if (!outB) {
      verdict = "A";
      detail = "B 侧空输出，A 自动胜（未调用裁判）";
    } else {
      ({ verdict, detail } = await judgePair(item, outA, outB));
    }

    if (verdict === "A") wins++;
    else if (verdict === "B") losses++;
    else ties++;

    const valueA = verdict === "A" ? 1 : verdict === "tie" ? 0.5 : 0;
    const scoreBase = `${runA.id}_${runB.id}`;
    await postScore({
      id: `pairwise-win_${scoreBase}_${pair.traceIdA}`,
      name: "pairwise-win",
      traceId: pair.traceIdA,
      value: valueA,
      dataType: "NUMERIC",
      comment: `[对阵 ${runB.name}] ${detail}`,
    });
    await postScore({
      id: `pairwise-win_${scoreBase}_${pair.traceIdB}`,
      name: "pairwise-win",
      traceId: pair.traceIdB,
      value: 1 - valueA,
      dataType: "NUMERIC",
      comment: `[对阵 ${runA.name}] ${detail}`,
    });
    console.log(`  ✓ [${idx + 1}/${pairs.length}] ${verdict === "tie" ? "平" : verdict + " 胜"} — ${detail.slice(0, 60)}`);
  }

  const judged = wins + losses + ties;
  const rateA = judged ? (wins + 0.5 * ties) / judged : 0;
  const rateB = judged ? (losses + 0.5 * ties) / judged : 0;
  const p = signTestP(wins, losses);

  await postScore({
    id: `pairwise-win-rate_${runA.id}_${runB.id}_${runA.id}`,
    name: "pairwise-win-rate",
    datasetRunId: runA.id,
    value: rateA,
    dataType: "NUMERIC",
    comment: `对阵 ${runB.name}：${wins} 胜 ${losses} 负 ${ties} 平（n=${judged}，符号检验 p=${p.toFixed(4)}）`,
  });
  await postScore({
    id: `pairwise-win-rate_${runA.id}_${runB.id}_${runB.id}`,
    name: "pairwise-win-rate",
    datasetRunId: runB.id,
    value: rateB,
    dataType: "NUMERIC",
    comment: `对阵 ${runA.name}：${losses} 胜 ${wins} 负 ${ties} 平（n=${judged}，符号检验 p=${p.toFixed(4)}）`,
  });

  console.log("\n══════════ Pairwise 结论 ══════════");
  console.log(`A =「${runA.name}」  B =「${runB.name}」`);
  console.log(
    `wins(A)=${wins}  losses(B胜)=${losses}  ties=${ties}  n=${judged}  跳过=${skipped}`,
  );
  console.log(
    `胜率：A ${(rateA * 100).toFixed(1)}% vs B ${(rateB * 100).toFixed(1)}%（平局各计 0.5）`,
  );
  console.log(`双侧符号检验 p = ${p.toFixed(4)}（剔除平局，n=${wins + losses}）`);
  if (wins + losses < 10) {
    console.log("结论：有效样本不足（胜负合计 <10），差异不可下结论，请扩充数据集或减少平局。");
  } else if (p < 0.05) {
    console.log(`结论：${wins > losses ? "A" : "B"} 显著更优（p<0.05）。`);
  } else {
    console.log("结论：差异不显著（p≥0.05），两版本可视为同水平。");
  }
  if (isLocalJudge)
    console.log("⚠ 本地裁判网关：以上仅为链路验证输出，不代表质量结论。");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
