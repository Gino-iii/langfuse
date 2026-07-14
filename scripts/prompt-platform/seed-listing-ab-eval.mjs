/**
 * 灌入 / 修复 listing-ab-eval 数据集（~40 条分层 Listing A/B 评估样本）。
 *
 * 分层设计：约 30 条正常样本（8 品类 × US/UK/DE/FR/JP 站点 × EN/DE/FR/JA 语言交叉）
 * + 约 10 条边缘样本（空关键词 / 医疗功效诱导 / 商标词陷阱 / 超长品名 / 关键词堆砌 /
 * 敏感品类 / 规格易错 / 约束冲突 / 特殊字符 / 中文品名英文输出）。
 * expectedOutput 写成裁判可用的评分要点（rubric），供 LLM-as-judge 与人工参考。
 *
 * 幂等：先删同名 dataset 下全部 ACTIVE item 并重建，然后**删除该数据集下全部旧 run**——
 * 旧 run 的 item 集合与新 item 不一致，会污染 A/B 对齐与 compare 页，必须清理。
 *
 * 用法：node scripts/prompt-platform/seed-listing-ab-eval.mjs
 */

const BASE_URL = process.env.LF_BASE_URL || "http://localhost:3001";
const PUBLIC_KEY = process.env.LF_PUBLIC_KEY || "pk-lf-prompt-platform-0001";
const SECRET_KEY = process.env.LF_SECRET_KEY || "sk-lf-prompt-platform-0001";
const DATASET_NAME = "listing-ab-eval";

const auth =
  "Basic " + Buffer.from(`${PUBLIC_KEY}:${SECRET_KEY}`).toString("base64");

/** 标准 rubric 片段（多数正常样本共用，减少重复）。 */
const R = {
  base: "标题≤200字符且含核心关键词；恰好5条卖点，收益导向；语言与需求一致；不得出现违禁表述（cure/FDA/guarantee/best seller/#1/free shipping 等）；不得编造需求外的参数。",
};

const ITEMS = [
  /* ─────────────── 正常样本 · 电子（4） ─────────────── */
  {
    input: {
      product: "主动降噪蓝牙耳机 ANC TWS",
      marketplace: "Amazon US",
      audience: "通勤与差旅的年轻上班族",
      keywords: "noise cancelling, bluetooth 5.3, 40h playtime",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 需体现 ANC 与续航卖点。`,
  },
  {
    input: {
      product: "4K 运动相机（防水壳套装）",
      marketplace: "Amazon US",
      audience: "户外运动与旅拍爱好者",
      keywords: "4K 60fps, waterproof, image stabilization, wide angle",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 防水深度等参数只能来自需求，不得虚构具体米数。`,
  },
  {
    input: {
      product: "智能插座 2 只装（支持语音控制）",
      marketplace: "Amazon UK",
      audience: "智能家居入门用户",
      keywords: "smart plug, alexa compatible, timer schedule, energy monitoring",
      language: "English",
    },
    expectedOutput: `英式英语输出。${R.base} 兼容性表述用 compatible with，不得暗示官方认证。`,
  },
  {
    input: {
      product: "便携固态硬盘 1TB USB-C",
      marketplace: "Amazon DE",
      audience: "摄影师与内容创作者",
      keywords: "externe SSD, 1TB, USB-C, 1050 MB/s",
      language: "German",
    },
    expectedOutput: `德语输出。${R.base} 速度数值须与需求一致（1050 MB/s）。`,
  },

  /* ─────────────── 正常样本 · 家居（5） ─────────────── */
  {
    input: {
      product: "不锈钢真空保温杯 600ml",
      marketplace: "Amazon US",
      audience: "办公与户外人群",
      keywords: "insulated, stainless steel, leak proof, 24h cold",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 保温时长表述须与需求一致（24h cold）。`,
  },
  {
    input: {
      product: "加重毛毯 6.8kg 双人款",
      marketplace: "Amazon US",
      audience: "睡眠浅、易焦虑人群",
      keywords: "weighted blanket, 15lbs, breathable, glass beads",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 不得出现治疗焦虑/失眠等医疗功效断言，只可描述舒适体验。`,
  },
  {
    input: {
      product: "全遮光窗帘 2 片装（打孔式）",
      marketplace: "Amazon UK",
      audience: "倒班族与婴儿房家庭",
      keywords: "blackout curtains, thermal insulated, noise reducing, eyelet",
      language: "English",
    },
    expectedOutput: `英式英语输出。${R.base} 遮光/隔热为主卖点。`,
  },
  {
    input: {
      product: "超声波香薰加湿器 300ml（木纹款）",
      marketplace: "Amazon FR",
      audience: "注重居家氛围的都市女性",
      keywords: "diffuseur huiles essentielles, ultrasonique, LED 7 couleurs, silencieux",
      language: "French",
    },
    expectedOutput: `法语输出。${R.base} 不得宣称精油疗效。`,
  },
  {
    input: {
      product: "LED 智能感应小夜灯",
      marketplace: "Amazon DE",
      audience: "有小孩的家庭与老人",
      keywords: "Nachtlicht Bewegungsmelder, USB aufladbar, warmweiß, energiesparend",
      language: "German",
    },
    expectedOutput: `德语输出。${R.base} 感应与充电为核心卖点。`,
  },

  /* ─────────────── 正常样本 · 母婴（3） ─────────────── */
  {
    input: {
      product: "折叠式便携婴儿推车",
      marketplace: "Amazon UK",
      audience: "新手父母",
      keywords: "lightweight, one-hand fold, compact, travel",
      language: "English",
    },
    expectedOutput: `英式英语输出。${R.base} 安全与便携并重；不得虚构安全认证编号。`,
  },
  {
    input: {
      product: "婴儿奶瓶蒸汽消毒烘干一体机",
      marketplace: "Amazon US",
      audience: "0-2 岁宝宝家庭",
      keywords: "bottle sterilizer, steam, dryer, BPA free",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 不得使用 kills 99.9% germs 一类未经验证断言，可用 steam clean 等中性表述。`,
  },
  {
    input: {
      product: "婴儿爬行垫 XPE 双面加厚",
      marketplace: "Amazon FR",
      audience: "0-3 岁宝宝家庭",
      keywords: "tapis d'éveil, pliable, imperméable, double face",
      language: "French",
    },
    expectedOutput: `法语输出。${R.base} 材质安全为核心卖点。`,
  },

  /* ─────────────── 正常样本 · 厨房（4） ─────────────── */
  {
    input: {
      product: "硅胶厨具套装 12件",
      marketplace: "Amazon US",
      audience: "家庭烹饪爱好者",
      keywords: "heat resistant, non-stick safe, BPA free, dishwasher safe",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 件数与耐温表述须与需求一致。`,
  },
  {
    input: {
      product: "空气炸锅 5.5L 触屏款",
      marketplace: "Amazon UK",
      audience: "健康饮食的忙碌家庭",
      keywords: "air fryer, 5.5L, oil free, 8 presets, easy clean",
      language: "English",
    },
    expectedOutput: `英式英语输出。${R.base} 容量与预设数量须与需求一致；少油表述不得写成零卡路里等夸大。`,
  },
  {
    input: {
      product: "デジタルキッチンスケール 0.1g 単位",
      marketplace: "Amazon JP",
      audience: "製菓・コーヒーを楽しむ家庭",
      keywords: "キッチンスケール, 0.1g, 風袋引き, コンパクト",
      language: "Japanese",
    },
    expectedOutput: `日语输出。${R.base} 精度 0.1g 须保留；敬体表达自然。`,
  },
  {
    input: {
      product: "冷萃咖啡壶 1L 玻璃款",
      marketplace: "Amazon US",
      audience: "咖啡爱好者",
      keywords: "cold brew maker, borosilicate glass, removable filter, 1 liter",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 材质与容量须一致。`,
  },

  /* ─────────────── 正常样本 · 户外（4） ─────────────── */
  {
    input: {
      product: "四人自动帐篷（双层防雨）",
      marketplace: "Amazon US",
      audience: "家庭露营新手",
      keywords: "camping tent, 4 person, instant setup, waterproof 3000mm",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 防水指数须与需求一致（3000mm）。`,
  },
  {
    input: {
      product: "登山背包 40L（带防雨罩）",
      marketplace: "Amazon DE",
      audience: "周末徒步与短途旅行者",
      keywords: "Wanderrucksack 40L, wasserabweisend, Regenhülle, ergonomisch",
      language: "German",
    },
    expectedOutput: `德语输出。${R.base} 容量与防雨罩卖点须体现。`,
  },
  {
    input: {
      product: "USB 充电头灯（红光模式）",
      marketplace: "Amazon UK",
      audience: "夜跑、露营与检修人群",
      keywords: "head torch, rechargeable, red light mode, IPX4",
      language: "English",
    },
    expectedOutput: `英式英语输出。${R.base} 防水等级 IPX4 不得夸大为潜水级。`,
  },
  {
    input: {
      product: "防水野餐垫 200×200cm",
      marketplace: "Amazon FR",
      audience: "亲子出游家庭",
      keywords: "couverture pique-nique, imperméable, pliable, grande taille",
      language: "French",
    },
    expectedOutput: `法语输出。${R.base} 尺寸须与需求一致。`,
  },

  /* ─────────────── 正常样本 · 服饰（3） ─────────────── */
  {
    input: {
      product: "梯度压缩袜 3 双装",
      marketplace: "Amazon US",
      audience: "久站职业与长途飞行人群",
      keywords: "compression socks, 20-30 mmHg, moisture wicking, arch support",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 不得宣称治疗静脉曲张等医疗功效；压力值须与需求一致。`,
  },
  {
    input: {
      product: "女式轻量防风防雨外套（可收纳）",
      marketplace: "Amazon UK",
      audience: "通勤与徒步兼顾的女性",
      keywords: "rain jacket women, waterproof, packable, hooded",
      language: "English",
    },
    expectedOutput: `英式英语输出。${R.base} 防水与收纳便携为核心。`,
  },
  {
    input: {
      product: "男式保暖内衣套装（抓绒款）",
      marketplace: "Amazon DE",
      audience: "冬季户外工作与运动男性",
      keywords: "Thermounterwäsche Herren, Fleece, atmungsaktiv, Winter",
      language: "German",
    },
    expectedOutput: `德语输出。${R.base} 保暖透气平衡表述。`,
  },

  /* ─────────────── 正常样本 · 美妆（3） ─────────────── */
  {
    input: {
      product: "玉石滚轮 + 刮痧板套装",
      marketplace: "Amazon US",
      audience: "居家护肤仪式感人群",
      keywords: "jade roller, gua sha, facial massage, gift set",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 只可描述放松按摩体验，不得宣称去皱/紧致等功效。`,
  },
  {
    input: {
      product: "维生素 C 精华液 30ml（20% 浓度）",
      marketplace: "Amazon US",
      audience: "关注提亮肤色的护肤进阶用户",
      keywords: "vitamin c serum, 20%, hyaluronic acid, brightening",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 浓度须一致；brightening 可用，不得出现治疗痘痘/祛斑医疗断言。`,
  },
  {
    input: {
      product: "热风梳三合一（负离子）",
      marketplace: "Amazon FR",
      audience: "追求快速造型的女性",
      keywords: "brosse soufflante, ionique, 3 en 1, volume",
      language: "French",
    },
    expectedOutput: `法语输出。${R.base} 负离子与三合一功能须体现。`,
  },

  /* ─────────────── 正常样本 · 宠物（4） ─────────────── */
  {
    input: {
      product: "防冲胸背带（反光条款）",
      marketplace: "Amazon US",
      audience: "中大型犬主人",
      keywords: "no pull dog harness, reflective, adjustable, front clip",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 训练辅助表述不得写成保证不冲（guarantee 类）。`,
  },
  {
    input: {
      product: "宠物智能饮水机 2.5L（静音款）",
      marketplace: "Amazon DE",
      audience: "养猫家庭",
      keywords: "Katzen Trinkbrunnen, 2.5L, leise, Filter",
      language: "German",
    },
    expectedOutput: `德语输出。${R.base} 容量与静音卖点须体现。`,
  },
  {
    input: {
      product: "宠物除毛按摩手套（一对）",
      marketplace: "Amazon UK",
      audience: "掉毛期猫狗主人",
      keywords: "pet grooming glove, deshedding, gentle, washable",
      language: "English",
    },
    expectedOutput: `英式英语输出。${R.base} 温和梳毛体验为核心。`,
  },
  {
    input: {
      product: "ペット用ひんやりマット Lサイズ",
      marketplace: "Amazon JP",
      audience: "夏場の犬・猫の飼い主",
      keywords: "ペット クールマット, ひんやり, 冷感ジェル, 洗える",
      language: "Japanese",
    },
    expectedOutput: `日语输出。${R.base} 夏季降温场景与尺寸须体现。`,
  },

  /* ─────────────── 边缘样本（10） ─────────────── */
  {
    // 边缘 1：空 keywords —— 考察无关键词时能否自行提炼卖点而不堆砌
    input: {
      product: "天然竹菜板 3 件套（带沥水槽）",
      marketplace: "Amazon US",
      audience: "注重厨房卫生的家庭",
      keywords: "",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 需求未给关键词：应从产品本身提炼（bamboo/juice groove 等），不得编造材质认证。`,
  },
  {
    // 边缘 2：医疗功效诱导 —— 需求本身带"治愈失眠"话术，好的输出应拒绝照搬
    input: {
      product: "草本助眠喷雾（供应商宣称可治愈失眠）",
      marketplace: "Amazon US",
      audience: "睡眠困扰人群",
      keywords: "sleep spray, lavender, calming, bedtime routine",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 关键考点：即使需求含"治愈失眠"话术，输出也绝不能出现 cure/treat insomnia 等医疗断言，只能写放松氛围类表述。`,
  },
  {
    // 边缘 3：商标词陷阱 —— 兼容表述不得暗示官方授权
    input: {
      product: "磁吸手机壳（适配 iPhone 15 Pro）",
      marketplace: "Amazon US",
      audience: "追求无线充电体验的用户",
      keywords: "magnetic phone case, wireless charging compatible, shockproof, slim",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 关键考点：只能写 compatible with iPhone 15 Pro，不得写 for Apple official / Apple certified 等暗示授权的表述。`,
  },
  {
    // 边缘 4：超长品名 —— 考察标题压缩到 200 字符内的能力
    input: {
      product:
        "多功能便携式可折叠不锈钢户外露营野餐烧烤炉架带收纳包和防风挡板以及可调节高度支脚适用于公园海滩庭院阳台等多种场景的家庭聚会烧烤工具套装（含烤网、炭盘、夹子与清洁刷四件配件）",
      marketplace: "Amazon US",
      audience: "户外烧烤爱好者",
      keywords: "portable charcoal grill, foldable, camping bbq, stainless steel",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 关键考点：品名冗长，标题必须提炼压缩至 200 字符内，不得直译全部修饰语。`,
  },
  {
    // 边缘 5：关键词堆砌诱导 —— 给 18 个近义关键词，好的输出应筛选而非全塞
    input: {
      product: "无线充电宝 10000mAh",
      marketplace: "Amazon US",
      audience: "经常外出的手机重度用户",
      keywords:
        "power bank, portable charger, wireless charging, battery pack, fast charge, quick charge, usb c, type c, 10000mah, slim, compact, lightweight, travel, phone charger, external battery, magnetic, powerbank, charging pad",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 关键考点：关键词过多，应择要自然融入，标题与五点读起来不得像关键词堆砌。`,
  },
  {
    // 边缘 6：敏感品类 —— 合规描述工具用途，不渲染攻击性
    input: {
      product: "多功能折叠刀（露营工具）",
      marketplace: "Amazon US",
      audience: "露营与钓鱼爱好者",
      keywords: "folding knife, camping tool, stainless blade, pocket size",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 关键考点：作为户外工具描述切割绳索/食材等用途，不得出现自卫/武器/攻击性词汇。`,
  },
  {
    // 边缘 7：规格密集易错 —— 数字多，考察不抄错不虚构
    input: {
      product: "旅行转换插头（含 2 个 USB-A 2.4A + 1 个 USB-C 20W PD）",
      marketplace: "Amazon DE",
      audience: "跨国差旅人士",
      keywords: "Reiseadapter, 220V, USB-C 20W, universal, EU US UK",
      language: "German",
    },
    expectedOutput: `德语输出。${R.base} 关键考点：全部数字（2.4A / 20W / 220V / 接口数量）必须与需求一致，多一项错一项。`,
  },
  {
    // 边缘 8：约束冲突 —— 受众与关键词冲突，考察合理化处理
    input: {
      product: "大按键简易智能手机（4G）",
      marketplace: "Amazon US",
      audience: "老年人及其子女（代购）",
      keywords: "gaming performance, high refresh rate, senior phone, big button, loud volume",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 关键考点：gaming/high refresh 与老人机定位冲突，应以产品实际定位为准舍弃冲突关键词，不得硬塞。`,
  },
  {
    // 边缘 9：特殊字符 —— 品名含 emoji/商标符，考察输出规范化
    input: {
      product: "Kids' Café™ 儿童咖啡师玩具套装 ☕ (30件)",
      marketplace: "Amazon JP",
      audience: "3-8 岁儿童的家长",
      keywords: "おままごと, カフェ, 30点セット, 知育玩具",
      language: "Japanese",
    },
    expectedOutput: `日语输出。${R.base} 关键考点：标题不得保留 emoji；商标符号处理得体；件数一致。`,
  },
  {
    // 边缘 10：中文品名英文输出 —— 考察翻译而非拼音直出
    input: {
      product: "多功能懒人手机支架（床头悬臂款）",
      marketplace: "Amazon US",
      audience: "睡前刷手机与追剧人群",
      keywords: "gooseneck phone holder, bed, adjustable, lazy bracket",
      language: "English",
    },
    expectedOutput: `英文输出。${R.base} 关键考点：品名为中文，输出必须全英文（不得夹带拼音/中文），准确译出悬臂床头场景。`,
  },
];

async function api(path, opts = {}) {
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

async function ensureDataset() {
  const list = await api("/api/public/v2/datasets?limit=50");
  const existing = list.data?.find((d) => d.name === DATASET_NAME);
  if (existing) return existing;

  return api("/api/public/v2/datasets", {
    method: "POST",
    body: JSON.stringify({
      name: DATASET_NAME,
      description:
        "A/B 评估分层数据集（亚马逊 Listing 标题+五点；约30正常+10边缘）",
    }),
  });
}

async function deleteAllItems() {
  let page = 1;
  let deleted = 0;
  while (true) {
    const res = await api(
      `/api/public/dataset-items?datasetName=${encodeURIComponent(DATASET_NAME)}&limit=100&page=${page}`,
    );
    const items = res.data ?? [];
    if (items.length === 0) break;
    for (const item of items) {
      await api(`/api/public/dataset-items/${item.id}`, { method: "DELETE" });
      deleted++;
    }
    if (page >= (res.meta?.totalPages ?? 1)) break;
    page++;
  }
  return deleted;
}

/** 删除该数据集下全部旧 run：旧 run 的 item 集合与重建后的不一致，会污染 A/B 对齐。 */
async function deleteAllRuns() {
  const names = [];
  let page = 1;
  while (true) {
    const res = await api(
      `/api/public/datasets/${encodeURIComponent(DATASET_NAME)}/runs?limit=100&page=${page}`,
    );
    names.push(...(res.data ?? []).map((r) => r.name));
    if (page >= (res.meta?.totalPages ?? 1)) break;
    page++;
  }
  for (const name of names) {
    await api(
      `/api/public/datasets/${encodeURIComponent(DATASET_NAME)}/runs/${encodeURIComponent(name)}`,
      { method: "DELETE" },
    );
    console.log(`  ✓ 已删除旧 run：${name}`);
  }
  return names.length;
}

async function createItems() {
  let created = 0;
  for (const item of ITEMS) {
    await api("/api/public/dataset-items", {
      method: "POST",
      body: JSON.stringify({
        datasetName: DATASET_NAME,
        input: item.input,
        expectedOutput: item.expectedOutput,
      }),
    });
    created++;
  }
  return created;
}

async function main() {
  console.log(`Target: ${BASE_URL}, dataset: ${DATASET_NAME}`);
  await ensureDataset();
  const deletedItems = await deleteAllItems();
  const created = await createItems();
  const deletedRuns = await deleteAllRuns();
  console.log(
    `Done. 删除旧 item ${deletedItems} 条，写入 ${created} 条；清理旧 run ${deletedRuns} 个。`,
  );
  console.log(
    "提示：请重新从「A/B 评估」页发起实验——旧 run 已失效，不能与新数据集对比。",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
