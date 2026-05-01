// recursive-regex.js
// A JavaScript regex engine with support for recursive patterns: (?R) and (?0)
// Equivalent to Python's regex module recursion feature.

'use strict';

const CLASS_PATTERNS = {
  d: c => /[0-9]/.test(c),
  D: c => !/[0-9]/.test(c),
  w: c => /[A-Za-z0-9_]/.test(c),
  W: c => !/[A-Za-z0-9_]/.test(c),
  s: c => /\s/.test(c),
  S: c => !/\s/.test(c),
};

class Parser {
  constructor(pattern) {
    this.pattern = pattern;
    this.pos = 0;
    this.groupIndex = 0;
  }

  peek(offset = 0) { return this.pattern[this.pos + offset]; }
  consume() { return this.pattern[this.pos++]; }
  match(c) { if (this.peek() === c) { this.pos++; return true; } return false; }
  eof() { return this.pos >= this.pattern.length; }

  parse() {
    const ast = this.parseAlternation();
    if (!this.eof()) throw new Error(`Unexpected character '${this.peek()}' at position ${this.pos}`);
    return { ast, groupCount: this.groupIndex };
  }

  parseAlternation() {
    const branches = [this.parseSequence()];
    while (this.match('|')) branches.push(this.parseSequence());
    return branches.length === 1 ? branches[0] : { type: 'alternation', branches };
  }

  parseSequence() {
    const items = [];
    while (!this.eof() && this.peek() !== '|' && this.peek() !== ')') {
      items.push(this.parseQuantified());
    }
    if (items.length === 0) return { type: 'sequence', items: [] };
    if (items.length === 1) return items[0];
    return { type: 'sequence', items };
  }

  parseQuantified() {
    const atom = this.parseAtom();
    return this.parseQuantifier(atom);
  }

  parseQuantifier(atom) {
    let min, max, hasQuant = false;
    if (this.match('*')) { min = 0; max = Infinity; hasQuant = true; }
    else if (this.match('+')) { min = 1; max = Infinity; hasQuant = true; }
    else if (this.match('?')) { min = 0; max = 1; hasQuant = true; }
    else if (this.peek() === '{') {
      const save = this.pos;
      this.pos++;
      let s = '';
      while (!this.eof() && this.peek() !== '}') s += this.consume();
      if (this.peek() !== '}' || !/^\d+(,\d*)?$/.test(s)) {
        // not a valid quantifier, treat { as literal
        this.pos = save;
      } else {
        this.pos++;
        const parts = s.split(',');
        if (parts.length === 1) { min = max = parseInt(parts[0], 10); }
        else { min = parseInt(parts[0], 10); max = parts[1] === '' ? Infinity : parseInt(parts[1], 10); }
        hasQuant = true;
      }
    }
    if (!hasQuant) return atom;
    let lazy = false;
    if (this.match('?')) lazy = true;
    return { type: 'quantifier', min, max, lazy, child: atom };
  }

  parseAtom() {
    if (this.eof()) throw new Error('Unexpected end of pattern');
    const c = this.peek();
    if (c === '.') { this.pos++; return { type: 'dot' }; }
    if (c === '^') { this.pos++; return { type: 'anchor', value: '^' }; }
    if (c === '$') { this.pos++; return { type: 'anchor', value: '$' }; }
    if (c === '[') return this.parseCharClass();
    if (c === '(') return this.parseGroup();
    if (c === '\\') return this.parseEscape();
    if (c === ')' || c === '|' || c === '*' || c === '+' || c === '?') {
      throw new Error(`Unexpected '${c}' at position ${this.pos}`);
    }
    this.pos++;
    return { type: 'literal', value: c };
  }

  parseGroup() {
    this.pos++; // (
    let capturing = true;
    let groupIdx = -1;
    if (this.peek() === '?') {
      this.pos++;
      const next = this.peek();
      if (next === ':') { this.pos++; capturing = false; }
      else if (next === 'R' || next === '0') {
        this.pos++;
        if (!this.match(')')) throw new Error('Expected ) after (?R) or (?0)');
        return { type: 'recurse' };
      } else if (next === '=' || next === '!') {
        const negative = next === '!';
        this.pos++;
        const child = this.parseAlternation();
        if (!this.match(')')) throw new Error('Expected ) closing lookahead');
        return { type: 'lookahead', negative, child };
      } else {
        throw new Error(`Unsupported group syntax (?${next || ''} at position ${this.pos}`);
      }
    }
    if (capturing) {
      this.groupIndex++;
      groupIdx = this.groupIndex;
    }
    const child = this.parseAlternation();
    if (!this.match(')')) throw new Error(`Expected ) at position ${this.pos}`);
    return { type: 'group', capturing, index: groupIdx, child };
  }

  parseCharClass() {
    this.pos++; // [
    let negate = false;
    if (this.match('^')) negate = true;
    const items = [];
    while (!this.eof() && this.peek() !== ']') {
      const from = this.parseClassItem();
      if (this.peek() === '-' && this.peek(1) !== ']' && this.peek(1) !== undefined) {
        this.pos++;
        const to = this.parseClassItem();
        if (from.type !== 'char' || to.type !== 'char') {
          throw new Error('Invalid character range');
        }
        items.push({ type: 'range', from: from.value, to: to.value });
      } else {
        items.push(from);
      }
    }
    if (!this.match(']')) throw new Error('Expected ]');
    return { type: 'charclass', negate, items };
  }

  parseClassItem() {
    if (this.peek() === '\\') {
      this.pos++;
      const c = this.consume();
      if ('dwsDWS'.includes(c)) return { type: 'classescape', value: c };
      if (c === 'n') return { type: 'char', value: '\n' };
      if (c === 't') return { type: 'char', value: '\t' };
      if (c === 'r') return { type: 'char', value: '\r' };
      if (c === '0') return { type: 'char', value: '\0' };
      return { type: 'char', value: c };
    }
    return { type: 'char', value: this.consume() };
  }

  parseEscape() {
    this.pos++; // \
    if (this.eof()) throw new Error('Trailing backslash');
    const c = this.consume();
    if ('dwsDWS'.includes(c)) return { type: 'escape', value: c };
    if (c === 'b' || c === 'B') return { type: 'boundary', negate: c === 'B' };
    if (c === 'n') return { type: 'literal', value: '\n' };
    if (c === 't') return { type: 'literal', value: '\t' };
    if (c === 'r') return { type: 'literal', value: '\r' };
    if (c === '0') return { type: 'literal', value: '\0' };
    if (/[1-9]/.test(c)) return { type: 'backref', index: parseInt(c, 10) };
    return { type: 'literal', value: c };
  }
}

function matchCharClass(node, ch, ctx) {
  const cLower = ctx.icase ? ch.toLowerCase() : ch;
  const cUpper = ctx.icase ? ch.toUpperCase() : ch;
  let matched = false;
  for (const item of node.items) {
    if (item.type === 'char') {
      if (ctx.icase) {
        if (item.value.toLowerCase() === cLower) { matched = true; break; }
      } else {
        if (item.value === ch) { matched = true; break; }
      }
    } else if (item.type === 'range') {
      if (ctx.icase) {
        const fl = item.from.toLowerCase(), tl = item.to.toLowerCase();
        const fu = item.from.toUpperCase(), tu = item.to.toUpperCase();
        if ((cLower >= fl && cLower <= tl) || (cUpper >= fu && cUpper <= tu)) { matched = true; break; }
      } else {
        if (ch >= item.from && ch <= item.to) { matched = true; break; }
      }
    } else if (item.type === 'classescape') {
      if (CLASS_PATTERNS[item.value](ch)) { matched = true; break; }
    }
  }
  return node.negate ? !matched : matched;
}

function* matchNode(node, input, pos, ctx) {
  switch (node.type) {
    case 'literal': {
      if (pos >= input.length) return;
      if (ctx.icase) {
        if (input[pos].toLowerCase() === node.value.toLowerCase()) yield pos + 1;
      } else {
        if (input[pos] === node.value) yield pos + 1;
      }
      return;
    }
    case 'dot':
      if (pos < input.length && (ctx.dotAll || input[pos] !== '\n')) yield pos + 1;
      return;
    case 'anchor':
      if (node.value === '^') {
        if (pos === 0 || (ctx.multiline && input[pos - 1] === '\n')) yield pos;
      } else {
        if (pos === input.length || (ctx.multiline && input[pos] === '\n')) yield pos;
      }
      return;
    case 'charclass':
      if (pos < input.length && matchCharClass(node, input[pos], ctx)) yield pos + 1;
      return;
    case 'escape':
      if (pos < input.length && CLASS_PATTERNS[node.value](input[pos])) yield pos + 1;
      return;
    case 'boundary': {
      const isWord = i => i >= 0 && i < input.length && /[A-Za-z0-9_]/.test(input[i]);
      const before = isWord(pos - 1);
      const after = isWord(pos);
      const boundary = before !== after;
      if (node.negate ? !boundary : boundary) yield pos;
      return;
    }
    case 'backref': {
      const ref = ctx.captures[node.index];
      if (ref === undefined) return;
      if (input.slice(pos, pos + ref.length) === ref) yield pos + ref.length;
      return;
    }
    case 'group': {
      const startPos = pos;
      const saved = node.capturing ? ctx.captures[node.index] : undefined;
      for (const newPos of matchNode(node.child, input, pos, ctx)) {
        if (node.capturing) ctx.captures[node.index] = input.slice(startPos, newPos);
        yield newPos;
      }
      if (node.capturing) ctx.captures[node.index] = saved;
      return;
    }
    case 'alternation':
      for (const branch of node.branches) yield* matchNode(branch, input, pos, ctx);
      return;
    case 'sequence':
      yield* matchSequence(node.items, input, pos, ctx, 0);
      return;
    case 'quantifier':
      yield* matchQuantHelper(node.child, input, pos, 0, node.min, node.max, node.lazy, ctx);
      return;
    case 'lookahead': {
      let found = false;
      for (const _ of matchNode(node.child, input, pos, ctx)) { found = true; break; }
      if (node.negative ? !found : found) yield pos;
      return;
    }
    case 'recurse': {
      if (ctx.recurseDepth >= ctx.maxRecurseDepth) return;
      ctx.recurseDepth++;
      yield* matchNode(ctx.rootAst, input, pos, ctx);
      ctx.recurseDepth--;
      return;
    }
  }
}

function* matchSequence(items, input, pos, ctx, idx) {
  if (idx === items.length) { yield pos; return; }
  for (const newPos of matchNode(items[idx], input, pos, ctx)) {
    yield* matchSequence(items, input, newPos, ctx, idx + 1);
  }
}

function* matchQuantHelper(child, input, pos, count, min, max, lazy, ctx) {
  if (count >= min && lazy) yield pos;
  if (count < max) {
    for (const newPos of matchNode(child, input, pos, ctx)) {
      if (newPos === pos && count >= min) continue;
      yield* matchQuantHelper(child, input, newPos, count + 1, min, max, lazy, ctx);
    }
  }
  if (count >= min && !lazy) yield pos;
}

class RecursiveRegex {
  constructor(pattern, flags = '') {
    this.pattern = pattern;
    this.flags = flags;
    for (const f of flags) {
      if (!'imsg'.includes(f)) throw new Error(`Unsupported flag: ${f}`);
    }
    const parser = new Parser(pattern);
    const result = parser.parse();
    this.ast = result.ast;
    this.groupCount = result.groupCount;
  }

  _makeCtx() {
    return {
      icase: this.flags.includes('i'),
      multiline: this.flags.includes('m'),
      dotAll: this.flags.includes('s'),
      captures: new Array(this.groupCount + 1),
      recurseDepth: 0,
      maxRecurseDepth: 200,
      rootAst: this.ast,
    };
  }

  _findFrom(input, start) {
    for (let s = start; s <= input.length; s++) {
      const ctx = this._makeCtx();
      for (const end of matchNode(this.ast, input, s, ctx)) {
        const captures = ctx.captures.slice(0, this.groupCount + 1);
        captures[0] = input.slice(s, end);
        return { index: s, end, captures };
      }
    }
    return null;
  }

  exec(input) {
    const r = this._findFrom(input, 0);
    if (!r) return null;
    const arr = r.captures;
    arr.index = r.index;
    arr.input = input;
    return arr;
  }

  test(input) { return this._findFrom(input, 0) !== null; }

  match(input) { return this.exec(input); }

  matchAll(input) {
    const results = [];
    let pos = 0;
    while (pos <= input.length) {
      const r = this._findFrom(input, pos);
      if (!r) break;
      const arr = r.captures;
      arr.index = r.index;
      arr.input = input;
      results.push(arr);
      pos = r.end > r.index ? r.end : r.index + 1;
    }
    return results;
  }

  replace(input, replacement) {
    const isFn = typeof replacement === 'function';
    let result = '';
    let pos = 0;
    const global = this.flags.includes('g');
    while (pos <= input.length) {
      const r = this._findFrom(input, pos);
      if (!r) break;
      result += input.slice(pos, r.index);
      if (isFn) {
        result += replacement(r.captures[0], ...r.captures.slice(1), r.index, input);
      } else {
        result += replacement.replace(/\$(\d+|&)/g, (_, k) => {
          if (k === '&') return r.captures[0];
          const i = parseInt(k, 10);
          return r.captures[i] !== undefined ? r.captures[i] : '';
        });
      }
      pos = r.end > r.index ? r.end : r.index + 1;
      if (!global) {
        result += input.slice(pos);
        return result;
      }
    }
    result += input.slice(pos);
    return result;
  }
}

function rregex(pattern, flags) { return new RecursiveRegex(pattern, flags); }

/**
 * Translate extended pattern syntax to a standard (?R) pattern.
 *   #( ... #)  →  recursive capture group  ((?:(?R)|atom)+?)
 * The inner content may end with + or * (applied as the quantifier).
 */
function translatePattern(pattern) {
  let out = '', i = 0;
  while (i < pattern.length) {
    if (pattern.substr(i, 2) === '#(') {
      let depth = 1, j = i + 2;
      while (j < pattern.length && depth > 0) {
        if (pattern[j] === '\\' && j + 1 < pattern.length) { j += 2; continue; }
        if (pattern.substr(j, 2) === '#(') { depth++; j += 2; }
        else if (pattern.substr(j, 2) === '#)') { depth--; if (depth === 0) break; j += 2; }
        else j++;
      }
      const inner = pattern.slice(i + 2, j);
      const qm = inner.match(/^(.*?)([+*])$/);
      if (qm && qm[1].length > 0) {
        out += `((?:(?R)|${qm[1]})${qm[2]}?)`;
      } else {
        out += `((?:(?R)|${inner}))`;
      }
      i = j + 2;
    } else if (pattern[i] === '\\' && i + 1 < pattern.length) {
      out += pattern.substr(i, 2); i += 2;
    } else {
      out += pattern[i]; i++;
    }
  }
  return out;
}

/**
 * Recursively replace all matches of an extended pattern in `input`.
 *   pattern     — may use #( ... #) for recursive capture groups
 *   replacement — may use %1, %2, … to reference captures (each processed recursively)
 * Returns { result: string, translated: string }
 */
function recursiveReplace(input, pattern, replacement) {
  const regexPattern = translatePattern(pattern);
  const re = new RecursiveRegex(regexPattern);
  function process(text, depth) {
    if (depth > 50) return text;
    let result = '', pos = 0;
    while (pos <= text.length) {
      const m = re._findFrom(text, pos);
      if (!m) break;
      result += text.slice(pos, m.index);
      const replaced = replacement.replace(/%(\d+)/g, (_, n) => {
        const cap = m.captures[parseInt(n, 10)] || '';
        return process(cap, depth + 1);
      });
      result += replaced;
      pos = m.end > m.index ? m.end : m.index + 1;
    }
    result += text.slice(pos);
    return result;
  }
  return { result: process(input, 0), translated: regexPattern };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { RecursiveRegex, rregex, translatePattern, recursiveReplace };
}
