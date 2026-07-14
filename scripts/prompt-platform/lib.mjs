/**
 * prompt-platform 评估脚本共享库（零依赖，Node >= 18）。
 *
 * 被 ab-code-checks.mjs / ab-pairwise-judge.mjs / golden-set.mjs 复用：
 * - Langfuse 公共 API 封装（Basic auth，走 LF_* 环境变量）
 * - dataset run / dataset item / trace / score 的读写
 * - 两个 run 的 item 对齐校验（防旧 run 污染 A/B 对比）
 * - CSV 读写（UTF-8 BOM 输出；导入时 UTF-8 优先、GB18030 回退）
 *
 * 环境变量（与 seed 系列脚本一致）：
 *   $env:LF_BASE_URL   = "http://localhost:3001"
 *   $env:LF_PUBLIC_KEY = "pk-lf-prompt-platform-0001"
 *   $env:LF_SECRET_KEY = "sk-lf-prompt-platform-0001"
 */

export const BASE_URL = process.env.LF_BASE_URL || "http://localhost:3001";
export const PUBLIC_KEY =
  process.env.LF_PUBLIC_KEY || "pk-lf-prompt-platform-0001";
export const SECRET_KEY =
  process.env.LF_SECRET_KEY || "sk-lf-prompt-platform-0001";

const auth =
  "Basic " + Buffer.from(`${PUBLIC_KEY}:${SECRET_KEY}`).toString("base64");

/** 调 Langfuse 公共 API；非 2xx 抛错并带上响应体。 */
export async function api(path, opts = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: {
      Authorization: auth,
      "Content-Type": "application/json; charset=utf-8",
      ...opts.headers,
    },
  });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    throw new Error(`${opts.method || "GET"} ${path} → ${res.status}: ${text}`);
  }
  return body;
}

/** GET /datasets/{name}/runs/{runName} → run + datasetRunItems（仅含 id 关联，不含样本内容）。 */
export function getDatasetRun(datasetName, runName) {
  return api(
    `/api/public/datasets/${encodeURIComponent(datasetName)}/runs/${encodeURIComponent(runName)}`,
  );
}

/** 列出数据集全部 run（分页拉全）。 */
export async function listRuns(datasetName) {
  const runs = [];
  let page = 1;
  while (true) {
    const res = await api(
      `/api/public/datasets/${encodeURIComponent(datasetName)}/runs?limit=100&page=${page}`,
    );
    runs.push(...(res.data ?? []));
    if (page >= (res.meta?.totalPages ?? 1)) break;
    page++;
  }
  return runs;
}

/** GET /traces/{traceId}。 */
export function getTrace(traceId) {
  return api(`/api/public/traces/${encodeURIComponent(traceId)}`);
}

/**
 * 写入 score。body 必须带确定性 id（重跑幂等覆盖，不产生重复分数）；
 * subject 三选一互斥：traceId / sessionId / datasetRunId。
 */
export function postScore(body) {
  return api(`/api/public/scores`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * 分页拉取数据集全部 ACTIVE item → Map<itemId, item>。
 * run item 只含 datasetItemId/traceId，样本 input/expectedOutput 必须从这里补。
 */
export async function getDatasetItemsMap(datasetName) {
  const map = new Map();
  let page = 1;
  while (true) {
    const res = await api(
      `/api/public/dataset-items?datasetName=${encodeURIComponent(datasetName)}&limit=100&page=${page}`,
    );
    for (const item of res.data ?? []) map.set(item.id, item);
    if (page >= (res.meta?.totalPages ?? 1)) break;
    page++;
  }
  return map;
}

/**
 * GET /api/public/v2/scores 精确过滤（v1 是 trace-only 旧形状，不用）。
 * params: { name?, traceId?, datasetRunId?, scoreIds?: string[] }，分页拉全。
 */
export async function listScoresV2(params = {}) {
  const scores = [];
  let page = 1;
  while (true) {
    const q = new URLSearchParams({ limit: "100", page: String(page) });
    if (params.name) q.set("name", params.name);
    if (params.traceId) q.set("traceId", params.traceId);
    if (params.datasetRunId) q.set("datasetRunId", params.datasetRunId);
    if (params.scoreIds?.length) q.set("scoreIds", params.scoreIds.join(","));
    const res = await api(`/api/public/v2/scores?${q.toString()}`);
    scores.push(...(res.data ?? []));
    if (page >= (res.meta?.totalPages ?? 1)) break;
    page++;
  }
  return scores;
}

/**
 * 校验两个 run 的 datasetItemId 集合完全一致；不一致打印差异并退出（exit 1）。
 * 一致则返回对齐数组 [{ itemId, traceIdA, traceIdB }]。
 * 典型不一致原因：其中一个 run 是数据集扩容前跑的旧 run。
 */
export function validateRunAlignment(runA, runB) {
  const mapOf = (run) =>
    new Map(run.datasetRunItems.map((ri) => [ri.datasetItemId, ri.traceId]));
  const a = mapOf(runA);
  const b = mapOf(runB);
  const onlyA = [...a.keys()].filter((id) => !b.has(id));
  const onlyB = [...b.keys()].filter((id) => !a.has(id));
  if (onlyA.length || onlyB.length) {
    console.error(`✗ 两个 run 的 dataset item 集合不一致，无法成对对比：`);
    if (onlyA.length)
      console.error(`  仅在 run A（${runA.name}）：${onlyA.join(", ")}`);
    if (onlyB.length)
      console.error(`  仅在 run B（${runB.name}）：${onlyB.join(", ")}`);
    console.error(
      `  常见原因：其中一个 run 在数据集扩容/重建之前生成。请用同一版数据集重新跑 A/B。`,
    );
    process.exit(1);
  }
  return [...a.keys()].map((itemId) => ({
    itemId,
    traceIdA: a.get(itemId),
    traceIdB: b.get(itemId),
  }));
}

/** trace.output 归一化为纯文本（string / {content|text|completion} / 其他 JSON）。 */
export function extractOutputText(trace) {
  const out = trace?.output;
  if (out == null) return "";
  if (typeof out === "string") return out;
  if (typeof out === "object") {
    if (typeof out.content === "string") return out.content;
    if (typeof out.text === "string") return out.text;
    if (typeof out.completion === "string") return out.completion;
    return JSON.stringify(out);
  }
  return String(out);
}

/**
 * 极简 argv 解析：--key value（repeatable 键收集为数组）、--flag（布尔）。
 * spec: { repeatable?: string[], flags?: string[] }
 */
export function parseArgs(argv, spec = {}) {
  const repeatable = new Set(spec.repeatable ?? []);
  const flags = new Set(spec.flags ?? []);
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith("--")) {
      out._.push(tok);
      continue;
    }
    const key = tok.slice(2);
    if (flags.has(key)) {
      out[key] = true;
      continue;
    }
    const val = argv[++i];
    if (val === undefined) throw new Error(`--${key} 缺少参数值`);
    if (repeatable.has(key)) (out[key] ??= []).push(val);
    else out[key] = val;
  }
  return out;
}

/** 必填参数检查，缺失时打印用法并退出。 */
export function requireArgs(args, keys, usage) {
  const missing = keys.filter((k) => !args[k] || args[k].length === 0);
  if (missing.length) {
    console.error(`✗ 缺少参数：${missing.map((k) => `--${k}`).join(", ")}`);
    console.error(`用法：${usage}`);
    process.exit(1);
  }
}

/* ------------------------------ CSV ------------------------------ */

function csvEscape(v) {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** rows: string[][]（含表头行）→ 带 UTF-8 BOM 的 CSV 文本（Excel 直开不乱码）。 */
export function csvStringify(rows) {
  const BOM = String.fromCharCode(0xfeff);
  return (
    BOM + rows.map((r) => r.map(csvEscape).join(",")).join("\r\n") + "\r\n"
  );
}

/** 解析 CSV 文本（支持引号转义与引号内换行）→ string[][]。 */
export function csvParse(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const src =
    text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // 去 BOM
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  return rows;
}

/**
 * CSV 字节解码：UTF-8（fatal）优先，失败回退 GB18030。
 * 与 web 端 decodeCsvFileBytes 策略一致，兼容 Windows Excel「ANSI」另存的文件。
 */
export function decodeCsvBytes(buf) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("gb18030").decode(buf);
  }
}

/* ---------------------------- 其他工具 ---------------------------- */

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** fn 失败重试一次（间隔 delayMs），仍失败则抛出。 */
export async function withRetry(fn, delayMs = 2000) {
  try {
    return await fn();
  } catch (e) {
    console.warn(`  ○ 调用失败将重试一次：${e.message}`);
    await sleep(delayMs);
    return await fn();
  }
}

/** 双侧符号检验：p = min(1, 2 * P(X <= min(wins, losses)))，平局需在调用前剔除。 */
export function signTestP(wins, losses) {
  const n = wins + losses;
  if (n === 0) return 1;
  const k = Math.min(wins, losses);
  // C(n,i) * 0.5^n 逐项累加（n<=几百都数值稳定）
  let p = 0;
  let coef = Math.pow(0.5, n); // C(n,0)*0.5^n
  for (let i = 0; i <= k; i++) {
    p += coef;
    coef = (coef * (n - i)) / (i + 1);
  }
  return Math.min(1, 2 * p);
}
