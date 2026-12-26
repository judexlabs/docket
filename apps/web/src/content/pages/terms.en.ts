import type { PageContent } from './types.ts';

export const TERMS_EN: PageContent = {
  path: '/terms',
  locale: 'en',
  metaTitle: 'Terms of Service — Docket',
  metaDescription:
    'Terms of service for Docket (docket.judexlabs.com), covering accounts, API keys, CC BY-SA 4.0 licensing, acceptable use, BYOK AI, moderation, and liability.',
  title: 'Terms of Service',
  lead: 'These terms govern your access to and use of Docket at docket.judexlabs.com, its API, remote MCP endpoint, and related CLI/MCP clients.',
  updated: '2026-12-26',
  sections: [
    {
      id: 'operator',
      heading: '1. Operator & Scope',
      paragraphs: [
        'Docket is operated by Judex Labs, an independent developer project (not a registered corporate entity). By signing in, creating an API key, or submitting content to Docket, you agree to these Terms and acknowledge the Docket Privacy Policy at https://judexlabs.com/privacy/docket.',
      ],
    },
    {
      id: 'accounts-keys',
      heading: '2. Accounts & API Keys',
      paragraphs: [
        'Sign-in uses supported OAuth providers or optional configured OIDC SSO. You are responsible for maintaining control over your linked sign-in accounts and any dk_ API keys created under /settings/keys.',
        'Treat API keys like passwords. If you believe a key is compromised, revoke it immediately in /settings/keys and contact support@judexlabs.com.',
      ],
    },
    {
      id: 'content-license',
      heading: '3. User Content & Licensing',
      paragraphs: [
        'You retain ownership of original content you submit, subject to the licenses below:',
        'By submitting original case content, summaries, challenges, kill criteria, comments, or precedent descriptions to Docket, you license those contributions under Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0), and you grant Judex Labs a worldwide, royalty-free license to host, store, index, display, export, and distribute them as part of the service.',
        'You represent that you have the right to post everything you submit and that it does not violate confidentiality obligations or third-party rights.',
      ],
    },
    {
      id: 'third-party-excerpts',
      heading: '4. Third-Party Excerpts',
      paragraphs: [
        'Short attributed excerpts quoted in exhibits remain owned by their respective authors and are excluded from CC BY-SA 4.0. Do not paste full articles or mirror third-party pages. If you believe an excerpt infringes your rights, email support@judexlabs.com.',
      ],
    },
    {
      id: 'acceptable-use',
      heading: '5. Acceptable Use',
      paragraphs: ['When using Docket, you agree not to:'],
      items: [
        'Post spam, illegal or harassing content, personal data, or leaked credentials.',
        'Submit malicious URLs, private/local network targets, SSRF probes, or prompt-injection payloads targeting MCP consumers.',
        'Circumvent rate limits, daily usage budgets, authentication checks, or moderation controls.',
        'Fabricate exhibits, falsify excerpts, or manipulate votes and reputation scores.',
      ],
    },
    {
      id: 'ai-evaluations',
      heading: '6. AI Evaluations',
      paragraphs: [
        'Single-seat evaluations, draft critiques, and 4-seat panel reviews are automated informational outputs. They may contain errors or omissions and do not constitute legal, financial, investment, or professional advice. You remain solely responsible for build and business decisions.',
      ],
    },
    {
      id: 'byok',
      heading: '7. Bring Your Own Key (BYOK)',
      paragraphs: [
        'When you provide your own API key (for OpenAI, Anthropic, Google, or OpenRouter) to run draft critiques, evaluations, or panel reviews, you are solely responsible for compliance with that provider’s terms and any resulting usage charges.',
        'In the web interface, BYOK keys are held only in browser memory or tab-scoped sessionStorage (if enabled) and forwarded per request via headers without being stored in Docket’s database.',
      ],
    },
    {
      id: 'moderation-termination',
      heading: '8. Moderation & Termination',
      paragraphs: [
        'Moderators and admins may hide or restore cases and comments, override exhibit verification status, verify or reject precedents, reopen dismissed cases, or suspend accounts that violate these Terms or the Community Guidelines.',
        'To request account deletion, email privacy@judexlabs.com. Deletion removes your account and associated personal data; contributions already published under CC BY-SA 4.0 may remain in de-identified form.',
      ],
    },
    {
      id: 'disclaimer-liability',
      heading: '9. Service “As Is” & Limitation of Liability',
      paragraphs: [
        'Docket is provided “as is” and “as available,” without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, accuracy, or uninterrupted availability.',
        'To the fullest extent permitted by applicable law, Judex Labs and its contributors will not be liable for any indirect, incidental, consequential, special, or exemplary damages, or loss of data, revenue, or profits arising from your use of Docket or reliance on user submissions or AI outputs.',
      ],
    },
    {
      id: 'changes',
      heading: '10. Changes to These Terms',
      paragraphs: [
        'We may update these Terms from time to time by posting the revised version and updated date on this page. Continued use of Docket after changes take effect constitutes acceptance of the updated Terms.',
      ],
    },
    {
      id: 'contact',
      heading: '11. Contact & Privacy Policy',
      paragraphs: [
        'Support and moderation inquiries: support@judexlabs.com.',
        'Privacy policy: https://judexlabs.com/privacy/docket (privacy requests: privacy@judexlabs.com).',
      ],
    },
  ],
};
