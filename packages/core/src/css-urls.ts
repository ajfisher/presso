import { isTokenWhiteSpaceOrComment, tokenize, TokenType, type CSSToken } from '@csstools/css-tokenizer';

export type CssUrlPart = string | { href: string };

interface UrlToken {
  start: number;
  end: number;
  href: string;
}

function cssUrlTokens(value: string, imports = false): UrlToken[] {
  if (!value.includes('(') && (!imports || !value.includes('@'))) return [];
  const tokens = tokenize({ css: value }).filter((token) => !isTokenWhiteSpaceOrComment(token));
  const urls: UrlToken[] = [];
  for (const [index, token] of tokens.entries()) {
    let href;
    let start = token[2];
    let end = token[3];
    if (token[0] === TokenType.URL) {
      href = token[4].value;
    } else if (token[0] === TokenType.Function && token[4].value.toLowerCase() === 'url') {
      const argument = tokens[index + 1];
      const close = tokens[index + 2];
      if (argument?.[0] === TokenType.String && close?.[0] === TokenType.CloseParen) {
        href = argument[4].value;
        end = close[3];
      }
    } else if (imports && token[0] === TokenType.AtKeyword && token[4].value.toLowerCase() === 'import') {
      const argument = tokens[index + 1];
      if (argument?.[0] === TokenType.String) {
        href = argument[4].value;
        start = argument[2];
        end = argument[3];
      }
    }
    // CSS URL parsing trims ASCII whitespace. Unicode spaces can be part of a filename.
    href = href?.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
    if (href) urls.push({ start, end: end + 1, href });
  }
  return urls;
}

export function splitRelativeCssUrls(value: string): CssUrlPart[] | undefined {
  const parts: CssUrlPart[] = [];
  let cursor = 0;
  for (const { start, end, href } of cssUrlTokens(value)) {
    if (/^(?:[a-z][\w+.-]*:|[/#])/i.test(href)) continue;
    parts.push(value.slice(cursor, start), { href });
    cursor = end;
  }
  if (!parts.length) return;
  parts.push(value.slice(cursor));
  return parts;
}

export function rewriteCssUrls(value: string, rewrite: (url: string) => string, imports = false): string {
  let output = '';
  let cursor = 0;
  for (const { start, end, href } of cssUrlTokens(value, imports)) {
    const next = rewrite(href);
    if (next === href) continue;
    const escaped = next.replace(/[\\"]/g, '\\$&').replace(/[\n\r\f]/g, (character) => '\\' + character.charCodeAt(0).toString(16) + ' ');
    output += value.slice(cursor, start) + 'url("' + escaped + '")';
    cursor = end;
  }
  return output + value.slice(cursor);
}

type CssEdit = { start: number; end: number; text: string };

export function rewriteCssSelectors(value: string, ids: Map<string, string>, root?: string): string {
  if (!root && (!value.includes('#') || !ids.size)) return value;
  const tokens = tokenize({ css: value }).filter((token) => !isTokenWhiteSpaceOrComment(token));
  const edits: CssEdit[] = [];
  const skippedBlocks: boolean[] = [];
  let start = 0;
  let depth = 0;
  for (const [index, token] of tokens.entries()) {
    depth = groupedDepth(token, depth);
    if (depth) continue;
    if (token[0] === TokenType.OpenCurly) {
      const prelude = tokens.slice(start, index);
      const first = prelude[0];
      const skip = skippedBlocks.at(-1) ||
        (first?.[0] === TokenType.AtKeyword && /^(?:-\w+-)?keyframes$/i.test(first[4].value)) ||
        (first?.[0] === TokenType.Ident && first[4].value.startsWith('--'));
      if (first && first[0] !== TokenType.AtKeyword && !skip) {
        edits.push(...selectorEdits(prelude, ids, root));
      }
      skippedBlocks.push(skip);
      start = index + 1;
    } else if (token[0] === TokenType.CloseCurly) {
      skippedBlocks.pop();
      start = index + 1;
    } else if (token[0] === TokenType.Semicolon) {
      start = index + 1;
    }
  }
  let output = '';
  let cursor = 0;
  for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
    output += value.slice(cursor, start) + text;
    cursor = end;
  }
  return output + value.slice(cursor);
}

function groupedDepth(token: CSSToken, depth: number): number {
  if ([TokenType.Function, TokenType.OpenParen, TokenType.OpenSquare].includes(token[0])) return depth + 1;
  if ([TokenType.CloseParen, TokenType.CloseSquare].includes(token[0])) return Math.max(0, depth - 1);
  return depth;
}

function selectorEdits(tokens: CSSToken[], ids: Map<string, string>, root?: string): CssEdit[] {
  const edits: CssEdit[] = [];
  let depth = 0;
  let pseudoElement: number | undefined;
  function constrain(last?: CSSToken) {
    if (!root || !last) return;
    // Limit the selector's subject to this drawing without changing its specificity.
    const at = pseudoElement ?? last[3] + 1;
    edits.push({ start: at, end: at, text: `:where(${root}, ${root} *)` });
    pseudoElement = undefined;
  }
  for (const [index, token] of tokens.entries()) {
    const next = tokens[index + 1];
    if (token[0] === TokenType.Hash) {
      const id = ids.get(token[4].value);
      if (id) edits.push({ start: token[2], end: token[3] + 1, text: '#' + id });
    } else if (token[0] === TokenType.Colon && root) {
      const name = next?.[0] === TokenType.Ident ? next[4].value.toLowerCase() : '';
      if (name === 'root') edits.push({ start: token[2], end: next![3] + 1, text: root });
      if (!depth && (next?.[0] === TokenType.Colon || ['before', 'after', 'first-letter', 'first-line'].includes(name))) {
        pseudoElement ??= token[2];
      }
    } else if (token[0] === TokenType.Comma && !depth) {
      constrain(tokens[index - 1]);
    }
    depth = groupedDepth(token, depth);
  }
  constrain(tokens.at(-1));
  return edits;
}
