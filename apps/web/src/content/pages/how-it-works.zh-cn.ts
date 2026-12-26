import type { PageContent } from './types.ts';

export const HOW_IT_WORKS_ZH: PageContent = {
  path: '/how-it-works',
  locale: 'zh-cn',
  metaTitle: 'Docket 工作原理 — 证据案卷与 Kill Log',
  metaDescription:
    '了解 Docket 的五步证伪流程、核心概念、Case 生命周期状态、评分与质量分层、声誉分规则以及订阅视图。',
  title: 'Docket 工作原理',
  lead: 'Docket 是一个开放的产品与工程想法证据案卷，帮助你在写代码之前先用可核验的证据证伪想法。以下说明严格对应代码中的实际规则。',
  updated: '2026-12-26',
  sections: [
    {
      id: 'five-step-loop',
      heading: '1. 五步证伪流程',
      paragraphs: [
        '每个想法在 Docket 上都被拆解为可证伪的结构化命题，接受外部证据和对抗性评审的检验。',
      ],
      items: [
        '提交 Case：明确目标人群、核心问题、一句话假设与所属分类。',
        '附加 Exhibit：提交公开的 https:// 来源链接与精简出处摘录。服务端会校验可达性、计算 SHA-256 指纹并比对摘录匹配度。',
        '发起 Challenge：提交绑定证据的 EVIDENCE 质询或权重较低的 HYPOTHESIS 质疑，注明风险代码与严重程度（CRITICAL、HIGH 或 MEDIUM）。',
        '圆桌评审（Panel Review）：运行单席位 AI 评审或 4 席位对抗性圆桌评审，结果锚定在证据账本（Evidence Ledger）上。',
        'Precedent 或 Kill Log：关联现实中的上线、转型或关停先例，或将已被证伪的想法归入公开可检索的 Kill Log。',
      ],
    },
    {
      id: 'glossary',
      heading: '2. 核心术语',
      items: [
        'Case：公开案卷，包含标题、一句话摘要、目标人群、分类、可选富文本正文、Exhibit、Challenge、评审记录、Precedent、评论与投票。',
        'Exhibit：带出处的 https:// 证据条目，包含信号类型（USER_COMPLAINT、COMPETITOR_PRICING、SEARCH_TREND、OPEN_ISSUE、FIELD_DATA 或 OTHER）、摘录、SHA-256 快照哈希、校验状态（PENDING、VERIFIED 或 UNVERIFIED）及摘录匹配状态（PENDING、EXACT、PARTIAL、MISMATCH 或 UNCHECKED）。',
        'Challenge（EVIDENCE 与 HYPOTHESIS）：EVIDENCE 质询必须关联至少一条 Exhibit，排序权重高于 HYPOTHESIS 质疑。状态包括 OPEN、ADDRESSED 与 CONFIRMED_FATAL。',
        'Precedent：关联到 Case 的现实先例结果：SHIPPED_ACTIVE、SHIPPED_PIVOTED、SHUTDOWN_CONFIRMED_KILL 或 IN_PROGRESS。版主负责审核状态（PENDING、VERIFIED 或 REJECTED）。',
        'Kill Log：已进入 DISMISSED 状态的公开 Case 视图（?sort=kill_log），记录失败原因与致命否决条件，帮助他人避免重复踩坑。',
      ],
    },
    {
      id: 'panel-roles',
      heading: '3. AI 圆桌席位与证据账本',
      paragraphs: [
        '结构化评审从四个对抗性席位审查 Case，并给出四种结论之一：VIABLE、CHALLENGED、FATAL_KILL 或 NEEDS_EVIDENCE。',
      ],
      items: [
        'INTAKE_TRIAGE：检查命题是否可证伪、痛点是否高频、目标人群能否在两周内触达；若零条已验证 Exhibit，则判定 NEEDS_EVIDENCE。',
        'DISTRIBUTION_RED_TEAM：审查自然获客切入点、平台把关风险以及无付费投放条件下的获客可行性。',
        'MONETIZATION_RED_TEAM：区分使用者与付费决策者，核查免费替代品及真实付费意愿证据。',
        'MOAT_RED_TEAM：评估迁移成本、复制风险，以及大厂或薄封装方案能否轻易瓦解壁垒。',
        '证据账本等级：评审内的每条断言都会标记为 VERIFIED_FACT、COMPUTED、INFERENCE 或 UNSUPPORTED。',
      ],
    },
    {
      id: 'lifecycle',
      heading: '4. Case 生命周期状态',
      paragraphs: ['Case 在六种生命周期状态间流转，均受显式状态机约束：'],
      items: [
        'FILED：新提交的 Case，等待证据校验与初筛。',
        'EXAMINING：审查中。版主或管理员可将 DISMISSED 的 Case 重新打开至 EXAMINING；实质性编辑也可将 VIABLE 退回至 EXAMINING。',
        'VIABLE：仅由自动化评审授予。要求至少有 1 条已验证 Exhibit，且不存在未解决的 CRITICAL 级证据质询或关键否决条件。',
        'CHALLENGED：当存在未解决的 CRITICAL 级证据质询、关键否决条件或 CHALLENGED 评审结论时进入（版主/管理员也可从 FILED 或 EXAMINING 置入）。',
        'DISMISSED：由作者、版主/管理员移入 Kill Log，或在至少有 1 条已验证 Exhibit 支持且评审给出 FATAL_KILL 结论时由系统移入。',
        'PRECEDENT：终态，在关联 SHIPPED_ACTIVE、SHIPPED_PIVOTED 或 SHUTDOWN_CONFIRMED_KILL 先例时由系统设定。',
      ],
    },
    {
      id: 'scoring',
      heading: '5. 排序、维度评分与质量分层',
      paragraphs: [
        'Docket 直接基于已验证证据计算加权得分、时间衰减热度分、四个 0–100 维度分以及质量分层。',
      ],
      items: [
        '加权得分：已验证 Exhibit（每条 +6）、EVIDENCE 质询（每条 +4）、HYPOTHESIS 质疑（每条 +1）、已验证终态 Precedent（每条 +12），加上限制在 [-50, 200] 区间内的投票分。',
        '热度分：采用 log10(max(1, weightedPoints)) 加上以 45,000 秒为尺度的发布时间项；若无已验证 Exhibit，会扣除 1.92 的惩罚值。',
        '维度分：若存在评审结果，evidenceStrength、marketSignal、executionMoat、survivalRisk 取各席位最新评审的均值；否则按 Exhibit、投票、未解决关键质询与先例确定性计算兜底分。',
        '质量分层：UNVERIFIED（无已验证 Exhibit）、EVIDENCED（至少 1 条已验证 Exhibit）、STRESS_TESTED（至少 1 条已验证 Exhibit 且至少 1 次评审或证据质询）、PRECEDENT_BACKED（至少 1 条已验证上线或关停先例）。',
      ],
    },
    {
      id: 'reputation',
      heading: '6. 声誉分规则',
      paragraphs: ['声誉分最低为 0，通过幂等的声誉事件记录更新。自投或自解不会获得分数。'],
      items: [
        'Exhibit 通过验证：+5 分（若后续变为未验证，净分回退至 0）。',
        'EVIDENCE 质询被标记 ADDRESSED：当质询关联了已验证 Exhibit 且由他人解决时，质询者获得 +4 分。',
        '质询被确认为致命（CONFIRMED_FATAL）：质询者获得 +20 分（需非质询者本人及非 Case 作者确认）。',
        '诚实自驳回（Honest Self-Dismiss）：Case 已有实质活动且作者填写不少于 20 个字符的驳回原因时，作者获得 +10 分。',
        '终态 Precedent 通过验证：SHIPPED_ACTIVE、SHIPPED_PIVOTED 或 SHUTDOWN_CONFIRMED_KILL 先例获得 +15 分。',
        '他人投票：来自其他用户的投票对 Case 作者带来的净声誉变动按单个 Case 限制在 -10 到 +50 分之间。',
      ],
    },
    {
      id: 'views',
      heading: '7. 列表视图与订阅',
      paragraphs: ['公开 Case 可按六种视图浏览，也可通过 /feed.xml Atom 订阅源订阅：'],
      items: [
        'hot — 默认视图，按时间衰减热度排序。',
        'top — 综合可行性靠前的 Case。',
        'challenged — 正在接受重大质询的 Case。',
        'kill_log — 已确认驳回并记录致命否决条件的 Case。',
        'precedents — 已有现实先例背书的 Case。',
        'newest — 最新提交的 Case。可使用 /feed.xml?view=<view>&category=<slug> 按视图和分类订阅。',
      ],
    },
  ],
};
