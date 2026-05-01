# RecursiveRegexjs

## Overview
RecursiveRegexjs is a small JavaScript regex engine that supports recursive patterns `(?R)` like Python's `regex` module, with an extended replacement syntax for unwrapping nested structures.

## Quick Start
Open the live demo in your browser:
https://covao.github.io/RecursiveRegexjs/RecursiveRegexjs.html

## Features
- Recursive regex matching with `(?R)` and `(?0)`, equivalent to Python's `regex` module
- Extended replacement syntax: `#( ... #)` marks a recursive capture group, `%1` `%2` are processed recursively
- `recursiveReplace(input, pattern, replacement)` — returns `{ result, translated }`
- Standard regex features: groups, alternation, character classes, quantifiers (greedy and lazy), lookahead, backreferences
- Flags: `i` (case-insensitive), `m` (multiline), `s` (dotall), `g` (global)
- No dependencies, single file, about 13 KB
- Output cross-checked against Python's `regex` module

## Requirements
- A modern web browser (Chrome, Edge, Firefox, or Safari)
- Or Node.js 14+ for use as a library

## Usage
Open `RecursiveRegexjs.html` in any modern browser to try the interactive demo. Click an example button to load a preset, or edit the pattern, replacement, and input fields to see live recursive replacement.

To use the engine in your own code, include `recursive-regex.js`:
```js
const { rregex, recursiveReplace } = require('./recursive-regex.js');

// Standard (?R) matching
rregex('\\((?:[^()]|(?R))*\\)').exec('(a(b(c)d)e)')[0];
// => "(a(b(c)d)e)"

// Extended recursive replacement
recursiveReplace('<ABC><ABC>AAA</ABC></ABC>', '<ABC>#(.+#)</ABC>', 'ABC(%1)').result;
// => "ABC(ABC(AAA))"

recursiveReplace('ABC(ABC(AAA))', 'ABC\\(#(.+#)\\)', '<ABC>%1</ABC>').result;
// => "<ABC><ABC>AAA</ABC></ABC>"
```
