/**
 * 验证「默认评估模型 / LLM-as-judge」所用网关是否支持结构化输出。
 *
 * Langfuse 评估器走 function calling（修复后），不再对自定义 OpenAI 兼容网关
 * 发送 json_schema response_format。
 *
 * 用法（PowerShell）：
 *   $env:LLM_BASE_URL="https://litellm.example.com/v1"
 *   $env:LLM_API_KEY="sk-..."
 *   $env:LLM_MODEL="deepseek/deepseek-v4-pro"
 *   node scripts/prompt-platform/verify-eval-model.mjs
 *
 * 可选：
 *   $env:LLM_PROVIDER="deepseek-v4-pro"   # 仅用于 Langfuse testModelCall 步骤
 *   $env:SKIP_JSON_SCHEMA="1"           # 跳过 json_schema 对照（已知会 400 时可加速）
 *   $env:RUN_LANGFUSE_TEST="1"          # 额外跑 packages/shared 的 testModelCall（需先 build shared）
 */

const BASE_URL = (process.env.LLM_BASE_URL || "").replace(/\/$/, "");
const API_KEY = process.env.LLM_API_KEY || "";
const MODEL = process.env.LLM_MODEL || "deepseek/deepseek-v4-pro";
const SKIP_JSON_SCHEMA = process.env.SKIP_JSON_SCHEMA === "1";
const RUN_LANGFUSE_TEST = process.env.RUN_LANGFUSE_TEST === "1";

const USER_PROMPT =
  'Extract a score (1-5) and reasoning from this text: "This is a test. It worked perfectly because it matched all passing criteria."';

function fail(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

function ok(msg) {
  console.log(`✓ ${msg}`);
}

function usage() {
  console.log(`
用法：
  $env:LLM_BASE_URL="<网关 Base URL，含 /v1>"
  $env:LLM_API_KEY="<API Key>"
  $env:LLM_MODEL="<模型名>"
  node scripts/prompt-platform/verify-eval-model.mjs

示例（DeepSeek via LiteLLM）：
  $env:LLM_BASE_URL="http://8.216.33.218:4000/v1"
  $env:LLM_API_KEY="sk-..."
  $env:LLM_MODEL="deepseek/deepseek-v4-pro"
  node scripts/prompt-platform/verify-eval-model.mjs
`);
}

async function chatCompletion(body) {
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, text };
}

async function testJsonSchema() {
  console.log("\n[1/2] json_schema response_format（旧路径，DeepSeek 通常失败）");
  const { status, json, text } = await chatCompletion({
    model: MODEL,
    messages: [{ role: "user", content: USER_PROMPT }],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "eval_test",
        schema: {
          type: "object",
          properties: {
            score: { type: "string" },
            reasoning: { type: "string" },
          },
          required: ["score", "reasoning"],
          additionalProperties: false,
        },
        strict: true,
      },
    },
  });

  if (status >= 400) {
    const msg =
      json?.error?.message || json?.message || text.slice(0, 200);
    console.log(`  → HTTP ${status}: ${msg}`);
    if (/response_format.*unavailable/i.test(msg)) {
      ok("符合预期：该网关不支持 json_schema（即浏览器里看到的 400）");
      return;
    }
    console.log("  → 非典型错误，请检查密钥/模型/网络");
    return;
  }

  console.log("  → 意外成功：该网关支持 json_schema");
}

async function testFunctionCalling() {
  console.log("\n[2/2] function calling（Langfuse 修复后的评估路径）");
  const { status, json, text } = await chatCompletion({
    model: MODEL,
    messages: [{ role: "user", content: USER_PROMPT }],
    tools: [
      {
        type: "function",
        function: {
          name: "EvalTest",
          description: "Return score and reasoning for the evaluation test.",
          parameters: {
            type: "object",
            properties: {
              score: { type: "string" },
              reasoning: { type: "string" },
            },
            required: ["score", "reasoning"],
          },
        },
      },
    ],
    tool_choice: { type: "function", function: { name: "EvalTest" } },
  });

  if (status >= 400) {
    const msg =
      json?.error?.message || json?.message || text.slice(0, 300);
    fail(`function calling 失败 (HTTP ${status}): ${msg}`);
  }

  const toolCall =
    json?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
  if (!toolCall) {
    fail(`function calling 返回 200 但无 tool_calls：${text.slice(0, 300)}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(toolCall);
  } catch {
    fail(`tool call 参数不是合法 JSON：${toolCall.slice(0, 200)}`);
  }

  if (!parsed.score || !parsed.reasoning) {
    fail(`缺少 score/reasoning 字段：${JSON.stringify(parsed)}`);
  }

  ok(`function calling 成功：score=${parsed.score}, reasoning=${parsed.reasoning.slice(0, 60)}...`);
}

async function runLangfuseTestModelCall() {
  console.log("\n[3/3] Langfuse testModelCall（需 pnpm --filter @langfuse/shared run build）");
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const { dirname, join } = await import("node:path");
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const env = {
    ...process.env,
    LLM_BASE_URL: BASE_URL,
    LLM_API_KEY: API_KEY,
    LLM_MODEL: MODEL,
    LLM_PROVIDER: process.env.LLM_PROVIDER || "verify-eval-model",
    ENCRYPTION_KEY:
      process.env.ENCRYPTION_KEY ||
      "0000000000000000000000000000000000000000000000000000000000000000",
  };
  const result = spawnSync(
    process.platform === "win32" ? "pnpm.cmd" : "pnpm",
    ["exec", "tsx", "scripts/prompt-platform/verify-eval-model-call.ts"],
    { stdio: "inherit", env, cwd: repoRoot, shell: process.platform === "win32" },
  );
  if (result.status !== 0) {
    fail("testModelCall 失败（见上方输出）");
  }
  ok("testModelCall 通过");
}

async function main() {
  if (!BASE_URL || !API_KEY) {
    usage();
    fail("请设置 LLM_BASE_URL 与 LLM_API_KEY");
  }

  console.log("验证评估模型网关");
  console.log(`  Base URL : ${BASE_URL}`);
  console.log(`  Model    : ${MODEL}`);

  if (!SKIP_JSON_SCHEMA) {
    await testJsonSchema();
  } else {
    console.log("\n[1/2] 跳过 json_schema 对照（SKIP_JSON_SCHEMA=1）");
  }

  await testFunctionCalling();

  if (RUN_LANGFUSE_TEST) {
    await runLangfuseTestModelCall();
  } else {
    console.log(
      "\n提示：若要验证 Langfuse 代码路径，先 build shared，再：",
    );
    console.log(
      '  $env:RUN_LANGFUSE_TEST="1"; node scripts/prompt-platform/verify-eval-model.mjs',
    );
  }

  console.log("\n全部通过。请在 UI 重新保存默认评估模型（Evaluators → Default model）。");
  console.log("若用 Docker 部署，需先 rebuild web/worker 镜像使代码修复生效。");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
