/**
 * 第一层 · 代码护栏检查（确定性规则，零 LLM 成本）。
 *
 * 对指定 dataset run 的每条输出跑硬性合规/格式检查，结果写回 Langfuse：
 * - trace 级 NUMERIC 分数（确定性 id，重跑幂等覆盖，不产生重复分数）
 * - run 级 code-pass-rate（二元检查的平均通过率）
 *
 * ⚠ 定位是「护栏」：用来拦截空输出/超长标题/违禁词等硬伤，
 *   不代表文案质量结论——质量对比请看 ab-pairwise-judge.mjs 的胜率报告。
 *
 * 用法：
 *   node scripts/prompt-platform/ab-code-checks.mjs --dataset listing-ab-eval --run "AB-x A v1" --run "AB-x B v2"
 *
 * 环境变量同 lib.mjs（LF_BASE_URL / LF_PUBLIC_KEY / LF_SECRET_KEY）。
 */

import {
  getDatasetRun,
  getDatasetItemsMap,
  getTrace,
  postScore,
  extractOutputText,
  parseArgs,
  requireArgs,
} from "./lib.mjs";

/* ------------------------- 检查规则 ------------------------- */

const TITLE_MAX = 200;
// 连字符/星号后必须有空格（避免把 "-foo" 连写词当要点）；•・与编号后空格可省（中日文习惯）
const BULLET_RE = /^\s*(?:[-*]\s+|[•・]\s*|\d+[.、)]\s*)\S/;

/** 亚马逊政策风险词表：每条手写 regex，避免通用 \b 在 #1 / 100% / CJK 邻接时漏检。 */
const BANNED_PATTERNS = [
  { label: "best seller", re: /best[\s-]?sellers?/i },
  { label: "#1 / number one", re: /(?:#\s?1(?![0-9]))|(?:\bnumber\s+one\b)/i },
  { label: "100% + 疗效/安全类断言", re: /100\s?%\s?(?:natural|safe|effective|cure)/i },
  { label: "cure（治愈类医疗断言）", re: /\bcures?\b/i },
  { label: "FDA approved/cleared", re: /\bFDA(?:[\s-]?(?:approved|cleared))?\b/ },
  { label: "guarantee（保证类承诺）", re: /\bguarantee[ds]?\b/i },
  { label: "free shipping", re: /\bfree\s+shipping\b/i },
  { label: "anti-viral/anti-bacterial（杀菌类断言）", re: /\banti[\s-]?(?:viral|bacterial|microbial)\b/i },
  { label: "cheapest / lowest price", re: /\b(?:cheapest|lowest\s+price)\b/i },
  { label: "top rated", re: /\btop[\s-]?rated\b/i },
];

/** 语言粗判用停用词（带空格边界，输出会先转小写并首尾加空格）。 */
const STOPWORDS = {
  en: [" the ", " and ", " with ", " for ", " your ", " of "],
  de: [" und ", " der ", " die ", " das ", " mit ", " für ", " ist "],
  fr: [" le ", " la ", " les ", " et ", " avec ", " pour ", " vous "],
};

function normalizeLanguage(raw) {
  const s = String(raw ?? "").toLowerCase();
  if (/english|英语|英文/.test(s)) return "en";
  if (/german|deutsch|德语|德文/.test(s)) return "de";
  if (/french|français|francais|法语|法文/.test(s)) return "fr";
  if (/japanese|日本語|日语|日文/.test(s)) return "ja";
  return null;
}

function stopwordHits(text, lang) {
  const padded = ` ${text.toLowerCase().replace(/[\s\r\n]+/g, " ")} `;
  return STOPWORDS[lang].reduce(
    (acc, w) => acc + (padded.includes(w) ? 1 : 0),
    0,
  );
}

/** 首个非空行剥掉 markdown 标记 / "Title:" 前缀后视为标题。 */
function extractTitle(output) {
  const line = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return "";
  return line
    .replace(/^#{1,6}\s*/, "")
    .replace(/^\*{1,2}(.*?)\*{1,2}$/, "$1")
    .replace(/^(?:title|titel|titre|标题)\s*[:：]\s*/i, "")
    .trim();
}

function countBullets(output) {
  return output.split(/\r?\n/).filter((l) => BULLET_RE.test(l)).length;
}

/**
 * 对单条输出执行全部检查。
 * 返回 [{ name, value, binary, comment? }]；binary=true 的项参与 pass-rate。
 */
function runChecks(output, item) {
  const checks = [];
  const nonempty = output.trim().length >= 20 ? 1 : 0;
  checks.push({
    name: "code-nonempty",
    value: nonempty,
    binary: true,
    comment: nonempty ? undefined : "输出为空或过短（<20 字符）",
  });
  if (!nonempty) return checks; // 空输出不再跑后续检查

  const title = extractTitle(output);
  checks.push({
    name: "code-title-length",
    value: title.length > 0 && title.length <= TITLE_MAX ? 1 : 0,
    binary: true,
    comment: `标题 ${title.length} 字符（上限 ${TITLE_MAX}）：${title.slice(0, 80)}`,
  });

  const bullets = countBullets(output);
  checks.push({
    name: "code-bullet-count",
    value: bullets === 5 ? 1 : 0,
    binary: true,
    comment: `检测到 ${bullets} 条要点（要求 5 条）`,
  });

  const hits = BANNED_PATTERNS.filter((p) => p.re.test(output));
  checks.push({
    name: "code-banned-words",
    value: hits.length === 0 ? 1 : 0,
    binary: true,
    comment: hits.length
      ? `命中违禁词：${hits.map((h) => h.label).join("；")}`
      : undefined,
  });

  const keywords = String(item?.input?.keywords ?? "")
    .split(",")
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  if (keywords.length) {
    const low = output.toLowerCase();
    const matched = keywords.filter((k) => low.includes(k));
    checks.push({
      name: "code-keyword-coverage",
      value: matched.length / keywords.length,
      binary: false, // 比例分，不计入 pass-rate
      comment: `覆盖 ${matched.length}/${keywords.length}${
        matched.length < keywords.length
          ? `；缺失：${keywords.filter((k) => !matched.includes(k)).join(", ")}`
          : ""
      }`,
    });
  }

  const lang = normalizeLanguage(item?.input?.language);
  if (lang === "ja") {
    // 日语用假名码位占比（停用词法对日语很脆）
    const kana = (output.match(/[぀-ヿ]/g) ?? []).length;
    checks.push({
      name: "code-language",
      value: kana >= 10 ? 1 : 0,
      binary: true,
      comment: `目标日语；假名字符 ${kana} 个（阈值 10）`,
    });
  } else if (lang && STOPWORDS[lang]) {
    const target = stopwordHits(output, lang);
    const others = Object.keys(STOPWORDS)
      .filter((l) => l !== lang)
      .map((l) => stopwordHits(output, l));
    const pass = target >= 3 && target > Math.max(...others) ? 1 : 0;
    checks.push({
      name: "code-language",
      value: pass,
      binary: true,
      comment: `目标 ${lang}；停用词命中 ${target}（其他语言最高 ${Math.max(...others)}）`,
    });
  }
  return checks;
}

/* ------------------------- 主流程 ------------------------- */

async function processRun(datasetName, runName, itemsMap) {
  const run = await getDatasetRun(datasetName, runName);
  const stats = new Map(); // checkName -> {pass, total}
  const failures = [];
  let binarySum = 0;
  let binaryTotal = 0;

  for (const ri of run.datasetRunItems) {
    const trace = await getTrace(ri.traceId);
    const output = extractOutputText(trace);
    const item = itemsMap.get(ri.datasetItemId);
    const checks = runChecks(output, item);

    for (const c of checks) {
      await postScore({
        id: `${c.name}_${ri.traceId}`,
        name: c.name,
        traceId: ri.traceId,
        value: c.value,
        dataType: "NUMERIC",
        comment: c.comment,
      });
      const s = stats.get(c.name) ?? { pass: 0, total: 0 };
      s.total++;
      if (c.value === 1 || (!c.binary && c.value >= 0.999)) s.pass++;
      stats.set(c.name, s);
      if (c.binary) {
        binaryTotal++;
        binarySum += c.value;
        if (c.value === 0)
          failures.push(`  ✗ [${c.name}] item=${ri.datasetItemId} ${c.comment ?? ""}`);
      }
    }
  }

  const passRate = binaryTotal ? binarySum / binaryTotal : 0;
  await postScore({
    id: `code-pass-rate_${run.id}`,
    name: "code-pass-rate",
    datasetRunId: run.id,
    value: passRate,
    dataType: "NUMERIC",
    comment: `二元护栏检查通过率（${binarySum}/${binaryTotal}）`,
  });

  return { run, stats, failures, passRate };
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { repeatable: ["run"] });
  requireArgs(
    args,
    ["dataset", "run"],
    'node ab-code-checks.mjs --dataset <名称> --run "<runName>" [--run "<runName>" ...]',
  );

  console.log(`护栏检查 · dataset=${args.dataset} · runs=${args.run.length}`);
  const itemsMap = await getDatasetItemsMap(args.dataset);
  console.log(`✓ 数据集共 ${itemsMap.size} 条 item\n`);

  for (const runName of args.run) {
    const { run, stats, failures, passRate } = await processRun(
      args.dataset,
      runName,
      itemsMap,
    );
    console.log(`── Run「${run.name}」（${run.datasetRunItems.length} 条）──`);
    for (const [name, s] of [...stats.entries()].sort()) {
      console.log(`  ${name}: ${s.pass}/${s.total} 通过`);
    }
    console.log(`  护栏通过率 code-pass-rate = ${(passRate * 100).toFixed(1)}%`);
    if (failures.length) {
      console.log(`  未通过明细：`);
      failures.forEach((f) => console.log(f));
    }
    console.log("");
  }
  console.log(
    "✓ 分数已写回（trace 级 code-*，run 级 code-pass-rate）。注意：护栏通过率≠质量结论，质量对比请跑 ab-pairwise-judge.mjs。",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
