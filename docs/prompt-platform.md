# 提示词工程平台（Prompt Engineering Platform）— 基于 Langfuse 的实施计划

## Context（背景与目标）

公司（亚马逊跨境电商）下半年要做一个**系统化管理 Prompt 生命周期**的内部平台，最终服务于 7 个部门（产品中心 / 供应链中心 / 运营中心 / 内容创意中心 / 人力资源部 / 财务部 / 信息部），以**文本生成为主、少量图像**。**初期由技术团队使用与管控**，业务部门后续再接入。基座选定 **Langfuse**（已下载至 `D:\code\langfuse-0630\langfuse`，v3.202.1）。

经代码勘探确认：Langfuse **原生已提供 5.1（模板库）、5.3（版本控制）、5.4（评估/对比）的绝大部分能力**，因此本项目的核心不是"从零造轮子"，而是**在 Langfuse 仓库内做有纪律的扩展 + 配置 + 中文化 + 种子内容**。真正的净新增功能是 **5.2 自动正/负向提示词** 与 **5.5 行业最佳实践沉淀**。

本计划先"**搭好框架**"（可运行的基座 + 5 个模块的骨架 + 组织/权限/分类体系 + 中文 UI 脚手架），细化留到后续迭代。

### 已确认决策（2026-07-01）
1. **构建方式**：在 Langfuse 仓库内新建分支扩展（feature 目录 + 极少核心改动），不做独立伴生应用。
2. **界面语言**：现在就上**中文 i18n**（Langfuse 为 Pages Router、纯英文，选用 **next-i18next**，新增 `zh` locale）。
3. **图像提示词**：作为**结构化文本模板**管理（正向/负向 + 参数字段），平台内不出图。
4. **组织/权限**：**OSS 自托管**；**初期仅技术团队使用与管控**，业务部门暂不接入（留待后续"部门接入"阶段），因此**不做细粒度权限设计**。Prompt 库按 **收集 / 分析 / 生成** 分类。

---

## 总体架构

### 代码落位
- **全部内容（应用代码、文档、种子脚本、部署配置）都放进 Langfuse 仓库** `D:\code\langfuse-0630\langfuse`，新建 git 分支（建议 `feature/prompt-platform`）。**不单独使用 `prompt-platform` 目录**。
- 文档/说明放仓库内（如 `docs/prompt-platform.md`）；部署覆盖直接用仓库已有的 `docker-compose.override.yml`。
- 遵循 Langfuse 的 **feature-folder 模式**：`web/src/features/<name>/{components, server/routers, server/actions, hooks}`，tRPC 路由在 [root.ts](web/src/server/api/root.ts) 注册一行，导航在 [routes.tsx](web/src/components/layouts/routes.tsx) 增一项。

### 项目 / 分类模型
- **初期**：1 个 Organization + **1 个 Project**（如 `prompt-platform`），成员为**技术团队**。业务部门与"每部门一 Project/Org"的拆分**留到后续"部门接入"阶段**。
- **分类体系（taxonomy）**用 Prompt 的 `name` 路径（`/` 即文件夹）+ `tags[]` + `labels[]` 表达，无需改表：
  - **一级文件夹 = 收集 / 分析 / 生成**（`collect|analyze|generate`）
  - **二级文件夹 = 场景**（如 `listing优化`、`差评回复`、`关键词调研`、`供应商询盘`…）
  - **tags** = 品类（category）/ 渠道（channel: amazon/独立站/社媒）/ `best-practice`
  - **labels** = `production` / `latest` / 自定义（发布与回溯）
- **权限**：初期用 Langfuse 默认（OSS）鉴权，技术团队成员读写即可，**不做额外的细粒度权限设计**；新模块沿用现有 `prompts:read`/`prompts:CUD` scope。细粒度权限与部门隔离随"部门接入"阶段再评估。
- **实现约束**：仍为 OSS 自托管，实现时避免依赖企业版专属能力（受保护标签、项目级 RBAC、多租户 SSO、UI customization），以免运行时被 entitlement 拦截。

### 技术栈（现状，不改）
Next.js 16（**Pages Router**）/ React 19 / tRPC v11 / Prisma 6（Postgres）/ ClickHouse（trace/score）/ Redis（缓存/队列 BullMQ）/ MinIO（S3）/ Tailwind 4 + shadcn-ui。LLM 抽象层 [fetchLLMCompletion.ts](packages/shared/src/server/llm/fetchLLMCompletion.ts) 基于 LangChain，支持 OpenAI / Azure / Anthropic / Google / Vertex / Bedrock；`LlmApiKeys` 支持自定义 `baseURL`，**国内 OpenAI 兼容模型（Qwen/DeepSeek/豆包/Kimi 等）可直接接入**。

---

## 模块实现方案

### 5.1 Prompt Template Library — 可复用模板库
**复用（原生）**：`Prompt` 模型（`name` 支持 `/` 文件夹、`tags[]`、`labels[]`、`config`、`commitMessage`）、文件夹树 UI、搜索/过滤、`PromptDependency`（提示词组合）。核心文件：[schema.prisma](packages/shared/prisma/schema.prisma)（`Prompt`/`PromptDependency`）、[promptRouter.ts](web/src/features/prompts/server/routers/promptRouter.ts)、`web/src/pages/project/[projectId]/prompts/`。

**新增（轻量）**：
- **分类落地**：约定并固化 `收集/分析/生成` 一级目录 + 场景二级目录 + 受控 tag 词表（新增常量文件，如 `web/src/features/prompt-platform/taxonomy.ts`）。
- **种子内容**：为每部门预置若干模板（见"种子数据"）。
- （可选）**按分类浏览**的入口卡片视图，复用现有 `prompts-table` 的 `pathPrefix` 过滤，不新建复杂 UI。

### 5.2 Auto Positive / Negative Prompt — 自动增强/约束（**净新增**）
新建 feature：`web/src/features/prompt-enhancer/`
- **server/routers/promptEnhancerRouter.ts**：
  - `enhance`（生成"正向/增强"版本）、`deriveNegative`（生成"负向/约束"）、`critique`（给出改进建议）。
  - 复用 [fetchLLMCompletion.ts](packages/shared/src/server/llm/fetchLLMCompletion.ts) + 项目 `LlmApiKeys`/`DefaultLlmModel`；用**元提示词（meta-prompt）**模板驱动（针对跨境电商文案/合规场景内置几套）。
  - 鉴权 `throwIfNoProjectAccess({ scope: "prompts:CUD" })`（[checkProjectAccess](web/src/features/rbac/utils/checkProjectAccess.ts)）。
  - 结果可"一键存为新版本"——复用 [createPrompt.ts](web/src/features/prompts/server/actions/createPrompt.ts) / prompt-api-service。
- **components/**：增强面板（输入草稿 → 输出 正向 / 负向 / 说明 三栏，diff 对照，保存为版本）。
- **图像提示词**：同一模块内提供"图像模式"——正向/负向为文本字段 + 参数（尺寸/风格/模型）存入 `Prompt.config`（JSON），`type` 仍为 text，用 tag `image` 标记。**平台内不出图**。
- 注册：root.ts 增 `promptEnhancer: promptEnhancerRouter`；在 Prompt 详情页/Playground 旁挂入口按钮。

### 5.3 Prompt Version Management — 版本控制与回溯
**基本全复用**：`Prompt.version` 自增、`labels[]`（`production`/`latest`/自定义）、[PromptVersionDiffDialog.tsx](web/src/features/prompts/components/PromptVersionDiffDialog.tsx) 版本 diff、`commitMessage`、按 label 切换实现回溯。
**新增（可选微调）**：在版本历史加一个"**回溯到此版本**"便捷按钮（本质是 `setLabels` 把 `production` 指向旧版本，复用现有 mutation）。**不使用**企业版"受保护标签"。

### 5.4 Prompt Evaluation System — 效果评估 / 对比
**复用（原生，几乎齐全）**：
- `Dataset`/`DatasetItem`/`DatasetRuns`/`DatasetRunItems` + **并排对比表** [DatasetCompareRunsTable.tsx](web/src/features/datasets/components/DatasetCompareRunsTable.tsx)（对比页 `web/src/pages/project/[projectId]/datasets/[datasetId]/compare/index.tsx`）。
- **LLM-as-judge / 代码评估**：`EvalTemplate`/`JobConfiguration`/`JobExecution`（[evals/server/router.ts](web/src/features/evals/server/router.ts)、[worker evalService.ts](worker/src/features/evaluation/evalService.ts)）+ `ScoreConfig`（NUMERIC/CATEGORICAL/BOOL/TEXT）。

**新增（引导层，把"对比不同 Prompt"做顺）**：
- 轻量"**Prompt A/B 评估**"启动器（可放在 `prompt-enhancer` 或新建 `prompt-experiment` feature）：选定同名 Prompt 的多个版本/label + 一个 Dataset → 分别创建 DatasetRun → **深链到现有 compare 页**。执行复用 playground 的 [chatCompletionHandler.ts](web/src/features/playground/server/chatCompletionHandler.ts) 路径。
- **种子评审模板**：内置跨境电商向 LLM-as-judge（如 `listing质量`、`品牌调性合规`、`平台政策合规`、`事实一致性`）。

**新增（分层评估体系，脚本层）**：初版"四维绝对分比均值"实测区分度低（样本少、绝对分聚集、生成与裁判同模型自我偏好、裁判未经人工校准），升级为四层体系，主结论改由 pairwise 胜率给出：

1. **代码护栏检查** [ab-code-checks.mjs](../scripts/prompt-platform/ab-code-checks.mjs)：确定性规则（空输出/标题≤200/五点=5/违禁词/语言/关键词覆盖）经 Scores API 写 trace 级 `code-*` 分与 run 级 `code-pass-rate`；零 LLM 成本，定位为合规护栏，不与质量结论混算。
2. **Pairwise 成对裁判** [ab-pairwise-judge.mjs](../scripts/prompt-platform/ab-pairwise-judge.mjs)：双向判定消位置偏差、`JUDGE_*` 独立网关避免自我偏好、输出 wins/losses/ties/n + 双侧符号检验 p 值；写 `pairwise-win`/`pairwise-win-rate`。**这是 A/B 主结论。**
3. **黄金集人工校准** [golden-set.mjs](../scripts/prompt-platform/golden-set.mjs)：CSV 导出（候选顺序随机化）→ 运营 Excel 填偏好 → 导入写 `human-win` → 输出裁判-人工一致率 + Cohen's kappa；≥80% 裁判方可放量。
4. **数据集分层扩充** [seed-listing-ab-eval.mjs](../scripts/prompt-platform/seed-listing-ab-eval.mjs)：5 → ~40 条（8 品类 × 5 站点 × 4 语言 + 10 类边缘样本），expectedOutput 写成裁判 rubric；重建时清理旧 run 防对齐污染。长期数据来源=生产 trace 回灌 + bad case 回归集，而非一次性造数。

共享库 [lib.mjs](../scripts/prompt-platform/lib.mjs)（run/item/trace/score 读写、run 对齐校验、CSV/GB18030）。所有分数用确定性 id（幂等重跑）；读取走 `GET /api/public/v2/scores`。操作步骤见操作手册 6.6–6.8。

### 5.5 Industry Prompt Collection — 行业最佳实践沉淀（**净新增，轻量**）
新建 feature：`web/src/features/prompt-collection/`
- **"沉淀为最佳实践"动作**：给某 Prompt 版本打 `best-practice` tag（并可归档到 `best-practice/<场景>` 文件夹），复用 `duplicatePrompt` / `updateTags` / `createPrompt`。
- **浏览/检索视图**：按 收集/分析/生成 + 场景 + 品类/渠道 tag 过滤的画廊/列表（复用现有 prompt 过滤与 `prompts-table`）。
- 注册 root.ts + routes.tsx（`RouteGroup.PromptManagement` 下）。
- （部门接入阶段可再抽为独立的共享"最佳实践库" Project，供跨部门只读复用。）

---

## 横切工作（Cross-cutting）

### A. 中文 i18n（next-i18next）
- `pnpm --filter web add next-i18next react-i18next i18next`；新增 `web/next-i18next.config.js`。
- [next.config.mjs](web/next.config.mjs) 的 `i18n.locales` 增加 `"zh"`（保留 Pages Router 内置路由）。
- 建 `web/public/locales/{en,zh}/{common,nav,prompts,evals,enhancer,collection}.json`；`_app.tsx` 用 `appWithTranslation` 包裹；页面 `getStaticProps/getServerSideProps` 注入 `serverSideTranslations`。
- **导航文案外置**：[routes.tsx](web/src/components/layouts/routes.tsx) 的 `title` 由硬编码英文改为 i18n key（或在渲染侧 `t(route.title)`）。
- **策略**：先把 **导航 + 5 个模块的新/核心界面 + Prompt/Eval 高频页** 中文化；其余英文文案**渐进式**替换（量大，标记为后续迭代，不阻塞框架落地）。

### B. 种子数据 / 分类体系（seed）
- 扩展 `packages/shared/prisma/seed.ts`（或仓库内 `scripts/` 放独立脚本）：创建 1 Org + 1 Project + 技术团队成员；建 `收集/分析/生成/<场景>` 文件夹骨架；灌入十余个起步模板（覆盖跨境电商典型场景）+ 4 个 judge 模板 + 受控 tag 词表。

### C. LLM 接入
- 在各 Project 设置页配置 `LlmApiKeys`（OpenAI/Anthropic + 国内模型走 `baseURL`），并设 `DefaultLlmModel`（供 enhancer 与 eval 使用）。
- 部署需设 **`ENCRYPTION_KEY`**（256-bit hex）以加密存储 LLM 密钥。

### D. 部署
- 开发：`pnpm i` → `pnpm run infra:dev:up`（Postgres/ClickHouse/Redis/MinIO）→ `pnpm run db:migrate && db:seed` → `pnpm run dev`（web+worker）。或一键 `pnpm run dx`。
- 生产：`docker-compose.yml`；配置 `.env`（`DATABASE_URL`、`CLICKHOUSE_*`、`REDIS_*`、`NEXTAUTH_*`、`SALT`、`ENCRYPTION_KEY`、S3/MinIO、可选单一 SSO）。
- 用仓库已有的 `docker-compose.override.yml` 存放公司特定 env/端口覆盖。

---

## 关键改动 / 新增文件清单

**新增（feature 目录）**
- `web/src/features/prompt-enhancer/**`（5.2）
- `web/src/features/prompt-collection/**`（5.5）
- `web/src/features/prompt-platform/taxonomy.ts`（分类与 tag 词表常量）
- （可选）`web/src/features/prompt-experiment/**`（5.4 A/B 启动器）
- `web/public/locales/{en,zh}/*.json`、`web/next-i18next.config.js`
- 种子脚本（扩展 `packages/shared/prisma/seed.ts`）
- 文档 `docs/prompt-platform.md`

**少量核心改动（touchpoints）**
- [root.ts](web/src/server/api/root.ts)：注册新 tRPC 路由（每模块 1 行）
- [routes.tsx](web/src/components/layouts/routes.tsx)：新增导航项 + `title` 走 i18n
- [next.config.mjs](web/next.config.mjs)：`i18n.locales` 加 `zh`
- `web/src/pages/_app.tsx`：`appWithTranslation` 包裹
- （视需要）Prompt 详情页/Playground 挂"增强/沉淀/AB评估"入口按钮

**基本不改**：Prisma schema（沿用现有 `Prompt`/`Dataset`/`Eval*` 等模型，taxonomy 用 name/tags/labels 表达，避免迁移）；如后续要给图像模板加强类型可再评估加字段。

---

## 分阶段实施（先搭框架）

> **本次落地范围：仅 P0 + P1**（基座跑通 + 分类与种子）；P2–P5 及"部门接入"后续逐步实现。本计划文档随实现一并保存到仓库 `docs/prompt-platform.md`。

- **P0 基座跑通**：装依赖、起 infra、迁移+seed、`pnpm dev` 打开 `localhost:3000`、建 1 Org + 1 Project、加技术团队成员、配一个 LLM Key。产出：可运行的基座。
- **P1 分类与种子（5.1/5.5 基础）**：落地 收集/分析/生成 taxonomy + tag 词表 + 种子模板 + `best-practice` 归档。
- **P2 i18n 脚手架**：接入 next-i18next + `zh` locale，中文化导航与 Prompt/Eval 核心页。
- **P3 5.2 增强器**：`prompt-enhancer` 模块（正向/负向/图像模式 + 存为版本）。
- **P4 5.5 沉淀 + 5.4 A/B**：`prompt-collection` 沉淀动作与浏览；`prompt-experiment` 引导 + 种子 judge 模板。
- **P5 收尾**：文档、渐进补齐其余中文文案、生产部署。
- **（后续）部门接入**：业务部门上线时，再做按部门拆分 Project/Org、细粒度权限与最佳实践库共享。

（5.3 全程复用原生，无独立阶段；仅在 P2/P4 顺手加"回溯"按钮。）

---

## 验证方式（Verification）

1. **基座**：`pnpm run infra:dev:up && pnpm run db:migrate && pnpm run db:seed && pnpm run dev` → 浏览器打开 `http://localhost:3000`，能登录、看到 Org + 7 个部门 Project。
2. **5.1/5.5**：在某部门 Project 的 `生成/listing优化/…` 建模板；在「最佳实践库」按分类/标签过滤可见；"沉淀为最佳实践"动作生效。
3. **5.2**：配好 `DefaultLlmModel` 后，输入草稿 → 得到 正向/负向/说明 → "存为新版本"成功；图像模式正/负向 + 参数写入 `config`。
4. **5.3**：改动生成新版本，打开 **版本 diff**，用"回溯"把 `production` 切回旧版本，SDK/接口按 label 取到正确版本。
5. **5.4**：建 Dataset + 同名 Prompt 两个版本 → A/B 启动器分别跑 DatasetRun → **compare 页并排**看到两版输出与 judge 打分。
6. **i18n**：切换语言，导航与核心页显示中文；`zh`/`en` 均可正常路由。
7. **测试**：为 enhancer 的 meta-prompt/router 写单测；沿用仓库 `pnpm test`/`vitest` 与 `pnpm lint`、`pnpm typecheck`。

---

## 待确认 / 风险
- **部门接入（后续阶段）**：当前仅技术团队使用与管控；业务部门上线时，再决定按部门拆分 Project 或 Organization、以及细粒度权限（届时若需项目级 RBAC/审计，再评估企业版）。
- **中文化范围**：全量翻译工作量大；框架期只覆盖导航 + 新/核心页，其余渐进补齐。
- **图像出图**：当前不做；若后续要平台内预览，再评估接入 OpenAI Images / SD / 国内文生图为独立模块。
- **上游同步**：仓库内扩展会与 Langfuse 上游产生少量合并冲突；靠"改动集中在新 feature 目录 + 极少 touchpoints"控制成本。
- **审计/合规**：审计日志为企业版 entitlement；OSS 下如需合规审计，需自建轻量审计（或后续上 License）。
