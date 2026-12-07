import { getTranslations } from 'next-intl/server';

import { LOCALE } from '@/i18n/locale';
import { buildSearchPanelAnswer, getSearchPanel, type SearchPanelAnswer } from '@/server/catalogue/search-panel';
import { parseSearchTerm } from '@/server/catalogue/search-query';

// Public route (guardrail 3): the home search panel (S19.4, 04-design § Contract).
// GET /api/buscar?q=<term> answers SearchPanelAnswer. It reads the `q` of the URL and
// nothing else of the request: no header, no cookie, no car (decision 0016). It logs
// nothing itself and sets no cookie; a failed read has already logged one fixed-code
// line (guardrail 5). Never cached and never indexed (ruling 4).

export const dynamic = 'force-dynamic';

/** Every response of this route is built here, so a header added later goes in one place. */
function respond(answer: SearchPanelAnswer | null): Response {
  const headers: Record<string, string> = {
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  };
  return answer === null ? new Response(null, { status: 503, headers }) : Response.json(answer, { headers });
}

export async function GET(request: Request): Promise<Response> {
  const values = new URL(request.url).searchParams.getAll('q');
  const term = parseSearchTerm(values.length === 0 ? undefined : values);
  let answer: SearchPanelAnswer;
  try {
    const data = await getSearchPanel(term);
    const t = await getTranslations({ locale: LOCALE, namespace: 'Home' });
    answer = buildSearchPanelAnswer(t, term, data);
  } catch {
    // Any failure, the messages included, is this route's own 503 with its headers (CR-1).
    return respond(null);
  }
  return respond(answer);
}
