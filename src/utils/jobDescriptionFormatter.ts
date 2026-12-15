export interface JobDescriptionSections {
  overview: string | null;
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
}

export interface FormattedJobDescription {
  descriptionPlain: string;
  descriptionSummary: string;
  sections: JobDescriptionSections;
}

const HTML_NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  hellip: '...',
  pound: '£',
  euro: '€',
  copy: '©',
  reg: '®',
  trade: '™',
  rarr: '→',
  larr: '←',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      if (!Number.isNaN(code) && code >= 32 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return ' ';
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      if (!Number.isNaN(code) && code >= 32 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return ' ';
    }
    const mapped = HTML_NAMED_ENTITIES[entity.toLowerCase()];
    return mapped !== undefined ? mapped : full;
  });
}

function extractTextFromStructuredObject(obj: Record<string, unknown>, depth = 0): string {
  if (depth > 4 || !obj || typeof obj !== 'object') return '';

  const priorityKeys = [
    'descriptionPlain',
    'description_plain',
    'description',
    'jobDescription',
    'job_description',
    'fullDescription',
    'body',
    'content',
    'html',
    'text',
    'overview',
    'summary',
    'descriptionSummary',
    'description_summary',
    'snippet',
    'rawSnippet',
  ];

  const parts: string[] = [];

  for (const key of priorityKeys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      parts.push(val.trim());
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      const nested = extractTextFromStructuredObject(val as Record<string, unknown>, depth + 1);
      if (nested) parts.push(nested);
    }
  }

  const listSections: Array<{ keys: string[]; heading: string }> = [
    { keys: ['responsibilities', 'keyDuties', 'duties'], heading: 'Responsibilities' },
    { keys: ['requirements', 'qualifications', 'skills', 'mustHave'], heading: 'Requirements' },
    { keys: ['benefits', 'perks', 'whatWeOffer'], heading: 'Benefits' },
  ];

  const nestedSections =
    obj.sections && typeof obj.sections === 'object' && !Array.isArray(obj.sections)
      ? (obj.sections as Record<string, unknown>)
      : obj;

  for (const sec of listSections) {
    for (const key of sec.keys) {
      const arr = nestedSections[key];
      if (Array.isArray(arr) && arr.length > 0) {
        const lines = arr
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean);
        if (lines.length > 0) {
          parts.push(`${sec.heading}:\n${lines.map((l) => `- ${l}`).join('\n')}`);
          break;
        }
      }
    }
  }

  if (parts.length === 0) {
    for (const val of Object.values(obj)) {
      if (typeof val === 'string' && val.trim().length > 15) {
        parts.push(val.trim());
      } else if (Array.isArray(val)) {
        const items = val
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean);
        if (items.length > 0) parts.push(items.join('\n'));
      }
    }
  }

  return parts.join('\n\n');
}

function unwrapRawDescription(raw: unknown, depth = 0): string {
  if (raw === null || raw === undefined) return '';
  if (depth > 4) return '';

  if (Array.isArray(raw)) {
    return raw
      .map((item) => unwrapRawDescription(item, depth + 1))
      .filter(Boolean)
      .join('\n');
  }

  if (typeof raw === 'object') {
    return extractTextFromStructuredObject(raw as Record<string, unknown>, depth);
  }

  if (typeof raw !== 'string') {
    return String(raw).trim();
  }

  let text = raw.trim();
  if (!text) return '';

  // Detect JSON objects, arrays, or double-encoded JSON strings
  const looksJsonLike =
    (text.startsWith('{') && text.endsWith('}')) ||
    (text.startsWith('[') && text.endsWith(']')) ||
    (text.startsWith('"') && text.endsWith('"'));

  if (looksJsonLike) {
    try {
      const parsed: unknown = JSON.parse(text);
      const unwrapped = unwrapRawDescription(parsed, depth + 1);
      if (unwrapped) return unwrapped;
    } catch {
      // Not valid JSON; continue with string cleanup
    }
  }

  // Convert literal escaped sequences when coming from serialized blobs
  if (/\\n|\\r\\n|\\t|\\"/.test(text)) {
    text = text
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, ' ')
      .replace(/\\"/g, '"')
      .replace(/\\\//g, '/');
  }

  return text.trim();
}

function stripHtmlAndMarkdown(rawText: string): string {
  let text = rawText;

  // Strip comments, scripts, styles, noscript blocks completely
  text = text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ');

  // Convert block/list HTML boundaries to clean newlines & bullet markers before tag removal
  text = text
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|section|article|blockquote|header|footer|h[1-6]|tr)\s*>/gi, '\n\n')
    .replace(/<\s*(h[1-6]|p|div|section|article)\b[^>]*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '\n• ')
    .replace(/<\/\s*li\s*>/gi, '\n')
    .replace(/<\/\s*(ul|ol|table)\s*>/gi, '\n\n')
    .replace(/<\s*t[dh]\b[^>]*>/gi, ' ')
    .replace(/<\/\s*t[dh]\s*>/gi, ' · ');

  // Remove any remaining HTML tags
  text = text.replace(/<[^>]+>/g, ' ');

  // Decode HTML entities (second pass in case entities were doubly encoded like &amp;nbsp;)
  text = decodeHtmlEntities(decodeHtmlEntities(text));

  // Normalize Markdown constructs to crisp readable text
  text = text
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?/g, '').replace(/```/g, ''))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+(.+)$/gm, '\n$1\n')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/^\s*\d+[.)]\s+/gm, '• ');

  // Clean control characters, non-breaking spaces, and excessive blank lines
  text = text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Drop dangling ellipsis markers left by truncated RSS feeds if at the very end without space issues
  text = text.replace(/\s+\[\.\.\.\]$/g, '...').trim();
  return text;
}

type SectionKind = 'overview' | 'responsibilities' | 'requirements' | 'benefits';

function detectSectionHeading(line: string): SectionKind | null {
  const cleaned = line
    .replace(/^[•\-\s]+/, '')
    .replace(/[:\-–—]+$/, '')
    .trim()
    .toLowerCase();

  if (!cleaned || cleaned.length > 64) return null;

  if (
    /^(about the role|role overview|overview|the opportunity|about us|summary|introduction|background|job description|position summary)$/.test(
      cleaned
    )
  ) {
    return 'overview';
  }
  if (
    /^(responsibilities|key responsibilities|what you'?ll do|what you will do|your responsibilities|duties|key duties|the role|day to day|in this role|your impact|deliverables|core duties)$/.test(
      cleaned
    ) ||
    /what you'?ll (be doing|do)|key responsibilities/.test(cleaned)
  ) {
    return 'responsibilities';
  }
  if (
    /^(requirements|key requirements|what we'?re looking for|what you bring|about you|your profile|skills|key skills|skills & experience|qualifications|experience|must have|essentials|required skills|tech stack|technical skills)$/.test(
      cleaned
    ) ||
    /what we'?re looking for|essential skills|requirements & qualifications/.test(cleaned)
  ) {
    return 'requirements';
  }
  if (
    /^(benefits|perks|what we offer|why join us|why join|rewards|package|compensation & benefits|perks & benefits)$/.test(
      cleaned
    ) ||
    /what we offer|benefits & perks/.test(cleaned)
  ) {
    return 'benefits';
  }

  return null;
}

function splitCleanItems(lines: string[], maxItems = 8): string[] {
  const items: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    const clean = rawLine.replace(/^[•\-–—*]+\s*/, '').trim();
    if (clean.length < 4) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(clean);
    if (items.length >= maxItems) break;
  }

  return items;
}

export function parseJobDescriptionSections(plainText: string): JobDescriptionSections {
  const lines = plainText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      overview: null,
      responsibilities: [],
      requirements: [],
      benefits: [],
    };
  }

  let currentSection: SectionKind = 'overview';
  const buckets: Record<SectionKind, string[]> = {
    overview: [],
    responsibilities: [],
    requirements: [],
    benefits: [],
  };

  for (const line of lines) {
    const heading = detectSectionHeading(line);
    if (heading) {
      currentSection = heading;
      continue;
    }

    // Inline "Heading: body text" support
    const colonIdx = line.indexOf(':');
    if (colonIdx > 2 && colonIdx < 40) {
      const prefix = line.slice(0, colonIdx);
      const rest = line.slice(colonIdx + 1).trim();
      const inlineHeading = detectSectionHeading(prefix);
      if (inlineHeading) {
        currentSection = inlineHeading;
        if (rest) buckets[currentSection].push(rest);
        continue;
      }
    }

    buckets[currentSection].push(line);
  }

  const overviewText =
    buckets.overview
      .map((l) => l.replace(/^[•\-*]+\s*/, '').trim())
      .filter(Boolean)
      .join(' ')
      .trim() || null;

  return {
    overview: overviewText ? overviewText.slice(0, 900) : null,
    responsibilities: splitCleanItems(buckets.responsibilities, 8),
    requirements: splitCleanItems(buckets.requirements, 8),
    benefits: splitCleanItems(buckets.benefits, 6),
  };
}

export function buildSummarySnippet(plainText: string, maxLength = 260): string {
  const collapsed = plainText.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  if (collapsed.length <= maxLength) return collapsed;

  const sliced = collapsed.slice(0, maxLength - 1);
  const lastSentenceEnd = Math.max(
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('! '),
    sliced.lastIndexOf('? ')
  );
  if (lastSentenceEnd >= Math.floor(maxLength * 0.45)) {
    return sliced.slice(0, lastSentenceEnd + 1).trim();
  }
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.trim()}…`;
}

export interface JobDescriptionFallbackContext {
  title?: string | null;
  companyName?: string | null;
  location?: string | null;
  salaryRange?: string | null;
  techStack?: string[];
  seniority?: string | null;
  headhuntingAngle?: string | null;
}

export function buildFallbackJobDescription(
  ctx?: JobDescriptionFallbackContext | null
): FormattedJobDescription {
  const title = (ctx?.title || 'Technology Role').trim();
  const company = (ctx?.companyName || '').trim();
  const location = (ctx?.location || '').trim();
  const salary = (ctx?.salaryRange || '').trim();
  const stack = (ctx?.techStack || []).map((s) => s.trim()).filter(Boolean);
  const seniority = (ctx?.seniority || '').trim();
  const angle = (ctx?.headhuntingAngle || '').trim();

  const headerParts = [
    seniority && !title.toLowerCase().includes(seniority.toLowerCase())
      ? `${seniority} ${title}`
      : title,
    company ? `at ${company}` : '',
    location ? `(${location})` : '',
  ].filter(Boolean);

  const overviewSentences = [
    `${headerParts.join(' ')}${salary && !/unverified/i.test(salary) ? ` — compensation guide ${salary}` : ''}.`,
    stack.length > 0 ? `Core environment includes ${stack.slice(0, 6).join(', ')}.` : '',
    angle || '',
  ].filter(Boolean);

  const overview = overviewSentences.join(' ').trim();
  const paragraphs = [overview];
  if (stack.length > 0) {
    paragraphs.push(`Key Stack:\n${stack.slice(0, 8).map((s) => `• ${s}`).join('\n')}`);
  }
  const descriptionPlain = paragraphs.join('\n\n').trim();

  return {
    descriptionPlain,
    descriptionSummary: buildSummarySnippet(overview, 260),
    sections: {
      overview,
      responsibilities: [],
      requirements: stack.slice(0, 8),
      benefits: [],
    },
  };
}

export function normalizeJobDescription(
  raw: unknown,
  fallbackContext?: JobDescriptionFallbackContext | null
): FormattedJobDescription {
  const unwrapped = unwrapRawDescription(raw);
  const descriptionPlain = unwrapped ? stripHtmlAndMarkdown(unwrapped) : '';

  if (!descriptionPlain || descriptionPlain.length < 12) {
    if (fallbackContext && (fallbackContext.title || fallbackContext.companyName)) {
      return buildFallbackJobDescription(fallbackContext);
    }
    return {
      descriptionPlain,
      descriptionSummary: buildSummarySnippet(descriptionPlain, 260),
      sections: {
        overview: descriptionPlain || null,
        responsibilities: [],
        requirements: [],
        benefits: [],
      },
    };
  }

  const sections = parseJobDescriptionSections(descriptionPlain);
  if (!sections.overview) {
    sections.overview = buildSummarySnippet(descriptionPlain, 450);
  }

  return {
    descriptionPlain,
    descriptionSummary: buildSummarySnippet(sections.overview || descriptionPlain, 260),
    sections,
  };
}
