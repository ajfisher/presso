import { isTokenWhiteSpaceOrComment, tokenize, TokenType } from '@csstools/css-tokenizer';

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

export function rewriteCssIdSelectors(value: string, ids: Map<string, string>): string {
  if (!value.includes('#') || !ids.size) return value;
  const tokens = tokenize({ css: value }).filter((token) => !isTokenWhiteSpaceOrComment(token));
  let start = 0;
  let cursor = 0;
  let output = '';
  for (const [index, token] of tokens.entries()) {
    if (token[0] === TokenType.OpenCurly) {
      const prelude = tokens.slice(start, index);
      if (prelude[0]?.[0] !== TokenType.AtKeyword && !(prelude[0]?.[0] === TokenType.Ident && prelude[0][4].value.startsWith('--'))) {
        for (const selector of prelude) {
          if (selector[0] !== TokenType.Hash) continue;
          const id = ids.get(selector[4].value);
          if (!id) continue;
          output += value.slice(cursor, selector[2]) + '#' + id;
          cursor = selector[3] + 1;
        }
      }
    }
    if (token[0] === TokenType.OpenCurly || token[0] === TokenType.CloseCurly || token[0] === TokenType.Semicolon) start = index + 1;
  }
  return output + value.slice(cursor);
}
