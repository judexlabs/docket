import type { PageContent } from './types.ts';

export const TERMS_ZH: PageContent = {
  path: '/terms',
  locale: 'zh-cn',
  metaTitle: '服务条款 — Docket',
  metaDescription:
    'Docket（docket.judexlabs.com）服务条款：账号、API Key、CC BY-SA 4.0 内容许可、可接受使用规则、BYOK 责任、版主处理与免责声明。',
  title: '服务条款',
  lead: '本服务条款适用于你对 docket.judexlabs.com 上的 Docket、其 API、远程 MCP 端点及相关 CLI/MCP 客户端的访问与使用。（提示：本简体中文译本仅供参考，具有控制效力的法律文本以英文版 /terms 为准。）',
  updated: '2026-12-26',
  sections: [
    {
      id: 'operator',
      heading: '1. 运营方与适用范围',
      paragraphs: [
        'Docket 由独立开发者项目 Judex Labs 运营（不声明为注册公司实体）。登录、创建 API Key 或向 Docket 提交内容即表示你同意本条款，并确认已阅读位于 https://judexlabs.com/zh-cn/privacy/docket 的 Docket 隐私政策（英文控制文本：https://judexlabs.com/privacy/docket）。',
      ],
    },
    {
      id: 'accounts-keys',
      heading: '2. 账号与 API Key',
      paragraphs: [
        '登录通过受支持的 OAuth 提供商或可选配置的 OIDC SSO 完成。你有责任妥善保管所关联的登录账号以及在 /settings/keys 下创建的 dk_ API Key。',
        '请将 API Key 视为密码保管。如怀疑密钥泄露，请立即前往 /settings/keys 撤销，并联系 support@judexlabs.com。',
      ],
    },
    {
      id: 'content-license',
      heading: '3. 用户内容与授权',
      paragraphs: [
        '你保留所提交原创内容的所有权，但受以下许可条款约束：',
        '向 Docket 提交原创 Case 内容、摘要、质询、否决条件、评论或 Precedent 描述，即表示你同意按知识共享署名-相同方式共享 4.0 国际许可协议（CC BY-SA 4.0）对外授权这些贡献，并授予 Judex Labs 全球性、免版税的许可，以托管、存储、索引、展示、导出与分发这些内容。',
        '你声明自己有权发布所提交的全部内容，且该内容不违反保密义务或侵犯第三方权利。',
      ],
    },
    {
      id: 'third-party-excerpts',
      heading: '4. 第三方摘录',
      paragraphs: [
        'Exhibit 中引用的精简署名摘录版权仍归原权利人所有，不包含在 CC BY-SA 4.0 许可范围内。请勿粘贴全文或镜像第三方网页。若认为某段摘录侵犯了你的权利，请联系 support@judexlabs.com。',
      ],
    },
    {
      id: 'acceptable-use',
      heading: '5. 可接受使用规则',
      paragraphs: ['使用 Docket 时，你同意不得：'],
      items: [
        '发布垃圾信息、违法或骚扰内容、个人隐私数据或泄露凭据。',
        '提交恶意链接、私有或本地网络地址、SSRF 探测，或针对 MCP 客户端的提示词注入载荷。',
        '绕过限流、每日用量预算、鉴权校验或版主管控措施。',
        '伪造 Exhibit、篡改摘录或操纵投票与声誉分。',
      ],
    },
    {
      id: 'ai-evaluations',
      heading: '6. AI 评审说明',
      paragraphs: [
        '单席位评审、草稿审视与 4 席位圆桌评审均为自动化参考信息，可能存在错误或遗漏，不构成法律、财务、投资或专业建议。所有构建与商业决策均由你自行负责。',
      ],
    },
    {
      id: 'byok',
      heading: '7. 自带密钥（BYOK）',
      paragraphs: [
        '当你使用自己的 API 密钥（OpenAI、Anthropic、Google 或 OpenRouter）运行草稿审视、单席位评审或圆桌评审时，你需自行遵守对应服务商的条款并承担由此产生的调用费用。',
        '在 Web 界面中，BYOK 密钥仅保存在浏览器内存或当前标签页的 sessionStorage（勾选记住时），按请求通过请求头透传，不会写入 Docket 数据库。',
      ],
    },
    {
      id: 'moderation-termination',
      heading: '8. 版主处理与终止',
      paragraphs: [
        '版主与管理员可针对违反本条款或《社区规范》的行为隐藏或恢复 Case 与评论、覆写 Exhibit 验证状态、审核或驳回 Precedent、重新打开已驳回的 Case，或封禁账号。',
        '如需申请删除账号，请发送邮件至 privacy@judexlabs.com。删除后将移除账号及相关个人数据；已按 CC BY-SA 4.0 发布的公开贡献可能以去标识化形式保留。',
      ],
    },
    {
      id: 'disclaimer-liability',
      heading: '9. 按“现状”提供与责任限制',
      paragraphs: [
        'Docket 按“现状”与“可用”基础提供，不作任何明示或默示保证，包括适销性、特定用途适用性、准确性或不中断可用性。',
        '在适用法律允许的最大范围内，Judex Labs 及其贡献者不对因你使用 Docket 或依赖用户投稿/AI 输出而导致的任何间接、附带、衍生、特殊或惩罚性损害，以及数据、收入或利润损失承担责任。',
      ],
    },
    {
      id: 'changes',
      heading: '10. 条款变更',
      paragraphs: [
        '我们可能不时修订本条款，并在本页面直接发布修订文本及更新日期。变更生效后继续使用 Docket 即视为接受更新后的条款。',
      ],
    },
    {
      id: 'contact',
      heading: '11. 联系方式与隐私政策',
      paragraphs: [
        '支持与版主申诉邮箱：support@judexlabs.com。',
        '隐私政策：https://judexlabs.com/zh-cn/privacy/docket（隐私与删除请求邮箱：privacy@judexlabs.com）。',
      ],
    },
  ],
};
