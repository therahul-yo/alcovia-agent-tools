import faqs from '../data/faqs.json' with { type: 'json' };
import type { Caller } from './access.ts';

// A small, auditable vocabulary for the supplied FAQ topics.
// Generic words like "session" alone cannot establish intent.
const topics: Record<string, RegExp> = {
  F001: /^what (is|s) (the )?(alcovia|programme)( programme)?$|about alcovia|age group/,
  F017: /reschedul\w*|postpone|(?:move|shift|change).*(?:session|time|booking)|notice period/,
  F018: /refund\w*|money back/,
  F004: /how many minutes.*session|how long.*(?:session|check in)|duration of.*session|session duration|length of.*session|session.*(?:last|minutes|length)/,
  F005: /miss(?:ed|ing)?.*session|no show/,
  F006: /(contact|reach|message|talk to).*coach|coach.*(reply|respond)/,
  F007: /parent reports?|progress reports?|parent.*updates?/,
  F008: /download|install.*app/,
  F009: /workshops?/,
  F010: /mentor change|(?:change|switch|replace|different|new) (?:my |the |a )?mentor(?:$| (?!session|time))/,
  F011: /paus\w*|put.*on hold/,
  F012: /roadmaps?/,
  F013: /track.*progress|progress.*(?:track|log|measur)\w*|milestones?/,
  F014: /payment\w*|pay|upi|instal+ments?/,
  F015: /siblings?|second child/,
  F016: /winter break|holiday break/,
  F019: /privacy|data protection|protect.*data|data.*protected|who can (?:see|access).*data/,
  F020: /retention discount|renewal discount/,
  F021: /sla|escalat\w*/,
  F022: /whatsapp|support hours/,
  F023: /certificat\w*/,
  F024: /university|college applications?/,
};
function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
export function searchFaqs(query: string, role: Caller['role']) {
  const latest = new Map<string, (typeof faqs)[number]>();
  for (const faq of faqs) {
    if (faq.audience !== 'all' && role !== 'coach') continue;
    const old = latest.get(faq.question);
    if (!old || old.updated_at < faq.updated_at) latest.set(faq.question, faq);
  }
  const input = normalize(query);
  const entries = [...latest.values()];
  const exact = entries.find((f) => normalize(f.question) === input);
  const matches = exact
    ? [exact]
    : entries.filter((f) => {
        const topic = topics[f.faq_id];
        return topic && new RegExp('\\b(?:' + topic.source + ')\\b').test(input);
      });
  return matches.map(({ faq_id, question, answer, updated_at }) => ({
    faq_id,
    question,
    answer,
    updated_at,
  }));
}
