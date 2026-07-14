# 提示词工程平台 · 操作手册（SOP）

> **面向读者**：技术团队（平台运维 + 提示词工程师）。
> **平台基座**：Langfuse v3.202.1（OSS 自建）+ 本仓库 `feature/prompt-platform` 分支的扩展模块。
> **本文定位**：**独立、可照做**的操作说明。每一步都给出「操作 → 预期结果」，照做即可复现全部功能。
> 平台的设计背景、模块取舍与决策记录见同目录 `[prompt-platform.md](./prompt-platform.md)`。

---

## 目录

- [0. 快速认识平台](#0-快速认识平台)
- [1. 启动与运维](#1-启动与运维)
- [2. 一次性初始化（新环境）](#2-一次性初始化新环境)
- [3. 模块 5.1 / 5.3 · 模板库与版本管理](#3-模块-51--53--模板库与版本管理)
- [4. 模块 5.2 · 提示词增强（自动正/负向）](#4-模块-52--提示词增强自动正负向)
- [5. 模块 5.5 · 最佳实践库](#5-模块-55--最佳实践库)
- [6. 模块 5.4 · A/B 评估 + 自动打分（完整流程）](#6-模块-54--ab-评估--自动打分完整流程)
- [7. 分数与二次分析](#7-分数与二次分析)
- [8. 一次完整演练（Checklist）](#8-一次完整演练checklist)
- [附录 A · 关键路径](#附录-a--关键路径)
- [附录 B · 常用 API 速查](#附录-b--常用-api-速查)

---



## 0. 快速认识平台



### 0.1 平台是做什么的

围绕跨境电商提示词的**全生命周期**，把 5 个能力做成侧栏可点的模块：


| 编号  | 能力        | 侧栏入口（分组）                             | 一句话说明                                            |
| --- | --------- | ------------------------------------ | ------------------------------------------------ |
| 5.1 | 提示词模板库    | **提示词**（提示词管理）                       | 按 `收集 / 分析 / 生成` 三级目录管理可复用模板                     |
| 5.2 | 自动正/负向提示词 | **提示词增强**（提示词管理）                     | 把草稿一键增强为「正向 + 负向约束 + 改进建议」                       |
| 5.3 | 版本控制与回溯   | **提示词**（版本 / 标签 / Diff）              | Langfuse 原生：版本号、`production`/`latest` 标签、版本对比与回滚 |
| 5.4 | 效果评估对比    | **A/B 评估**（评估）→ 配合 **数据集** / **评估器** | 两个版本跑同一数据集 → 并排对比 + LLM-as-judge 自动打分            |
| 5.5 | 行业最佳实践沉淀  | **最佳实践库**（提示词管理）                     | 给模板打 `best-practice` 标签并集中浏览                     |


> 5.1 / 5.3 / 5.4 主要是 **Langfuse 原生能力**；5.2 与 5.5 是本平台**净新增**模块。



### 0.2 访问与登录


| 项       | 值                                                                     |
| ------- | --------------------------------------------------------------------- |
| 访问地址    | [http://localhost:3001](http://localhost:3001)                        |
| 组织 / 项目 | `跨境电商 Prompt 平台` / `Prompt Platform`（**projectId：**`prompt-platform`） |
| 登录账号    | `x_gino@icloud.com`（密码由管理员保管，不在文档中）                                   |




### 0.3 侧栏入口速查（新模块的直达链接）

三个新模块的 URL 里 `projectId` 就是 `prompt-platform`：


| 模块          | 侧栏名称       | 直达 URL                                     |
| ----------- | ---------- | ------------------------------------------ |
| 5.2 增强器     | **提示词增强**  | `/project/prompt-platform/prompt-enhancer` |
| 5.5 最佳实践库   | **最佳实践库**  | `/project/prompt-platform/best-practices`  |
| 5.4 A/B 启动器 | **A/B 评估** | `/project/prompt-platform/prompt-ab`       |


> 界面语言：右上角有**语言切换**（中/英）。本手册按中文界面描述。



### 0.4 分类与命名约定（务必遵守）

分类固定为三大阶段（定义见 `web/src/features/prompt-platform/taxonomy.ts` 的 `STAGES`）：


| 阶段     | 文件夹  | 覆盖场景                                   |
| ------ | ---- | -------------------------------------- |
| **收集** | `收集` | 关键词/竞品/评论采集、供应商询盘等**信息获取**类            |
| **分析** | `分析` | 选品、竞品 SWOT、评论根因、广告诊断等**分析洞察**类         |
| **生成** | `生成` | Listing 文案、A+、EDM、差评回复、图像提示词等**内容产出**类 |


**模板命名统一为** `阶段/场景/名称`，斜杠会被 Langfuse 自动识别为文件夹层级：

```
生成/Listing文案/标题与五点描述
分析/评论分析/差评根因分析
收集/关键词调研/亚马逊关键词头脑风暴
```

> ⚠️ `taxonomy.ts` 的 `STAGES[].folder` 与种子脚本 `seed.mjs` 顶部的 `STAGE_FOLDERS` 是**同步锚点**，改一处必须改另一处，否则已种子的数据会脱离最佳实践库的分类筛选。

---



## 1. 启动与运维



### 1.1 前置条件

- **Docker Desktop 正在运行**。若命令报 `open //./pipe/dockerDesktopLinuxEngine`，先启动
`C:\Program Files\Docker\Docker\Docker Desktop.exe`，等待约 15 秒再重试。
- 仓库根目录存在 `.env.docker`（容器专用环境文件，见 [1.4](#14-环境文件-envdocker关键约定)）。



### 1.2 启动整套服务（从源码构建 web）

在仓库根目录 `D:\code\langfuse-0630\langfuse` 执行：

```bash
docker compose \
  --project-directory D:/code/langfuse-0630/langfuse \
  --env-file D:/code/langfuse-0630/langfuse/.env.docker \
  -f docker-compose.yml \
  -f docker-compose.override.yml \
  -f docker-compose.ppbuild.yml \
  up -d --build --wait
```

三个 compose 文件各自的职责：


| 文件                            | 作用                                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| `docker-compose.yml`          | Langfuse 官方基础栈（web / worker / postgres / clickhouse / redis / minio）                                  |
| `docker-compose.override.yml` | **本机端口重映射**：web → **3001**，宿主 Postgres → 5433                                                         |
| `docker-compose.ppbuild.yml`  | **只重建** `langfuse-web`（含本平台代码），镜像标签 `langfuse-prompt-platform/web:local`，并设 `HOSTNAME=0.0.0.0` + 健康检查 |


> - `--wait` 会阻塞到所有容器 healthy 才返回；**不要**在后面接 `echo`，否则会掩盖真实退出码。
> - 只改了前端代码时也需要带 `--build`，因为 web 镜像是从源码构建的。

**预期结果**：命令最终返回 0，`docker ps` 中各容器状态为 `healthy`。

### 1.3 健康检查与日志

```bash
# 1) 健康端点应返回 200
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3001/api/public/health

# 2) 各容器应为 healthy
docker ps --format '{{.Names}}\t{{.Status}}'

# 3) web / worker 日志（A/B 与评分由 worker 执行，排障重点看 worker）
docker logs langfuse-langfuse-web-1    --tail 50
docker logs langfuse-langfuse-worker-1 --since 5m
```



### 1.4 环境文件 `.env.docker`（关键约定）

- **容器栈必须用** `--env-file .env.docker`**，不要用仓库根** `.env`。后者是面向宿主机本地运行的
localhost 端口布局，会让容器连不上数据库（报 `Can't reach database server at localhost:5433`）。
- `.env.docker` **刻意不定义** `DATABASE_URL / CLICKHOUSE_* / REDIS_HOST / S3 endpoint`，
从而让 compose 回退到容器内主机名（`postgres` / `clickhouse` / `redis` / `minio`）。
- `ENCRYPTION_KEY / SALT / NEXTAUTH_SECRET` 必须**保持首次创建时的值不变**——
数据库里已存的 LLM 密钥是用这个 `ENCRYPTION_KEY` 加密的，改了会导致解密/鉴权失败。
- `LANGFUSE_INIT_*` 用于首次启动**幂等**初始化组织/项目/用户/API Key，不会覆盖已存在的对象。



### 1.5 常见故障速查


| 现象                                                    | 原因                                                | 处理                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 容器崩溃 `./web/entrypoint.sh: No such file or directory` | Windows 检出把 `*.sh` 变成 CRLF，破坏 Linux shebang       | 已由 `.gitattributes`（`*.sh text eol=lf`）修复；若复发：`git ls-files '*.sh' | xargs sed -i 's/\r$//'` 后重建 |
| 容器 unhealthy、健康检查连不上                                  | Next 绑定到容器 ID 主机名                                 | `docker-compose.ppbuild.yml` 已设 `HOSTNAME=0.0.0.0`；确认该覆盖文件已带上                                    |
| 页面报 `Can't reach database server at localhost:5433`   | 误用了宿主机布局的 `.env`                                  | 改用 `--env-file .env.docker` 重启                                                                   |
| 增强器/评估报 `Internal Server Error`（无细节）                  | Langfuse 对客户端屏蔽 `INTERNAL_SERVER_ERROR` 的 message | 看 `docker logs langfuse-langfuse-web-1`；本平台增强器已把模型报错包成 `BAD_REQUEST` 透传真实原因（见 [4.3](#43-原理与排错)）  |
| A/B 启动后 compare 页长时间空白                                | worker 正在逐条真实调用模型                                 | 看 worker 日志 `Experiment ... completed`（见 [6.2](#62-发起-ab两个-dataset-run)）；速度取决于网关                 |


---



## 2. 一次性初始化（新环境）

> 全新环境按 2.1 → 2.2 走一遍即可。已在运行的现网无需重复。



### 2.1 配置 LLM 连接与默认评估模型（**增强器 / A/B / 评分的共同前置**）

> 这是**所有 AI 能力的总开关**：增强器、A/B 生成、LLM-as-judge 打分**都复用**同一个「项目默认评估模型」。

**步骤 1 · 添加 LLM 连接**
侧栏 **设置（Settings）→ LLM Connections → Add connection**：


| 字段          | 填法                                                        |
| ----------- | --------------------------------------------------------- |
| Provider 名称 | 自定义标识，如 `deepseek-v4-pro`                                 |
| Adapter     | OpenAI 兼容网关（DeepSeek / LiteLLM / Qwen / 豆包 等）选 **openai** |
| API Key     | 网关密钥                                                      |
| Base URL    | 网关地址，如 `http://8.216.33.218:4000/v1`                      |


保存。

**步骤 2 · 设为项目默认评估模型**
侧栏 **评估器（Evaluators）→ Default model** → 选择上一步的模型 → 保存。

- 保存时会做一次真实 `testModelCall`，**保存成功即代表「密钥 + 端点」连通**。
- **预期结果**：默认模型显示为选中状态；此后增强器/A/B/裁判无需再单独配密钥。

> **现网已配**：Provider `deepseek-v4-pro`（openai adapter，Base URL `http://8.216.33.218:4000/v1`），默认模型 `deepseek/deepseek-v4-pro`。



### 2.2 灌入种子模板（13 条起步模板）

种子脚本零依赖（Node ≥ 18 内置 `fetch`），直接走公开 API 写入：

```bash
node scripts/prompt-platform/seed.mjs
```

- 覆盖 `收集 / 分析 / 生成` 三类共 **13 条**，其中 6 条已打 `best-practice`，含 1 条图像模板
（`生成/图像提示词/产品主图-正负向`，`config` 里带 `image/model/size`）。
- **幂等**：已存在同名 prompt（`production` 标签）则跳过，可安全重复执行。
- **预期结果**：终端打印 `Done. N created, M skipped (of 13).`；随后在侧栏 **提示词** 能看到三层文件夹树。



### 2.3 API Key（脚本 / 批量操作用）


| Key            | 值                            |
| -------------- | ---------------------------- |
| 公开 Key（Public） | `pk-lf-prompt-platform-0001` |
| 私有 Key（Secret） | `sk-lf-prompt-platform-0001` |


用法（HTTP Basic）：

```bash
curl -s -u "pk-lf-prompt-platform-0001:sk-lf-prompt-platform-0001" \
  "http://localhost:3001/api/public/v2/prompts?limit=100"
```

> 脚本默认就用这对 Key，`seed.mjs` 无需额外传参；仅在换环境时用
> `$env:LF_PUBLIC_KEY` / `$env:LF_SECRET_KEY` 覆盖。

---



## 3. 模块 5.1 / 5.3 · 模板库与版本管理



### 3.1 新建 / 编辑模板

侧栏 **提示词（Prompts）→ New prompt**，然后：

1. **Name**：填 `阶段/场景/名称`，例如 `生成/Listing文案/标题与五点描述`。斜杠自动形成目录树。
2. **正文**：用 `{{变量}}` 占位。常用变量约定：
  `{{product}}`、`{{marketplace}}`、`{{audience}}`、`{{keywords}}`、`{{language}}`。
3. **Tags**：打业务标签（`amazon`、`邮件`、`独立站`、`image` 等）便于检索；
  要沉淀为最佳实践就打 `best-practice`（也可到 5.5 界面一键操作，见 [第 5 节](#5-模块-55--最佳实践库)）。
4. **Labels**：发布态用 `production`（线上使用）/ `latest`（最新）。
5. 保存。

**预期结果**：生成 **v1**；再次编辑保存生成 **v2、v3…**，版本号自增。

### 3.2 版本、标签与回溯（原生能力）

- **版本号**：每次保存生成递增版本（v1、v2…），带 `commitMessage`。
- **标签管理发布态**：
  - `production` = 线上正式版本，`latest` = 最新版本。
  - **A/B 与线上调用建议锁** `production` **标签**，而不是裸版本号——回滚时只需把 `production` 指到旧版本，调用方无感。
- **版本对比 / 回溯**：在某 prompt 详情页可看**版本列表、逐版本 Diff**；选中历史版本可另存或改标签实现回滚。

> 本平台**不使用**企业版「受保护标签」，回溯即普通的 `setLabels` 操作。

---



## 4. 模块 5.2 · 提示词增强（自动正/负向）

**入口**：侧栏 **提示词增强**（`/project/prompt-platform/prompt-enhancer`）。

### 4.1 文本模式（默认）

1. 顶部模式选 **文本**（默认已选中）。
2. 「**草稿提示词**」文本框输入初版需求，例如：
  > 帮我写一个亚马逊蓝牙耳机的 listing 标题，突出降噪和续航

3.（可选）在下方「**额外要求**」框补充约束：目标市场、字数、口吻、语言等。
4. 点 **生成**，稍候得到**三栏**结果：


| 栏          | 内容                                                |
| ---------- | ------------------------------------------------- |
| **正向（增强）** | 结构化高质量提示词：角色 / 目标 / 上下文 / 约束 / 输出格式，含 `{{变量}}` 占位 |
| **负向（约束）** | 需规避/禁止清单：夸大宣传、违禁词、跑题、编造事实、泄露隐私等                   |
| **改进建议**   | 对草稿的诊断说明                                          |


1. 每栏右上角可**一键复制**（在 http 非安全上下文也有回退，复制成功会短暂变勾）。
2. 满意后按 [3.1](#31-新建--编辑模板) 存为正式模板（建议存到对应 `生成/…` 目录并打标签）。

> **注意**：结果栏本身**没有「一键存为版本」按钮**——请复制后到 **提示词 → New prompt** 手动保存，
> 以便你自行确定 Name/目录/标签。



### 4.2 图像模式（可选）

顶部模式切到 **图像**，草稿框描述你想要的图片（主体 / 场景 / 风格）。生成结果同样是三栏，但语义不同：

- **正向**：英文出图提示词（逗号分隔关键词：主体、风格、构图、光照、材质、画质如 `4k, high detail`）。
- **负向**：英文负向词（排除 `lowres, blurry, watermark, text, deformed` 等常见缺陷）。
- **改进建议**：中文思路说明 + 建议参数（模型 / 尺寸 / 采样步数）。

> 平台**内不出图**：图像提示词作为结构化文本模板管理，参数（尺寸/风格/模型）保存到 `Prompt.config`， 用 `image` 标签标记。种子里 `生成/图像提示词/产品主图-正负向` 就是范例。



### 4.3 原理与排错

- **原理**：调用「项目默认评估模型」+ 内置元提示词，要求模型返回 `{positive, negative, critique}` 的 JSON；
服务端做**稳健解析**，兼容三种形态：裸 JSON / ````json` 围栏 / 前后夹带解释文字。因此不依赖网关的「结构化输出」特性。
- **未配默认模型**：会明确提示先去「设置 → LLM Connections」加密钥、并在「Evaluators → Default model」设默认模型。
- **模型/网关报错**：本平台把 5xx 包装成 `BAD_REQUEST`，把真实报错（超时、鉴权失败、余额不足等）**透传到前端红框**，无需翻日志即可定位。
- **模型返回无法解析的 JSON**：前端会显示「模型未返回可解析的 JSON。原始输出片段：…」，据此调整草稿或换模型。

---



## 5. 模块 5.5 · 最佳实践库

**入口**：侧栏 **最佳实践库**（`/project/prompt-platform/best-practices`）。

### 5.1 浏览与筛选

页面顶部提供三种过滤，可叠加：

- **阶段按钮**：`全部 / 收集 / 分析 / 生成`（按 name 前缀过滤）。
- **搜索框**：按提示词名称模糊匹配。
- **「仅显示已沉淀」复选框**：**默认勾选**，只看已打 `best-practice` 的模板；取消勾选可浏览全部模板并从中挑选沉淀。

表格列：**名称**（可点进 prompt 详情）、**标签**（`best-practice` 高亮为琥珀色）、**最新版本**、**操作**。

### 5.2 沉淀 / 移除

每行「操作」列有一个星标按钮：

- 未沉淀 → 显示 **★ 沉淀**：点击给该 prompt 打 `best-practice` 标签。
- 已沉淀 → 显示 **☆ 移除**：点击移除该标签。

**预期结果**：点击后该行标签即时更新（乐观更新，失败自动回滚）。

> **实现要点**（了解即可）：后端为**原子操作**——服务端 SQL `array_append/array_remove` 直接增删单个标签，
> 覆盖该 name 下**全部版本**（保证「是否最佳实践」跨版本一致），并附带审计日志 + Redis 缓存失效 + 变更事件。
> 因此**并发安全**，无需手动读改整份 tags，也不会覆盖他人的标签修改。

**用途**：把验证过、效果好的提示词集中沉淀，作为团队复用与新人培训素材。

---



## 6. 模块 5.4 · A/B 评估 + 自动打分（完整流程）

> **目标**：**同一提示词的两个版本**跑**同一数据集**，用**分层评估体系**得出可决策的结论：
>
> 1. **代码护栏检查**（[6.6](#66-代码护栏检查脚本零-llm-成本)）——确定性规则拦硬伤，零 LLM 成本；
> 2. **Pairwise 成对裁判**（[6.7](#67-pairwise-成对裁判与胜率结论主结论)）——**A/B 主结论**：胜率 + 显著性检验；
> 3. **黄金集人工校准**（[6.8](#68-黄金集人工校准csv-三步)）——用 30–50 条人工判定校准裁判可信度；
> 4. 四维绝对分（6.3/6.4 的 `ecom-*` 评估器）——**降级为参考**，便于按维度定位问题，不作为主结论。
>
> **前置**：目标 prompt 已有 **≥2 个版本**（否则无法选 A/B）；已配好默认评估模型（[2.1](#21-配置-llm-连接与默认评估模型增强器--ab--评分的共同前置)）。

整体链路：**建数据集 → 发起 A/B（2 个 Run）→ 护栏检查（6.6）→ Pairwise 裁判出主结论（6.7）→（可选）绝对分定位维度问题（6.3–6.5）→ 定期黄金集校准（6.8）**。

### 6.1 准备数据集（含 input / expected output）

数据集每条的 `input` 字段**必须包含 prompt 用到的全部变量**。
以 `生成/Listing文案/标题与五点描述`（变量 `product/marketplace/audience/keywords/language`）为例：

**方式 A · UI**
侧栏 **数据集 → New dataset**，逐条 **Add item**：`input` 填 JSON 对象，`expected output` 填参考答案（可选，供裁判/人工对照）。

**方式 B · API（推荐批量）**

```bash
PK=pk-lf-prompt-platform-0001; SK=sk-lf-prompt-platform-0001; BASE=http://localhost:3001

# 1) 建数据集
curl -s -u "$PK:$SK" -X POST "$BASE/api/public/v2/datasets" \
  -H "content-type: application/json" \
  -d '{"name":"listing-ab-eval","description":"A/B 评估示例数据集"}'

# 2) 加一条 item（input 的键与 prompt 变量一一对应）
curl -s -u "$PK:$SK" -X POST "$BASE/api/public/dataset-items" \
  -H "content-type: application/json" \
  -d '{"datasetName":"listing-ab-eval","input":{"product":"主动降噪蓝牙耳机 ANC TWS","marketplace":"Amazon US","audience":"通勤与差旅的年轻上班族","keywords":"noise cancelling, bluetooth 5.3, 40h playtime","language":"English"},"expectedOutput":"A compliant English title <200 chars + 5 benefit bullets."}'
```

> **关键**：`input` 的键必须与 prompt 里的 `{{变量}}` 完全对应，否则生成时变量填不进去。



### 6.2 发起 A/B（两个 Dataset Run）

**入口**：侧栏 **A/B 评估**（`/project/prompt-platform/prompt-ab`）。

若顶部出现琥珀色提示「尚未设置默认评估模型」，先回 [2.1](#21-配置-llm-连接与默认评估模型增强器--ab--评分的共同前置) 配置。

1. **提示词**：选目标 prompt（需已有 ≥2 个版本）。
2. **版本 A / 版本 B**：分别选两个**不同**版本（下拉里显示为 `v1`、`v2 (production)` 等；选同一个会报「版本 A 与 B 不能相同」）。
3. **数据集**：选 [6.1](#61-准备数据集含-input--expected-output) 建好的数据集（无数据集时页面会给出去 **Datasets** 创建的链接）。

4.（可选）**实验名称前缀**：留空则自动生成 `AB-<提示词名>-<时间戳>`。
5. 点 **启动 A/B 实验**：并行创建两个 Dataset Run，worker 队列对每条 item 用**默认模型**逐条生成。
6. **自动深链**到 compare 页：`/project/prompt-platform/datasets/{datasetId}/compare?runs={A}&runs={B}`。

**进度确认**（worker 逐条真实调用模型，速度取决于网关）：

```bash
docker logs langfuse-langfuse-worker-1 --since 5m | grep -i "Experiment .* completed"
# 例：Experiment <runId> completed in 125114ms. Processed: 5
```

**预期结果**：两个 Run 各 `completed`，compare 页 Outputs 出现两列输出。

### 6.3 预置 LLM-as-judge 评审模板

在 **A/B 评估** 页底部「电商评审模板」区块点 **「一键预置评审模板」**，幂等创建 **4 个**评审模板
（已存在则跳过，按钮旁显示「新建 N 个，已存在 M 个」）：


| 模板名（EvalTemplate.name）     | 维度           | 评什么                  | 分值      |
| -------------------------- | ------------ | -------------------- | ------- |
| `ecom-listing-quality`     | Listing 文案质量 | 关键词覆盖、卖点、可读性、标题/五点规范 | 0–1 连续分 |
| `ecom-brand-tone`          | 品牌调性合规       | 语气、用词风格、人群匹配         | 0–1 连续分 |
| `ecom-policy-compliance`   | 平台政策合规       | 夸大/绝对化、违禁词、侵权、虚假承诺   | 0–1 连续分 |
| `ecom-factual-consistency` | 事实一致性        | 是否编造输入中不存在的规格/功能/认证  | 0–1 连续分 |


- 模板变量为 `{{input}}` / `{{output}}`；`provider/model` **留空** → 运行时用**项目默认评估模型**，因此裁判无需单独配密钥。
- **注意名称区分**：这里 `ecom-`* 是**模板名**；每条分数在结果里的 **score name** 是你在下一步创建评估器时**自己指定**的（建议用 `listing-quality` 等简名，见 6.4）。



### 6.4 挂载评估器（对已有 Run 回填打分）

**入口**：侧栏 **评估器（Evaluators）→ New evaluator**。**四个维度各建一个评估器**，逐个按下表填：


| 配置项                 | 填法                                                               | 说明                                    |
| ------------------- | ---------------------------------------------------------------- | ------------------------------------- |
| **模板（Template）**    | 选一个 `ecom-`* 裁判模板                                                | 4 个维度分别对应 4 个模板                       |
| **目标（Target）**      | `Dataset`                                                        | 评的是数据集运行，而不是线上 trace                  |
| **过滤器（Filter）**     | `Dataset = <你的数据集>`                                              | 锁定只评这个数据集，避免误评其它数据                    |
| **变量映射**            | `input` → **Dataset item · Input** `output` → **Trace · Output** | ⚠️ **最容易错的一步**，见下方说明                  |
| **Score name**      | 与维度对应，如 `listing-quality`                                        | 这就是 compare 页 / Scores 里显示的分数名        |
| **时间范围（timeScope）** | 勾选 **Existing** + **New**                                        | Existing = 回填已有 run；New = 后续新 run 自动评 |
| **Sampling**        | `1`（全量）                                                          | 对每条 item 都打分                          |


保存。

> **⚠️ 变量映射为什么这样填**：A/B 生成的**输出挂在关联 trace 上，不在 dataset item 上**。
> 所以 `output` 必须映射到 **Trace · Output**，而 `input`（需求/上下文）映射到 **Dataset item · Input**。
> 映射错会导致裁判读不到生成结果，分数全为 0 或报错。

**预期结果**：保存后排一个批处理任务，对匹配到的历史 run item 逐条调裁判打分（同样消耗默认模型的调用）。

**进度确认**：

```bash
docker logs langfuse-langfuse-worker-1 --since 2m | grep -i "Evaluation Execution Job"

# 查看某维度已产出的分数条数（看返回 meta.totalItems）
PK=pk-lf-prompt-platform-0001; SK=sk-lf-prompt-platform-0001; BASE=http://localhost:3001
curl -s -u "$PK:$SK" "$BASE/api/public/v2/scores?limit=1&name=listing-quality"
```



### 6.5 查看对比结果

回到 compare 页（`/project/prompt-platform/datasets/{id}/compare?runs=A&runs=B`）：

- **Outputs 标签**：逐条 item 并排看 A/B 输出，每格下方显示各维度分数（💬 悬浮看裁判理由）。
- **Charts 标签**：右上「**Charts ⌄**」下拉 → **Scores** 子菜单 → 勾选各维度 →
得到 **v1 → v2 的聚合折线**（延迟、成本、以及 4 个评分维度），一屏看清哪个版本整体更优。

> **判读要点**：聚合分是该 run **全部 item 的均值**。某版本若有**空输出/失败**，裁判会打 0，会显著拉低该维度均值——
> 这正是 A/B 要暴露的**稳健性差异**。（示例中 v1 有一条空输出被 `factual/brand-tone` 判 0，导致其质量/调性均值明显低于 v2。）
>
> **⚠️ 定位变更**：绝对分均值区分度低、易被单条异常拉偏，且裁判与生成共用默认模型存在自我偏好——
> 因此**四维绝对分仅作为「按维度定位问题」的参考**；两版本孰优孰劣的**主结论请以 [6.7](#67-pairwise-成对裁判与胜率结论主结论) 的 pairwise 胜率为准**。

### 6.6 代码护栏检查（脚本，零 LLM 成本）

> **定位**：确定性规则拦「硬伤」——空输出、标题超长、五点缺失、违禁词、语言不符、关键词缺失。
> **护栏通过率 ≠ 质量结论**：它回答"输出是否合规可用"，不回答"哪版更好"（后者看 6.7）。

```powershell
# run 名称在 6.2 启动后可从 compare 页或 API 查到（附录 B）
node scripts/prompt-platform/ab-code-checks.mjs --dataset listing-ab-eval `
  --run "AB-标题与五点描述-xxxx A v1" --run "AB-标题与五点描述-xxxx B v2 (production)"
```

写回的分数（重跑幂等覆盖，不会产生重复分数）：

| 分数名                     | 挂载        | 含义                                        |
| ----------------------- | --------- | ----------------------------------------- |
| `code-nonempty`         | trace     | 输出非空（≥20 字符）0/1                           |
| `code-title-length`     | trace     | 标题 ≤200 字符 0/1                            |
| `code-bullet-count`     | trace     | 恰好 5 条要点 0/1                              |
| `code-banned-words`     | trace     | 无违禁词（best seller / #1 / cure / FDA / guarantee / free shipping 等）0/1，命中词在 comment |
| `code-language`         | trace     | 输出语言与需求一致 0/1（EN/DE/FR 停用词比例；JA 假名占比）     |
| `code-keyword-coverage` | trace     | 需求关键词覆盖比例 0–1（比例分，不计入通过率）                 |
| `code-pass-rate`        | run       | 该 run 全部二元检查的通过率                          |

**预期结果**：控制台输出每 run 各项通过率与未通过明细；compare 页每格出现 `code-*` 分数。

### 6.7 Pairwise 成对裁判与胜率结论（主结论）

> **原理**：逐条把 A/B 两版输出**成对**交给裁判模型问"哪个更好"，**双向判定**（互换位置各问一次，
> 两次一致才计胜负，不一致记平）消除位置偏差；空输出一侧自动判负。最终输出
> **wins / losses / ties / n + 双侧符号检验 p 值**——这比"比均值"灵敏得多，是 A/B 的主结论。

**第一步 · 配置裁判模型**（必须与生成模型**不同**，避免"自我偏好"——这正是旧方案不准的原因之一）：

```powershell
$env:JUDGE_BASE_URL = "https://<你的网关>/v1"   # OpenAI 兼容
$env:JUDGE_API_KEY  = "sk-..."
$env:JUDGE_MODEL    = "deepseek-reasoner"        # 与生成用的模型分开
```

> **⚠️ 数据外传提醒**：样本输入、双方输出、评分要点会发送到 `JUDGE_BASE_URL`。
> 请仅使用公司可信网关；脚本**不会**静默回退到其他模型配置，未设置这三个变量会直接报错。

**第二步 · 运行**：

```powershell
node scripts/prompt-platform/ab-pairwise-judge.mjs --dataset listing-ab-eval `
  --run-a "AB-xxx A v1" --run-b "AB-xxx B v2 (production)"
```

脚本会先校验两个 run 的样本集合完全一致（不一致会列出差异并退出——
常见原因是选了数据集扩容前的旧 run，重新发起 A/B 即可）。

**结果判读**：

| 输出                        | 含义                                        |
| ------------------------- | ----------------------------------------- |
| `wins / losses / ties / n` | A 胜 / B 胜 / 平局 / 有效对比数                    |
| 胜率                        | 平局各计 0.5；同时写入 run 级分数 `pairwise-win-rate` |
| `p`（双侧符号检验）              | `p<0.05` 且胜负合计 ≥10 → 差异显著，可下结论            |
| 胜负合计 <10                  | 样本不足，先扩数据集或减少平局，不要下结论                     |

compare 页每格会出现 `pairwise-win` 分数（1 胜 / 0.5 平 / 0 负，💬 内含双向裁判理由）。

### 6.8 黄金集人工校准（CSV 三步）

> **为什么需要**：LLM 裁判的分数是否代表运营眼中的好文案，是**未经验证的假设**。
> 用 30–50 条人工判定校准一次，一致率达标后裁判才可放量使用。**这是整个评估体系可信度的来源。**

**① 导出**（候选顺序已随机化，标注者看不出哪个是 A/B，避免先入为主）：

```powershell
node scripts/prompt-platform/golden-set.mjs export --dataset listing-ab-eval `
  --run-a "AB-xxx A v1" --run-b "AB-xxx B v2 (production)" --out golden.csv
```

**② 运营填写**：Excel 直接打开 `golden.csv`（UTF-8 BOM 不乱码），**只填「人工判定(1/2/平)」列**
（候选1更好填 `1`，候选2更好填 `2`，难分高下填 `平`）；下划线开头的机器列请勿改动；保存时保持 CSV 格式。

**③ 导入并计算一致率**：

```powershell
node scripts/prompt-platform/golden-set.mjs import golden.csv
node scripts/prompt-platform/golden-set.mjs agreement --dataset listing-ab-eval `
  --run-a "AB-xxx A v1" --run-b "AB-xxx B v2 (production)"
```

> 分数经异步管道入库（ingestion → ClickHouse），**import 后约等 1 分钟再跑 agreement**；
> 过早运行会提示"查到人工分 0 条"。

**结果判读**：

- **一致率 ≥80%**（参考 Cohen's kappa ≥0.6）→ 裁判可信，此后同类任务可直接采用 pairwise 结论，人工只需抽检；
- **一致率 <80%** → 输出中列出的**分歧样本**就是改进素材：把它们连同人工判定作为 few-shot 锚点补进
  裁判提示词（`ab-pairwise-judge.mjs` 的 `JUDGE_SYSTEM`），重跑 6.7 与本节直到达标。
- 校准是**定期动作**：数据集大改版、更换裁判模型、业务标准变化时各做一次。

---



## 7. 分数与二次分析

- **评分（Scores）**：侧栏 **评分** 查看所有分数明细；也可
`GET /api/public/v2/scores?name=<scoreName>` 批量导出（含 `value` 与 `comment` 裁判理由）。
- **人工标注（Human Annotation）**：成对偏好标注用 [6.8](#68-黄金集人工校准csv-三步) 的 CSV 流程；
单条输出的绝对分抽检也可用平台原生标注队列，与自动分并存对比。
- **仪表盘（Dashboards）**：可按分数/延迟/成本搭建趋势看板做长期监控。
- **真实业务指标回灌（长期方向）**：Listing 上线后的 CTR/CVR（亚马逊 Manage Your Experiments 或运营回填）
可经 `POST /api/public/scores` 以 `datasetRunId` 挂到对应 run（如 `{"name":"online-ctr","datasetRunId":"<runId>","value":0.042,"dataType":"NUMERIC"}`），
用真实转化数据定期校准离线裁判。该链路是周级的，只做定期校准，不作为日常 A/B 门槛。

---



## 8. 一次完整演练（Checklist）

> 从零到出多维 A/B 报告，照此顺序即可。

1. [ ] `1.2` 启动服务，`1.3` 健康检查全绿（health=200、容器 healthy）。
2. [ ] `2.1` 配好 LLM 连接 + 默认评估模型（保存成功 = 连通）。
3. [ ] `2.2` 灌种子（或 `3.1` 自建模板），确保目标 prompt 有 **≥2 个版本**。
4. [ ] `6.1` 建数据集，`input` 键与 prompt 变量一一对应，加若干条。
5. [ ] `6.2` A/B 评估页选 prompt + 版本 A/B + 数据集 → 启动；worker 日志确认两个 run `completed`。
6. [ ] `6.6` 跑代码护栏检查脚本，确认两版本无空输出/违禁词等硬伤。
7. [ ] `6.7` 配置 `JUDGE_*`（与生成模型不同）→ 跑 pairwise 裁判 → 读 wins/losses/ties/n/p，**得出主结论**。
8. [ ] `6.8` 导出黄金集 CSV → 运营填 30–50 条人工判定 → 导入 → 一致率 ≥80% 则裁判可信。
9. [ ]（可选）`6.3`–`6.5` 预置 `ecom-*` 模板并挂评估器，用四维绝对分定位具体维度问题。

---



## 附录 A · 关键路径


| 用途           | 路径                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------- |
| 分类定义         | `web/src/features/prompt-platform/taxonomy.ts`                                           |
| 中文 i18n      | `web/src/features/prompt-platform/i18n/`                                                 |
| 提示词增强（5.2）   | `web/src/features/prompt-enhancer/`                                                      |
| 最佳实践库（5.5）   | `web/src/features/prompt-collection/`                                                    |
| A/B 启动器（5.4） | `web/src/features/prompt-experiment/`                                                    |
| 页面路由         | `web/src/pages/project/[projectId]/{prompt-enhancer,best-practices,prompt-ab}/index.tsx` |
| 导航注册         | `web/src/components/layouts/routes.tsx`                                                  |
| tRPC 路由注册    | `web/src/server/api/root.ts`                                                             |
| 种子脚本         | `scripts/prompt-platform/seed.mjs`                                                       |
| A/B 评估数据集种子  | `scripts/prompt-platform/seed-listing-ab-eval.mjs`（~40 条分层样本，重建 item 并清理旧 run）          |
| 评估脚本共享库      | `scripts/prompt-platform/lib.mjs`                                                        |
| 代码护栏检查（6.6）  | `scripts/prompt-platform/ab-code-checks.mjs`                                             |
| Pairwise 裁判（6.7） | `scripts/prompt-platform/ab-pairwise-judge.mjs`                                          |
| 黄金集校准（6.8）   | `scripts/prompt-platform/golden-set.mjs`                                                 |
| 容器构建覆盖       | `docker-compose.ppbuild.yml`                                                             |
| 容器环境文件       | `.env.docker`                                                                            |
| 规划/背景文档      | `docs/prompt-platform.md`                                                                |




## 附录 B · 常用 API 速查

```bash
PK=pk-lf-prompt-platform-0001; SK=sk-lf-prompt-platform-0001; BASE=http://localhost:3001
AUTH=(-u "$PK:$SK")

# 列出所有模板（含各自版本号）
curl -s "${AUTH[@]}" "$BASE/api/public/v2/prompts?limit=100"

# 读某模板某版本（名字含斜杠需 URL 编码）
NAME=$(node -e "process.stdout.write(encodeURIComponent('生成/Listing文案/标题与五点描述'))")
curl -s "${AUTH[@]}" "$BASE/api/public/v2/prompts/$NAME?version=2"

# 列数据集 / 某数据集的 run
curl -s "${AUTH[@]}" "$BASE/api/public/v2/datasets?limit=50"
curl -s "${AUTH[@]}" "$BASE/api/public/datasets/listing-ab-eval/runs?limit=20"

# 导出某维度分数（含 value 与裁判理由 comment）
curl -s "${AUTH[@]}" "$BASE/api/public/v2/scores?name=listing-quality&limit=50"

# v2 scores 精确过滤（按 trace / dataset run / 分数 id）
curl -s "${AUTH[@]}" "$BASE/api/public/v2/scores?traceId=<traceId>&limit=50"
curl -s "${AUTH[@]}" "$BASE/api/public/v2/scores?datasetRunId=<runId>&limit=50"

# 手工写一条分数（自定义 id 保证幂等；traceId/datasetRunId 三选一互斥）
curl -s "${AUTH[@]}" -X POST "$BASE/api/public/scores" -H "content-type: application/json" \
  -d '{"id":"my-score_<traceId>","name":"my-score","traceId":"<traceId>","value":1,"dataType":"NUMERIC"}'

# 查某 run 的 item 关联（datasetRunItems 只含 id 关联，样本内容需再查 dataset-items）
RUN=$(node -e "process.stdout.write(encodeURIComponent('AB-xxx A v1'))")
curl -s "${AUTH[@]}" "$BASE/api/public/datasets/listing-ab-eval/runs/$RUN"
curl -s "${AUTH[@]}" "$BASE/api/public/dataset-items?datasetName=listing-ab-eval&limit=100"
```

