import { isTokenWhiteSpaceOrComment, tokenize, TokenType, type CSSToken } from '@csstools/css-tokenizer';

export type CssUrlPart = string | { href: string };

interface UrlToken {
  start: number;
  end: number;
  href: string;
}

export function cssUrlTokens(value: string, imports = false): UrlToken[] {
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
        isKeyframes(first) ||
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
  return applyCssEdits(value, edits);
}

function applyCssEdits(value: string, edits: CssEdit[]): string {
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

function isKeyframes(token?: CSSToken): boolean {
  return token?.[0] === TokenType.AtKeyword && /^(?:-\w+-)?keyframes$/i.test(token[4].value);
}

export function cssKeyframeNames(value: string): string[] {
  if (!value.includes('@')) return [];
  const tokens = tokenize({ css: value }).filter((token) => !isTokenWhiteSpaceOrComment(token));
  const names: string[] = [];
  for (const [index, token] of tokens.entries()) {
    if (!isKeyframes(token)) continue;
    const name = tokens[index + 1];
    if (name?.[0] === TokenType.Ident || name?.[0] === TokenType.String) names.push(name[4].value);
  }
  return names;
}

const ANIMATION_COMPONENT = new Map([
  ['ease', 'easing'], ['ease-in', 'easing'], ['ease-out', 'easing'], ['ease-in-out', 'easing'],
  ['linear', 'easing'], ['step-start', 'easing'], ['step-end', 'easing'],
  ['normal', 'direction'], ['reverse', 'direction'], ['alternate', 'direction'], ['alternate-reverse', 'direction'],
  ['none', 'fill'], ['forwards', 'fill'], ['backwards', 'fill'], ['both', 'fill'],
  ['running', 'state'], ['paused', 'state'], ['infinite', 'iterations'], ['auto', 'duration']
]);

export function rewriteCssAnimations(value: string, names: Map<string, string>): string {
  if (!names.size) return value;
  const tokens = tokenize({ css: value }).filter((token) => !isTokenWhiteSpaceOrComment(token));
  const edits: CssEdit[] = [];
  let start = 0;
  let depth = 0;
  for (const [index, token] of tokens.entries()) {
    depth = groupedDepth(token, depth);
    if (depth || ![TokenType.OpenCurly, TokenType.CloseCurly, TokenType.Semicolon, TokenType.EOF].includes(token[0])) continue;
    const first = tokens[start];
    const second = tokens[start + 1];
    if (token[0] === TokenType.OpenCurly) {
      if (isKeyframes(first) && (second?.[0] === TokenType.Ident || second?.[0] === TokenType.String)) {
        const mapped = names.get(second[4].value);
        if (mapped) edits.push({ start: second[2], end: second[3] + 1, text: mapped });
      }
    } else if (first?.[0] === TokenType.Ident && second?.[0] === TokenType.Colon) {
      const property = first[4].value.toLowerCase().replace(/^-webkit-/, '');
      if (property === 'animation' || property === 'animation-name') {
        edits.push(...animationEdits(tokens.slice(start + 2, index), names, property === 'animation'));
      }
    }
    start = index + 1;
  }
  return applyCssEdits(value, edits);
}

function animationEdits(tokens: CSSToken[], names: Map<string, string>, shorthand: boolean): CssEdit[] {
  const edits: CssEdit[] = [];
  const components = new Set<string>();
  let depth = 0;
  for (const token of tokens) {
    if (!depth) {
      if (token[0] === TokenType.Comma) components.clear();
      if (shorthand && token[0] === TokenType.Number) components.add('iterations');
      if (shorthand && token[0] === TokenType.Dimension && /^(?:ms|s)$/i.test(token[4].unit)) components.add('duration');
      if (shorthand && token[0] === TokenType.Function && ['cubic-bezier', 'linear', 'steps'].includes(token[4].value.toLowerCase())) {
        components.add('easing');
      }
      if (token[0] === TokenType.Ident || token[0] === TokenType.String) {
        const value = token[4].value;
        const keyword = token[0] === TokenType.Ident ? value.toLowerCase() : '';
        const component = shorthand ? ANIMATION_COMPONENT.get(keyword) : undefined;
        // A keyword is the animation name only after its other shorthand slot has been filled.
        if (component && !components.has(component)) {
          components.add(component);
        } else if (!['none', 'initial', 'inherit', 'unset', 'revert', 'revert-layer'].includes(keyword)) {
          const mapped = names.get(value);
          if (mapped) edits.push({ start: token[2], end: token[3] + 1, text: mapped });
        }
      }
    }
    depth = groupedDepth(token, depth);
  }
  return edits;
}
