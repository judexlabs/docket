import type { PageContent } from './types.ts';

export const GUIDELINES_ZH: PageContent = {
  path: '/guidelines',
  locale: 'zh-cn',
  metaTitle: '社区规范 — Docket',
  metaDescription:
    'Docket 欢迎的内容类型、Exhibit 引用规范、富文本清洗限制、版主处理方式及 CC BY-SA 4.0 贡献许可说明。',
  title: '社区规范',
  lead: '只有当案卷保持诚实、证据指向可核验的公开来源、质疑紧扣事实时，Docket 的证伪机制才有意义。',
  updated: '2026-12-26',
  sections: [
    {
      id: 'what-belongs',
      heading: '1. 欢迎发布的内容',
      items: [
        '具备明确目标人群和可证伪假设的产品、开发者工具或工程想法。',
        '指向公开用户抱怨、竞品定价、搜索趋势、开源 Issue 或实地数据的真实 Exhibit 证据。',
        '有证据支撑、能指明具体失败模式、分发壁垒、免费替代品或商业模型陷阱的质询。',
        '诚实的复盘与 Kill Log 记录，写清想法在构建前或构建后被否决的原因。',
      ],
    },
    {
      id: 'exhibit-rules',
      heading: '2. Exhibit 与引用规范',
      paragraphs: ['Exhibit 链接会自动经过 Docket 的 URL 校验与抓取引擎检查：'],
      items: [
        '仅限 HTTPS：链接必须以 https:// 开头，长度不超过 2,048 字符，禁止内嵌凭据，且不得指向私有、本地或保留 IP 地址段。',
        '最小化署名摘录：仅引用核验命题所需的精简片段（服务端摘录长度上限为 4,000 字符），严禁整页镜像第三方网页。',
        'SHA-256 指纹核验：服务端会抓取源链接、记录 HTTP 状态码与 SHA-256 哈希，并比对摘录匹配度（重 JS 页面可回退至浏览器渲染校验）。',
        '禁止提交私有或机密来源：请仅引用你有权公开指向的网页。',
      ],
    },
    {
      id: 'sanitization',
      heading: '3. 格式与长度限制',
      paragraphs: [
        'Case 正文与评论采用服务端清洗的结构化富文本，仅允许安全节点（段落、标题、列表、引用块、代码块、加粗、斜体、行内代码与安全链接）。最大嵌套深度为 32，节点数上限为 1,000，默认清洗后文本长度上限为 10,000 字符。',
      ],
    },
    {
      id: 'prohibited',
      heading: '4. 禁止内容',
      items: [
        '垃圾信息、推广导流、SEO 作弊，或缺少可核验依据的低质批量生成投稿。',
        '个人隐私数据、人肉信息、泄露凭据、API Key 或雇主/客户机密信息。',
        '骚扰、诽谤、违法内容或滥用系统的操作指引。',
        '恶意链接、SSRF 探测、试图劫持 MCP 客户端的提示词注入载荷，以及绕过限流或每日预算的行为。',
        '伪造 Exhibit、篡改摘录或协同刷票与刷声誉行为。',
      ],
    },
    {
      id: 'moderation',
      heading: '5. 版主处理方式',
      paragraphs: ['版主与管理员通过 /mod 处理审核队列，仅可执行平台实际提供的操作：'],
      items: [
        '核验或覆写 Exhibit 验证状态，并审核待处理 Precedent（标记为 VERIFIED 或 REJECTED）。',
        '隐藏或取消隐藏违反规范的 Case 与评论（被隐藏内容不会出现在公开列表、订阅源和 sitemap 中）。',
        '当出现新证据值得重新审查时，将 DISMISSED 的 Case 重新打开至 EXAMINING。',
        '将 FILED 或 EXAMINING 的 Case 置入 CHALLENGED，将 OPEN 质询标记为 ADDRESSED，或将质询确认为 CONFIRMED_FATAL。',
        '说明：被封禁账号无法登录、创建 API Key 或提交任何写操作。',
      ],
    },
    {
      id: 'licensing',
      heading: '6. 贡献许可',
      paragraphs: [
        '原创社区撰写的 Case 记录、摘要、否决条件、质询理由及规范化归档导出均采用知识共享署名-相同方式共享 4.0 国际许可协议（CC BY-SA 4.0）。',
        'Case 中引用的第三方 Exhibit 摘录不属于 CC BY-SA 4.0 范围，版权仍归原权利人所有。Docket 源代码采用 Apache-2.0；Judex Labs 名称、徽标与品牌资产保留所有权利。',
      ],
    },
  ],
};
