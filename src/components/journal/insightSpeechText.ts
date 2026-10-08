import { insightDetailParagraphs } from './insightDetailSelectors';
import { splitCitations } from './insightRefs';

export function insightSpeechText(insight: { body: string; detailBody?: string }): string {
  return insightDetailParagraphs(insight).map((paragraph) =>
    splitCitations(paragraph).map((segment) => segment.kind === 'text' ? segment.text : '').join('')
      .replace(/\(?\bentr(?:y|ies)\s+\d+(?:\s*(?:,|and|–|-)\s*\d+)*\)?/gi, '')
      .replace(/^\s*```[^\n]*$/gm, '')
      // Tag-like only: `<[^>]*>` also ate ordinary prose comparisons ("a < b > c"), which
      // changes what gets read aloud. A tag name has to start the match.
      .replace(/<\/?[A-Za-z][^>]*>/g, '')
      .replace(/^\s*\[[^\]]+\]:.*$/gm, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s*(?:#{1,6}\s+|>\s*|[-+*]\s+|\d+[.)]\s+)/gm, '')
      .replace(/\[\^?\d+\]/g, '')
      .replace(/[*_`~#|\[\]]/g, '')
  ).join(' ').replace(/\s+/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim();
}

/** Native Android TTS caps utterances; preserve all text across bounded chunks. */
export function speechChunks(text: string, limit: number): string[] {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid speech input limit');
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const space = rest.lastIndexOf(' ', limit);
    const end = space > 0 ? space : limit;
    chunks.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}
