/**
 * Prompt Engineering Platform — i18n 资源
 *
 * 采用客户端 react-i18next（详见 ./index.ts）。命名空间：
 *  - nav            导航项标题与分组标题（key = 英文原文，缺失自动回退英文）
 *  - common         通用文案（语言切换等）
 *  - promptPlatform 本平台新增模块文案（5.2 增强器 / 5.5 沉淀等）
 *
 * 说明：nav 的 key 直接用 routes.tsx 里的英文 title / RouteGroup 值，
 * 渲染处用 t(title, { defaultValue: title })，因此未翻译的项会原样显示英文，
 * 可增量补齐，不会报错或漏项。
 */

export const resources = {
  zh: {
    common: {
      language: "语言",
      "lang.zh": "中文",
      "lang.en": "English",
      switchLanguage: "切换语言",
    },
    nav: {
      // 顶部
      "Go to...": "前往…",
      Organizations: "组织",
      Projects: "项目",
      Home: "首页",
      Dashboards: "仪表盘",
      // 分组标题（RouteGroup 值）
      Observability: "可观测性",
      "Prompt Management": "提示词管理",
      Evaluation: "评估",
      // Observability
      Tracing: "链路追踪",
      Sessions: "会话",
      Users: "用户",
      Monitors: "监控",
      // Prompt Management
      Prompts: "提示词",
      Playground: "调试台",
      // Evaluation
      Scores: "评分",
      Evaluators: "评估器",
      "Human Annotation": "人工标注",
      Datasets: "数据集",
      Experiments: "实验",
      // 次级/设置
      Settings: "设置",
      Support: "支持",
      Upgrade: "升级",
      // 本平台新增（P3/P4 导航项）
      "Prompt Enhancer": "提示词增强",
      "Best Practices": "最佳实践库",
      "Prompt A/B Test": "A/B 评估",
    },
    promptPlatform: {
      title: "提示词工程平台",
      stage: { collect: "收集", analyze: "分析", generate: "生成" },
      enhancer: {
        title: "自动正/负向提示词",
        draft: "草稿提示词",
        positive: "正向（增强）",
        negative: "负向（约束）",
        critique: "改进建议",
        run: "生成",
        saveAsVersion: "存为新版本",
      },
      collection: {
        title: "行业最佳实践沉淀",
        promote: "沉淀为最佳实践",
      },
      abtest: {
        title: "Prompt A/B 评估",
        launch: "启动 A/B 实验",
        seedJudges: "一键预置评审模板",
      },
    },
  },
  en: {
    common: {
      language: "Language",
      "lang.zh": "中文",
      "lang.en": "English",
      switchLanguage: "Switch language",
    },
    nav: {},
    promptPlatform: {
      title: "Prompt Engineering Platform",
      stage: { collect: "Collect", analyze: "Analyze", generate: "Generate" },
      enhancer: {
        title: "Auto Positive / Negative Prompt",
        draft: "Draft prompt",
        positive: "Positive (enhanced)",
        negative: "Negative (constraints)",
        critique: "Suggestions",
        run: "Generate",
        saveAsVersion: "Save as new version",
      },
      collection: {
        title: "Industry Best Practices",
        promote: "Promote to best practices",
      },
      abtest: {
        title: "Prompt A/B Evaluation",
        launch: "Launch A/B experiment",
        seedJudges: "Seed judge templates",
      },
    },
  },
} as const;

export type AppResources = typeof resources;
