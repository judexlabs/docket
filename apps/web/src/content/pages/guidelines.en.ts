import type { PageContent } from './types.ts';

export const GUIDELINES_EN: PageContent = {
  path: '/guidelines',
  locale: 'en',
  metaTitle: 'Community Guidelines — Docket',
  metaDescription:
    'What belongs on Docket, exhibit citation rules, rich-text sanitization limits, moderation actions, and CC BY-SA 4.0 contribution licensing.',
  title: 'Community Guidelines',
  lead: 'Docket works only when cases are honest, exhibits point to verifiable public sources, and critiques stay anchored in evidence.',
  updated: '2026-12-26',
  sections: [
    {
      id: 'what-belongs',
      heading: '1. What Belongs on Docket',
      items: [
        'Specific product, developer-tool, or engineering ideas stated with a falsifiable hypothesis and concrete target persona.',
        'Real-world evidence exhibits pointing to public user complaints, competitor pricing, search trends, open issues, or field data.',
        'Evidence-backed challenges explaining concrete failure modes, distribution locks, free substitutes, or unit-economics traps.',
        'Honest post-mortems and Kill Log entries documenting why an idea was dismissed before or after building.',
      ],
    },
    {
      id: 'exhibit-rules',
      heading: '2. Exhibit & Citation Rules',
      paragraphs: [
        'Exhibit URLs are checked automatically by Docket’s URL guard and verification workflow:',
      ],
      items: [
        'HTTPS only: URLs must use https://, be at most 2,048 characters, carry no embedded credentials, and must not target private, local, or reserved IP ranges.',
        'Minimal attributed excerpts: Quote only the concise passage needed to verify the claim (server extraction caps stored excerpts at 4,000 characters). Do not mirror full third-party webpages.',
        'SHA-256 verification: Docket fetches the URL, records the HTTP status and SHA-256 hash, and checks excerpt match status against the fetched page (with optional browser rendering fallback for JS-heavy pages).',
        'No private or paywalled secrets: Only submit URLs you have the right to reference publicly.',
      ],
    },
    {
      id: 'sanitization',
      heading: '3. Formatting & Content Limits',
      paragraphs: [
        'Case bodies and comments use structured rich text sanitized server-side. Only safe formatting nodes (paragraphs, headings, lists, blockquotes, code blocks, bold, italic, inline code, and safe links) are accepted. Maximum nesting depth is 32, node count is capped at 1,000, and default sanitized text length is capped at 10,000 characters.',
      ],
    },
    {
      id: 'prohibited',
      heading: '4. Prohibited Content',
      items: [
        'Spam, promotional link stuffing, SEO manipulation, or low-effort generated submissions without verifiable evidence.',
        'Personal data, doxxing, leaked credentials, API keys, or confidential employer/client information.',
        'Harassment, defamation, illegal content, or instructions for abusing systems.',
        'Malicious URLs, SSRF probes, prompt-injection payloads attempting to hijack MCP consumers, or attempts to circumvent rate limits and daily budgets.',
        'Fabricated exhibits, altered excerpts, or coordinated vote/reputation manipulation.',
      ],
    },
    {
      id: 'moderation',
      heading: '5. How Moderation Works',
      paragraphs: [
        'Moderators and admins review queues inside /mod and can take only the actions implemented in the platform:',
      ],
      items: [
        'Verify or override exhibit verification status and review pending precedents (VERIFIED or REJECTED).',
        'Hide or unhide cases and comments that violate guidelines (hidden items are excluded from public listings, feeds, and sitemaps).',
        'Reopen a DISMISSED case back to EXAMINING when new evidence warrants reconsideration.',
        'Move FILED or EXAMINING cases to CHALLENGED, mark OPEN challenges ADDRESSED, or confirm a challenge as CONFIRMED_FATAL.',
        'Note: Suspended accounts are blocked from signing in, creating API keys, and mutating content.',
      ],
    },
    {
      id: 'licensing',
      heading: '6. Contribution Licensing',
      paragraphs: [
        'Original community-authored case records, summaries, kill criteria, challenge rationales, and canonical archive exports are licensed under Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0).',
        'Third-party exhibit excerpts cited inside cases are excluded from CC BY-SA 4.0 and remain owned by their respective authors. Docket’s source code is licensed under Apache-2.0; Judex Labs names, logos, and brand assets remain reserved.',
      ],
    },
  ],
};
