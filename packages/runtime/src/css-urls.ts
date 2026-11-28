import { isTokenWhiteSpaceOrComment, tokenize, TokenType } from '@csstools/css-tokenizer';

export type CssUrlPart = string | { href: string };

export function splitRelativeCssUrls(value: string): CssUrlPart[] | undefined {
  if (!value.includes('(')) return;

  const tokens = tokenize({ css: value }).filter((token) => !isTokenWhiteSpaceOrComment(token));
  const parts: CssUrlPart[] = [];
  let cursor = 0;
  for (const [index, token] of tokens.entries()) {
    let href;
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
    }
    // URL parsing trims ASCII whitespace. Unicode spaces can be part of a filename.
    href = href?.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
    if (!href || /^(?:[a-z][\w+.-]*:|[/#])/i.test(href)) continue;
    parts.push(value.slice(cursor, token[2]), { href });
    cursor = end + 1;
  }
  if (!parts.length) return;
  parts.push(value.slice(cursor));
  return parts;
}
