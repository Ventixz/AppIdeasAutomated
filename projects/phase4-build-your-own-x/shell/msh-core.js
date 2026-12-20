'use strict';
/*
 * msh-core.js — a small POSIX-ish shell, implemented from scratch.
 *
 * build-your-own-x: the "Build your own Shell" category. Most tutorials write a
 * read-eval-print loop that shells out to the real OS (fork/exec). That is not
 * portable, not headless-verifiable, and not really "from scratch" — the OS does
 * the interesting part. This core instead implements the shell *language* itself,
 * end to end, with NO process spawning and NO dependency on the host filesystem:
 *
 *   tokenizer  -> words (quote-aware segment lists) and operators
 *   parser     -> an AST of command lists, pipelines, redirections
 *   expander   -> $var / ${var} / $(...) command substitution, ~, quote removal,
 *                 field splitting, and filename globbing (*, ?, [..])
 *   executor   -> runs pipelines over an in-memory Virtual File System with a
 *                 table of ~30 built-in commands, tracking exit status ($?),
 *                 environment, shell variables and cwd.
 *
 * The whole thing is pure, synchronous JavaScript with no imports — so the exact
 * same file runs under Node (CLI/REPL + tests) and in the browser (playground).
 * Nothing here calls eval, new Function, child_process or fs.
 */

/* ============================================================================
 * Virtual File System
 *
 * A tree of nodes. A directory is { type:'dir', children:Map }, a file is
 * { type:'file', content:string }. Paths are POSIX ('/'-separated). The VFS has
 * no notion of the host machine at all; it is seeded in memory.
 * ========================================================================== */

class VFSError extends Error {}

class VFS {
  constructor() {
    this.root = { type: 'dir', children: new Map() };
    this.cwd = '/';
  }

  // Split a path into components, resolving '.', '..' and leading '~' handled by caller.
  _resolve(path) {
    const abs = this.absolute(path);
    const parts = abs.split('/').filter((p) => p.length > 0);
    const stack = [];
    for (const p of parts) {
      if (p === '.') continue;
      if (p === '..') { stack.pop(); continue; }
      stack.push(p);
    }
    return stack;
  }

  // Turn a possibly-relative path into a normalized absolute string.
  absolute(path) {
    if (path === '' || path == null) return this.cwd;
    let abs = path.startsWith('/') ? path : (this.cwd === '/' ? '/' + path : this.cwd + '/' + path);
    const parts = abs.split('/').filter((p) => p.length > 0);
    const stack = [];
    for (const p of parts) {
      if (p === '.') continue;
      if (p === '..') { stack.pop(); continue; }
      stack.push(p);
    }
    return '/' + stack.join('/');
  }

  // Return the node at an absolute-or-relative path, or null if missing.
  node(path) {
    const parts = this._resolve(path);
    let cur = this.root;
    for (const p of parts) {
      if (cur.type !== 'dir') return null;
      if (!cur.children.has(p)) return null;
      cur = cur.children.get(p);
    }
    return cur;
  }

  isDir(path) { const n = this.node(path); return !!n && n.type === 'dir'; }
  isFile(path) { const n = this.node(path); return !!n && n.type === 'file'; }
  exists(path) { return this.node(path) !== null; }

  // Parent node + basename, for create/remove operations.
  _parentOf(path) {
    const parts = this._resolve(path);
    if (parts.length === 0) throw new VFSError('cannot operate on root');
    const name = parts[parts.length - 1];
    let cur = this.root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (cur.type !== 'dir' || !cur.children.has(parts[i])) {
        throw new VFSError('no such directory: /' + parts.slice(0, i + 1).join('/'));
      }
      cur = cur.children.get(parts[i]);
    }
    if (cur.type !== 'dir') throw new VFSError('not a directory');
    return { parent: cur, name };
  }

  readFile(path) {
    const n = this.node(path);
    if (!n) throw new VFSError('no such file: ' + path);
    if (n.type !== 'file') throw new VFSError('is a directory: ' + path);
    return n.content;
  }

  writeFile(path, content) {
    const { parent, name } = this._parentOf(path);
    const existing = parent.children.get(name);
    if (existing && existing.type === 'dir') throw new VFSError('is a directory: ' + path);
    parent.children.set(name, { type: 'file', content: String(content) });
  }

  appendFile(path, content) {
    const n = this.node(path);
    if (n && n.type === 'dir') throw new VFSError('is a directory: ' + path);
    const prev = n && n.type === 'file' ? n.content : '';
    this.writeFile(path, prev + String(content));
  }

  mkdir(path, { parents = false } = {}) {
    if (parents) {
      const parts = this._resolve(path);
      let cur = this.root;
      for (const p of parts) {
        if (!cur.children.has(p)) cur.children.set(p, { type: 'dir', children: new Map() });
        cur = cur.children.get(p);
        if (cur.type !== 'dir') throw new VFSError('not a directory: ' + p);
      }
      return;
    }
    const { parent, name } = this._parentOf(path);
    if (parent.children.has(name)) throw new VFSError('already exists: ' + path);
    parent.children.set(name, { type: 'dir', children: new Map() });
  }

  remove(path, { recursive = false } = {}) {
    const { parent, name } = this._parentOf(path);
    const node = parent.children.get(name);
    if (!node) throw new VFSError('no such file or directory: ' + path);
    if (node.type === 'dir' && node.children.size > 0 && !recursive) {
      throw new VFSError('directory not empty: ' + path);
    }
    parent.children.delete(name);
  }

  rmdir(path) {
    const node = this.node(path);
    if (!node) throw new VFSError('no such file or directory: ' + path);
    if (node.type !== 'dir') throw new VFSError('not a directory: ' + path);
    if (node.children.size > 0) throw new VFSError('directory not empty: ' + path);
    this.remove(path);
  }

  list(path) {
    const n = this.node(path || this.cwd);
    if (!n) throw new VFSError('no such file or directory: ' + path);
    if (n.type === 'file') return [this.basename(path)];
    return [...n.children.keys()].sort();
  }

  basename(path) {
    const parts = this._resolve(path);
    return parts.length ? parts[parts.length - 1] : '/';
  }

  chdir(path) {
    const abs = this.absolute(path);
    const n = this.node(abs);
    if (!n) throw new VFSError('no such file or directory: ' + path);
    if (n.type !== 'dir') throw new VFSError('not a directory: ' + path);
    this.cwd = abs;
  }

  // Seed a VFS from a plain object description: { '/etc/hosts': 'text', '/bin/': {} }
  static seed(spec) {
    const vfs = new VFS();
    for (const [p, val] of Object.entries(spec)) {
      if (p.endsWith('/') || val === null) {
        vfs.mkdir(p.replace(/\/+$/, '') || '/', { parents: true });
      } else {
        const dir = p.slice(0, p.lastIndexOf('/'));
        if (dir) vfs.mkdir(dir, { parents: true });
        vfs.writeFile(p, typeof val === 'string' ? val : String(val));
      }
    }
    return vfs;
  }
}

/* ============================================================================
 * Tokenizer
 *
 * Produces a flat list of tokens. A WORD token carries its *segments* so the
 * expander knows which parts were single-quoted (no expansion), double-quoted
 * (expand, but no splitting/globbing), or bare (expand + split + glob). An OP
 * token is one of the shell operators.
 * ========================================================================== */

const OPERATORS = ['&&', '||', '>>', '2>', ';', '|', '<', '>', '\n'];

class ShellError extends Error {}

function tokenize(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;

  // A word being built, as an array of segments: { text, mode } where mode is
  // 'bare' | 'dq' (double-quoted) | 'sq' (single-quoted). Adjacent segments with
  // different modes still form one word (foo"bar"'baz' is one word).
  let segs = null;
  function pushSeg(text, mode) {
    if (segs === null) segs = [];
    // merge with previous segment if same mode (keeps things tidy)
    const last = segs[segs.length - 1];
    if (last && last.mode === mode) last.text += text;
    else segs.push({ text, mode });
  }
  function flushWord() {
    if (segs !== null) { tokens.push({ type: 'word', segs }); segs = null; }
  }

  function isBlank(c) { return c === ' ' || c === '\t'; }

  while (i < n) {
    const c = src[i];

    if (isBlank(c)) { flushWord(); i++; continue; }

    // Comment: '#' starts a comment only at the start of a word (not mid-word).
    if (c === '#' && segs === null) {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    if (c === '\n') { flushWord(); tokens.push({ type: 'op', value: '\n' }); i++; continue; }

    // $(...) command substitution and ${...} parameter expansion are consumed as
    // single bare units here so that whitespace and operators INSIDE them (e.g.
    // `$(echo a | sort)` or `${X:-a b}`) are preserved rather than tokenized.
    if (c === '$' && src[i + 1] === '(') {
      let depth = 1, j = i + 2;
      while (j < n && depth > 0) {
        if (src[j] === '(') depth++;
        else if (src[j] === ')') depth--;
        if (depth === 0) break;
        j++;
      }
      if (j >= n) throw new ShellError('unterminated command substitution');
      pushSeg(src.slice(i, j + 1), 'bare');
      i = j + 1;
      continue;
    }
    if (c === '$' && src[i + 1] === '{') {
      let j = i + 2;
      while (j < n && src[j] !== '}') j++;
      if (j >= n) throw new ShellError('unterminated ${ } expansion');
      pushSeg(src.slice(i, j + 1), 'bare');
      i = j + 1;
      continue;
    }

    // Operators (only when not inside a quote — quotes handled below).
    let matchedOp = null;
    for (const op of OPERATORS) {
      if (op === '\n') continue;
      if (src.startsWith(op, i)) { matchedOp = op; break; }
    }
    if (matchedOp) {
      flushWord();
      tokens.push({ type: 'op', value: matchedOp });
      i += matchedOp.length;
      continue;
    }

    // Single quotes: everything literal until the next single quote.
    if (c === "'") {
      i++;
      let buf = '';
      while (i < n && src[i] !== "'") { buf += src[i]; i++; }
      if (i >= n) throw new ShellError('unterminated single quote');
      i++; // closing '
      pushSeg(buf, 'sq');
      continue;
    }

    // Double quotes: keep contents, mark as 'dq'. Backslash escapes a few chars.
    if (c === '"') {
      i++;
      let buf = '';
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\' && i + 1 < n && '"\\$`\n'.includes(src[i + 1])) {
          if (src[i + 1] === '\n') { i += 2; continue; } // line continuation
          buf += src[i + 1]; i += 2; continue;
        }
        buf += src[i]; i++;
      }
      if (i >= n) throw new ShellError('unterminated double quote');
      i++; // closing "
      pushSeg(buf, 'dq');
      continue;
    }

    // Backslash escape outside quotes.
    if (c === '\\') {
      if (i + 1 < n) {
        if (src[i + 1] === '\n') { i += 2; continue; } // line continuation
        pushSeg(src[i + 1], 'sq'); // escaped char is literal, no expansion
        i += 2; continue;
      }
      i++; continue;
    }

    // Ordinary bare character.
    pushSeg(c, 'bare');
    i++;
  }
  flushWord();
  tokens.push({ type: 'op', value: 'EOF' });
  return tokens;
}

/* ============================================================================
 * Parser — recursive descent over the token stream.
 *
 *   list      := pipeline ( (';' | '&&' | '||' | '\n') pipeline )*
 *   pipeline  := command ( '|' command )*
 *   command   := ( word | redirection )+
 *
 * Produces: { type:'list', items:[ {op, pipeline} ] }
 *   where op is the operator that *precedes* the pipeline ('first' for the head).
 *   pipeline = { type:'pipeline', commands:[ command ] }
 *   command  = { type:'command', words:[seg-list], redirs:[ {op, target} ] }
 * ========================================================================== */

function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const atEnd = () => peek().type === 'op' && peek().value === 'EOF';

  function skipNewlines() {
    while (peek().type === 'op' && peek().value === '\n') pos++;
  }

  function parseCommand() {
    const words = [];
    const redirs = [];
    while (true) {
      const t = peek();
      if (t.type === 'word') { words.push(t.segs); pos++; continue; }
      if (t.type === 'op' && (t.value === '>' || t.value === '>>' || t.value === '<' || t.value === '2>')) {
        pos++;
        const tgt = peek();
        if (tgt.type !== 'word') throw new ShellError('expected filename after ' + t.value);
        pos++;
        redirs.push({ op: t.value, target: tgt.segs });
        continue;
      }
      break;
    }
    if (words.length === 0 && redirs.length === 0) throw new ShellError('syntax error: empty command');
    return { type: 'command', words, redirs };
  }

  function parsePipeline() {
    const commands = [parseCommand()];
    while (peek().type === 'op' && peek().value === '|') {
      pos++;
      skipNewlines();
      commands.push(parseCommand());
    }
    return { type: 'pipeline', commands };
  }

  function parseList() {
    const items = [];
    skipNewlines();
    if (atEnd()) return { type: 'list', items };
    items.push({ op: 'first', pipeline: parsePipeline() });
    while (true) {
      const t = peek();
      if (t.type === 'op' && (t.value === ';' || t.value === '&&' || t.value === '||' || t.value === '\n')) {
        const op = t.value === '\n' ? ';' : t.value;
        pos++;
        skipNewlines();
        if (atEnd()) break;
        items.push({ op, pipeline: parsePipeline() });
        continue;
      }
      break;
    }
    if (!atEnd()) throw new ShellError('syntax error near: ' + JSON.stringify(peek().value || peek().segs));
    return { type: 'list', items };
  }

  const ast = parseList();
  return ast;
}

/* ============================================================================
 * Glob matching — translate a shell pattern to a matcher (no regex injection:
 * we walk the pattern ourselves). Supports *, ?, and [set] / [!set] / [a-z].
 * ========================================================================== */

function globToMatcher(pattern) {
  // Returns a function(name) -> bool. Implemented as a small backtracking matcher.
  function matchFrom(pi, si, name) {
    while (pi < pattern.length) {
      const pc = pattern[pi];
      if (pc === '*') {
        // Collapse consecutive stars.
        while (pattern[pi] === '*') pi++;
        if (pi === pattern.length) return true;
        for (let k = si; k <= name.length; k++) {
          if (matchFrom(pi, k, name)) return true;
        }
        return false;
      } else if (pc === '?') {
        if (si >= name.length) return false;
        pi++; si++;
      } else if (pc === '[') {
        if (si >= name.length) return false;
        let j = pi + 1;
        let negate = false;
        if (pattern[j] === '!' || pattern[j] === '^') { negate = true; j++; }
        const set = [];
        // a leading ']' is a literal
        if (pattern[j] === ']') { set.push({ lo: ']', hi: ']' }); j++; }
        while (j < pattern.length && pattern[j] !== ']') {
          if (pattern[j + 1] === '-' && pattern[j + 2] && pattern[j + 2] !== ']') {
            set.push({ lo: pattern[j], hi: pattern[j + 2] }); j += 3;
          } else {
            set.push({ lo: pattern[j], hi: pattern[j] }); j++;
          }
        }
        if (j >= pattern.length) return false; // unterminated class: no match
        const ch = name[si];
        let inSet = false;
        for (const { lo, hi } of set) { if (ch >= lo && ch <= hi) { inSet = true; break; } }
        if (inSet === negate) return false;
        pi = j + 1; si++;
      } else {
        if (name[si] !== pc) return false;
        pi++; si++;
      }
    }
    return si === name.length;
  }
  return (name) => matchFrom(0, 0, name);
}

function hasGlobChars(s) { return /[*?[]/.test(s); }

/* ============================================================================
 * The Shell: environment, variables, expansion and execution.
 * ========================================================================== */

class Shell {
  constructor({ vfs = new VFS(), env = {} } = {}) {
    this.vfs = vfs;
    this.env = Object.assign({ HOME: '/home/user', PWD: vfs.cwd, PS1: '$ ' }, env);
    this.vars = {};          // shell (non-exported) variables
    this.status = 0;         // $?
    this.history = [];
    this.maxSubstDepth = 25; // guard against runaway command substitution
    this._substDepth = 0;
  }

  getVar(name) {
    if (name === '?') return String(this.status);
    if (name === '$') return '1'; // pid placeholder
    if (name === '#') return '0';
    if (Object.prototype.hasOwnProperty.call(this.vars, name)) return this.vars[name];
    if (Object.prototype.hasOwnProperty.call(this.env, name)) return this.env[name];
    return '';
  }

  // Run a full source string; returns { stdout, stderr, code }.
  run(src, { input = '' } = {}) {
    let tokens, ast;
    try {
      tokens = tokenize(src);
      ast = parse(tokens);
    } catch (e) {
      this.status = 2;
      return { stdout: '', stderr: 'msh: ' + e.message + '\n', code: 2 };
    }
    if (src.trim().length) this.history.push(src.trim());
    const out = [], err = [];
    for (const item of ast.items) {
      if (item.op === '&&' && this.status !== 0) continue;
      if (item.op === '||' && this.status === 0) continue;
      const r = this._execPipeline(item.pipeline, input);
      out.push(r.stdout); err.push(r.stderr);
      this.status = r.code;
    }
    return { stdout: out.join(''), stderr: err.join(''), code: this.status };
  }

  _execPipeline(pipeline, pipelineInput) {
    let data = pipelineInput || '';
    let stderr = '';
    let code = 0;
    for (let idx = 0; idx < pipeline.commands.length; idx++) {
      const cmd = pipeline.commands[idx];
      const r = this._execCommand(cmd, data);
      data = r.stdout;
      stderr += r.stderr;
      code = r.code;
    }
    return { stdout: data, stderr, code };
  }

  // Expand the words of a command into { assignments, argv, redirs }.
  _execCommand(cmd, stdin) {
    // 1) Expand each word into zero or more fields.
    let fields = [];
    const rawWords = cmd.words;
    // Detect leading NAME=VALUE assignments.
    const assignments = [];
    let started = false;
    for (const segs of rawWords) {
      const simple = this._simpleAssignmentName(segs);
      if (!started && simple) {
        assignments.push(simple);
        continue;
      }
      started = true;
      const produced = this._expandWord(segs);
      fields = fields.concat(produced);
    }

    // 2) Redirections.
    const redirs = [];
    for (const r of cmd.redirs) {
      const t = this._expandWord(r.target);
      if (t.length !== 1) return this._fail('ambiguous redirect');
      redirs.push({ op: r.op, target: t[0] });
    }

    // Pure-assignment command (VAR=1 with no argv): set shell/env vars, no exec.
    if (fields.length === 0) {
      for (const a of assignments) this.vars[a.name] = a.value;
      return { stdout: '', stderr: '', code: 0 };
    }

    // Assignments that prefix a command apply to the environment of that command
    // only; for our builtins we temporarily set them in env.
    const saved = {};
    for (const a of assignments) {
      saved[a.name] = Object.prototype.hasOwnProperty.call(this.env, a.name) ? this.env[a.name] : undefined;
      this.env[a.name] = a.value;
    }

    const argv = fields;
    const name = argv[0];

    // Read redirected stdin if present.
    let effectiveStdin = stdin;
    const inRedir = redirs.find((r) => r.op === '<');
    if (inRedir) {
      try { effectiveStdin = this.vfs.readFile(inRedir.target); }
      catch (e) { return this._restoreAndFail(saved, assignments, 'msh: ' + e.message); }
    }

    let result;
    const builtin = BUILTINS[name];
    if (builtin) {
      try {
        result = builtin(this, argv.slice(1), effectiveStdin);
      } catch (e) {
        result = { stdout: '', stderr: 'msh: ' + name + ': ' + e.message + '\n', code: 1 };
      }
    } else {
      result = { stdout: '', stderr: 'msh: command not found: ' + name + '\n', code: 127 };
    }

    // Restore env after prefixed assignments.
    for (const a of assignments) {
      if (saved[a.name] === undefined) delete this.env[a.name];
      else this.env[a.name] = saved[a.name];
    }

    // Apply output redirections.
    const outRedir = redirs.filter((r) => r.op === '>' || r.op === '>>');
    if (outRedir.length) {
      for (const r of outRedir) {
        try {
          if (r.op === '>') this.vfs.writeFile(r.target, result.stdout);
          else this.vfs.appendFile(r.target, result.stdout);
        } catch (e) {
          return { stdout: '', stderr: 'msh: ' + e.message + '\n', code: 1 };
        }
      }
      result = { stdout: '', stderr: result.stderr, code: result.code };
    }
    const errRedir = redirs.find((r) => r.op === '2>');
    if (errRedir) {
      try { this.vfs.writeFile(errRedir.target, result.stderr); result = { ...result, stderr: '' }; }
      catch (e) { return { stdout: result.stdout, stderr: 'msh: ' + e.message + '\n', code: 1 }; }
    }
    return result;
  }

  _restoreAndFail(saved, assignments, msg) {
    for (const a of assignments) {
      if (saved[a.name] === undefined) delete this.env[a.name];
      else this.env[a.name] = saved[a.name];
    }
    return { stdout: '', stderr: msg + '\n', code: 1 };
  }
  _fail(msg) { return { stdout: '', stderr: 'msh: ' + msg + '\n', code: 1 }; }

  // Is this word a bare NAME=VALUE assignment (name all bare, '=' bare)?
  _simpleAssignmentName(segs) {
    // Reconstruct and find '=' in a bare segment at a valid name boundary.
    // Only treat as assignment if name chars + '=' are all in bare/dq (not sq-forced-value ok).
    let text = '';
    for (const s of segs) text += s.text;
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(text);
    if (!m) return null;
    // Ensure the '=' isn't inside a quote in a way we must respect: we still need
    // to expand the value part. Re-expand the value as a double-quoted-ish string.
    const value = this._expandAssignmentValue(segs, m[1].length + 1);
    return { name: m[1], value };
  }

  _expandAssignmentValue(segs, skip) {
    // Join segments after `skip` raw chars, expanding like a double-quoted string
    // (no field splitting, no globbing).
    // First, drop the first `skip` characters across segments.
    const parts = [];
    let dropped = 0;
    for (const s of segs) {
      if (dropped >= skip) { parts.push(s); continue; }
      if (dropped + s.text.length <= skip) { dropped += s.text.length; continue; }
      const cut = skip - dropped;
      parts.push({ text: s.text.slice(cut), mode: s.mode });
      dropped = skip;
    }
    let out = '';
    for (const s of parts) {
      if (s.mode === 'sq') out += s.text;
      else out += this._expandDollars(s.text, s.mode === 'dq');
    }
    return out;
  }

  // Expand one word's segments into an array of fields.
  _expandWord(segs) {
    // Build a string with markers for where unquoted-expanded content can be
    // field-split. We track, per output char, whether it is "splittable".
    let str = '';
    const splittable = []; // boolean per char
    let anyGlobBare = false;

    const addChars = (text, canSplit, canGlob) => {
      for (const ch of text) { str += ch; splittable.push(canSplit); }
      if (canGlob && hasGlobChars(text)) anyGlobBare = true;
    };

    for (const s of segs) {
      if (s.mode === 'sq') {
        addChars(s.text, false, false);
      } else if (s.mode === 'dq') {
        const expanded = this._expandDollars(s.text, true);
        addChars(expanded, false, false);
      } else { // bare
        // Expand $, then glob-mark literal chars; expanded $var content is splittable.
        const pieces = this._expandDollarsPieces(s.text);
        for (const piece of pieces) {
          // piece: { text, fromVar }
          if (piece.fromVar) addChars(piece.text, true, false);
          else addChars(piece.text, false, true);
        }
      }
    }

    // Field splitting on IFS (default: space/tab/newline) across splittable chars.
    const IFS = Object.prototype.hasOwnProperty.call(this.vars, 'IFS')
      ? this.vars.IFS : (this.env.IFS !== undefined ? this.env.IFS : ' \t\n');
    let fields = [];
    if (IFS.length === 0) {
      fields = [str];
    } else {
      let cur = '';
      let hasField = false;
      for (let k = 0; k < str.length; k++) {
        const ch = str[k];
        if (splittable[k] && IFS.includes(ch)) {
          if (cur.length) { fields.push(cur); cur = ''; hasField = false; }
          // skip leading separators (don't create empty fields)
        } else { cur += ch; hasField = true; }
      }
      if (hasField || cur.length) fields.push(cur);
    }

    // If the word was effectively empty (e.g. an empty var with nothing else),
    // and it came from a quoted empty, we keep one empty field. But bare empty
    // expansions produce nothing.
    if (fields.length === 0) {
      // keep an empty field only if some segment was quoted (quotes preserve it)
      const hadQuoted = segs.some((s) => s.mode !== 'bare');
      if (hadQuoted) fields = [''];
      else return [];
    }

    // Globbing: only on fields that contained bare glob chars.
    if (anyGlobBare) {
      const out = [];
      for (const f of fields) {
        if (hasGlobChars(f)) {
          const matches = this._glob(f);
          if (matches.length) out.push(...matches);
          else out.push(f); // no match: pattern is used literally (bash default)
        } else out.push(f);
      }
      return out;
    }
    return fields;
  }

  // Expand $var / ${var} / $(...) / ~ in a string; return a plain string.
  _expandDollars(text, inDouble) {
    const pieces = this._expandDollarsPieces(text, inDouble);
    return pieces.map((p) => p.text).join('');
  }

  // Lower-level: return pieces tagged with whether they came from a variable/subst
  // (so bare expansion can decide splitting). Also handles leading ~.
  _expandDollarsPieces(text, inDouble = false) {
    const pieces = [];
    let i = 0;
    // Tilde at the very start -> HOME (only when not in double quotes and either
    // the whole thing is ~ or ~/...).
    if (!inDouble && text[0] === '~' && (text.length === 1 || text[1] === '/')) {
      pieces.push({ text: this.env.HOME || '/', fromVar: false });
      i = 1;
    }
    let lit = '';
    const flushLit = () => { if (lit.length) { pieces.push({ text: lit, fromVar: false }); lit = ''; } };

    while (i < text.length) {
      const c = text[i];
      if (c === '$') {
        // $(...) command substitution
        if (text[i + 1] === '(') {
          flushLit();
          let depth = 1, j = i + 2, body = '';
          while (j < text.length && depth > 0) {
            if (text[j] === '(') depth++;
            else if (text[j] === ')') { depth--; if (depth === 0) break; }
            if (depth > 0) body += text[j];
            j++;
          }
          const val = this._commandSubst(body);
          pieces.push({ text: val, fromVar: true });
          i = j + 1;
          continue;
        }
        // ${NAME}
        if (text[i + 1] === '{') {
          let j = i + 2, name = '';
          while (j < text.length && text[j] !== '}') { name += text[j]; j++; }
          flushLit();
          pieces.push({ text: this._expandBraceVar(name), fromVar: true });
          i = j + 1;
          continue;
        }
        // $NAME or special $? $$ $#
        let j = i + 1;
        if ('?$#'.includes(text[j])) {
          flushLit();
          pieces.push({ text: this.getVar(text[j]), fromVar: true });
          i = j + 1; continue;
        }
        let name = '';
        while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) { name += text[j]; j++; }
        if (name.length === 0) { lit += '$'; i++; continue; }
        flushLit();
        pieces.push({ text: this.getVar(name), fromVar: true });
        i = j;
        continue;
      }
      lit += c; i++;
    }
    flushLit();
    return pieces;
  }

  // ${NAME}, ${NAME:-default}, ${NAME:+alt}, ${#NAME}
  _expandBraceVar(expr) {
    if (expr.startsWith('#')) {
      return String(this.getVar(expr.slice(1)).length);
    }
    let m = /^([A-Za-z_?$#][A-Za-z0-9_]*):-(.*)$/s.exec(expr);
    if (m) { const v = this.getVar(m[1]); return v !== '' ? v : m[2]; }
    m = /^([A-Za-z_?$#][A-Za-z0-9_]*):\+(.*)$/s.exec(expr);
    if (m) { const v = this.getVar(m[1]); return v !== '' ? m[2] : ''; }
    m = /^([A-Za-z_?$#][A-Za-z0-9_]*)$/.exec(expr);
    if (m) return this.getVar(m[1]);
    return this.getVar(expr);
  }

  _commandSubst(body) {
    if (this._substDepth >= this.maxSubstDepth) {
      return '';
    }
    this._substDepth++;
    // Use a child-ish run that shares VFS/env/vars but captures output.
    const r = this.run(body);
    this._substDepth--;
    // Strip trailing newlines (POSIX behaviour).
    return r.stdout.replace(/\n+$/, '');
  }

  _glob(pattern) {
    // Only handle a pattern relative to cwd or an absolute/relative dir prefix.
    const slash = pattern.lastIndexOf('/');
    let dir, pat, prefix;
    if (slash === -1) { dir = this.vfs.cwd; pat = pattern; prefix = ''; }
    else { prefix = pattern.slice(0, slash + 1); pat = pattern.slice(slash + 1); dir = this.vfs.absolute(prefix); }
    let names;
    try { names = this.vfs.list(dir); } catch { return []; }
    const match = globToMatcher(pat);
    const out = [];
    for (const name of names) {
      if (name.startsWith('.') && !pat.startsWith('.')) continue; // hidden files need explicit dot
      if (match(name)) out.push(prefix + name);
    }
    return out.sort();
  }
}

/* ============================================================================
 * Built-in commands. Each is (shell, args, stdin) -> { stdout, stderr, code }.
 * ========================================================================== */

function ok(stdout = '') { return { stdout, stderr: '', code: 0 }; }
function fail(msg, code = 1) { return { stdout: '', stderr: msg + '\n', code }; }

const BUILTINS = {
  echo(sh, args) {
    let newline = true;
    let i = 0;
    if (args[0] === '-n') { newline = false; i = 1; }
    const s = args.slice(i).join(' ');
    return ok(s + (newline ? '\n' : ''));
  },

  printf(sh, args) {
    if (!args.length) return ok('');
    const fmt = args[0];
    const rest = args.slice(1);
    // Interpret backslash escapes in the format string.
    const esc = (s) => s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '\r').replace(/\\\\/g, '\\');
    let ai = 0;
    const once = () => esc(fmt).replace(/%[sd%]/g, (m) => {
      if (m === '%%') return '%';
      const v = rest[ai++];
      if (m === '%d') return String(parseInt(v, 10) || 0);
      return v === undefined ? '' : v;
    });
    // If there are more args than the format consumes, the format is reused.
    const specs = (fmt.match(/%[sd]/g) || []).length;
    let out = '';
    if (specs === 0 || rest.length === 0) out = once();
    else { while (ai < rest.length) out += once(); }
    return ok(out);
  },

  pwd(sh) { return ok(sh.vfs.cwd + '\n'); },

  cd(sh, args) {
    const target = args[0] === undefined || args[0] === '' ? (sh.env.HOME || '/')
      : args[0] === '-' ? (sh.env.OLDPWD || sh.vfs.cwd) : args[0];
    const prev = sh.vfs.cwd;
    try { sh.vfs.chdir(target); }
    catch (e) { return fail('cd: ' + e.message); }
    sh.env.OLDPWD = prev;
    sh.env.PWD = sh.vfs.cwd;
    return ok();
  },

  ls(sh, args) {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const paths = args.filter((a) => !a.startsWith('-'));
    const showAll = flags.includes('a');
    const long = flags.includes('l');
    const targets = paths.length ? paths : [sh.vfs.cwd];
    const chunks = [];
    for (const p of targets) {
      const node = sh.vfs.node(p);
      if (!node) return fail('ls: cannot access ' + p + ': No such file or directory', 2);
      let names;
      if (node.type === 'file') names = [p];
      else {
        names = sh.vfs.list(p);
        if (!showAll) names = names.filter((nm) => !nm.startsWith('.'));
      }
      if (targets.length > 1) chunks.push(p + ':');
      if (long) {
        const lines = names.map((nm) => {
          const child = node.type === 'dir' ? node.children.get(nm) : node;
          const isdir = child && child.type === 'dir';
          const size = child && child.type === 'file' ? child.content.length : 0;
          return (isdir ? 'd' : '-') + 'rw-r--r-- ' + String(size).padStart(6) + ' ' + nm;
        });
        chunks.push(lines.join('\n'));
      } else {
        chunks.push(names.join('\n'));
      }
    }
    let out = chunks.filter((c) => c.length).join('\n');
    if (out.length) out += '\n';
    return ok(out);
  },

  cat(sh, args, stdin) {
    if (args.length === 0) return ok(stdin);
    let out = '';
    for (const p of args) {
      if (p === '-') { out += stdin; continue; }
      try { out += sh.vfs.readFile(p); }
      catch (e) { return fail('cat: ' + e.message); }
    }
    return ok(out);
  },

  mkdir(sh, args) {
    const parents = args.includes('-p');
    const paths = args.filter((a) => !a.startsWith('-'));
    if (!paths.length) return fail('mkdir: missing operand');
    for (const p of paths) {
      try { sh.vfs.mkdir(p, { parents }); }
      catch (e) { return fail('mkdir: ' + e.message); }
    }
    return ok();
  },

  rmdir(sh, args) {
    if (!args.length) return fail('rmdir: missing operand');
    for (const p of args) {
      try { sh.vfs.rmdir(p); } catch (e) { return fail('rmdir: ' + e.message); }
    }
    return ok();
  },

  rm(sh, args) {
    const recursive = args.some((a) => /^-\w*r/.test(a)) || args.includes('-rf') || args.includes('-fr');
    const force = args.some((a) => /^-\w*f/.test(a));
    const paths = args.filter((a) => !a.startsWith('-'));
    if (!paths.length && !force) return fail('rm: missing operand');
    for (const p of paths) {
      try { sh.vfs.remove(p, { recursive }); }
      catch (e) { if (!force) return fail('rm: ' + e.message); }
    }
    return ok();
  },

  touch(sh, args) {
    for (const p of args) {
      if (!sh.vfs.exists(p)) {
        try { sh.vfs.writeFile(p, ''); } catch (e) { return fail('touch: ' + e.message); }
      }
    }
    return ok();
  },

  cp(sh, args) {
    const paths = args.filter((a) => !a.startsWith('-'));
    if (paths.length < 2) return fail('cp: missing destination');
    const dest = paths.pop();
    const destIsDir = sh.vfs.isDir(dest);
    for (const src of paths) {
      let content;
      try { content = sh.vfs.readFile(src); } catch (e) { return fail('cp: ' + e.message); }
      const target = destIsDir ? (dest.replace(/\/$/, '') + '/' + sh.vfs.basename(src)) : dest;
      try { sh.vfs.writeFile(target, content); } catch (e) { return fail('cp: ' + e.message); }
    }
    return ok();
  },

  mv(sh, args) {
    const paths = args.filter((a) => !a.startsWith('-'));
    if (paths.length < 2) return fail('mv: missing destination');
    const dest = paths.pop();
    const destIsDir = sh.vfs.isDir(dest);
    for (const src of paths) {
      const node = sh.vfs.node(src);
      if (!node) return fail('mv: cannot stat ' + src);
      const target = destIsDir ? (dest.replace(/\/$/, '') + '/' + sh.vfs.basename(src)) : dest;
      try {
        if (node.type === 'file') sh.vfs.writeFile(target, node.content);
        else {
          sh.vfs.mkdir(target, { parents: true });
          const tgtNode = sh.vfs.node(target);
          for (const [k, v] of node.children) tgtNode.children.set(k, v);
        }
        sh.vfs.remove(src, { recursive: true });
      } catch (e) { return fail('mv: ' + e.message); }
    }
    return ok();
  },

  export(sh, args) {
    if (!args.length) {
      const lines = Object.keys(sh.env).sort().map((k) => 'export ' + k + '=' + sh.env[k]);
      return ok(lines.join('\n') + (lines.length ? '\n' : ''));
    }
    for (const a of args) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(a);
      if (m) sh.env[m[1]] = m[2];
      else if (Object.prototype.hasOwnProperty.call(sh.vars, a)) { sh.env[a] = sh.vars[a]; delete sh.vars[a]; }
    }
    return ok();
  },

  unset(sh, args) {
    for (const a of args) { delete sh.env[a]; delete sh.vars[a]; }
    return ok();
  },

  env(sh) {
    const lines = Object.keys(sh.env).sort().map((k) => k + '=' + sh.env[k]);
    return ok(lines.join('\n') + (lines.length ? '\n' : ''));
  },

  set(sh) {
    const all = Object.assign({}, sh.env, sh.vars);
    const lines = Object.keys(all).sort().map((k) => k + '=' + all[k]);
    return ok(lines.join('\n') + (lines.length ? '\n' : ''));
  },

  'true'() { return { stdout: '', stderr: '', code: 0 }; },
  'false'() { return { stdout: '', stderr: '', code: 1 }; },

  'test': testBuiltin,
  '[': function (sh, args) {
    if (args[args.length - 1] !== ']') return fail('[: missing closing ]', 2);
    return testBuiltin(sh, args.slice(0, -1));
  },

  grep(sh, args, stdin) {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const rest = args.filter((a) => !a.startsWith('-'));
    const invert = flags.includes('v');
    const ignoreCase = flags.includes('i');
    const count = flags.includes('c');
    const numbers = flags.includes('n');
    if (!rest.length) return fail('grep: missing pattern', 2);
    const pattern = rest[0];
    const files = rest.slice(1);
    let re;
    try { re = new RegExp(pattern, ignoreCase ? 'i' : ''); }
    catch (e) { return fail('grep: invalid pattern: ' + e.message, 2); }
    const sources = files.length
      ? files.map((f) => { try { return { name: f, text: sh.vfs.readFile(f) }; } catch { return { name: f, text: null }; } })
      : [{ name: null, text: stdin }];
    const outLines = [];
    let matched = 0;
    let anyErr = false;
    for (const src of sources) {
      if (src.text === null) { anyErr = true; continue; }
      const lines = src.text.split('\n');
      // drop trailing empty from a final newline
      if (lines.length && lines[lines.length - 1] === '') lines.pop();
      lines.forEach((line, idx) => {
        const hit = re.test(line);
        if (hit !== invert) {
          matched++;
          let out = line;
          if (numbers) out = (idx + 1) + ':' + out;
          if (files.length > 1) out = src.name + ':' + out;
          outLines.push(out);
        }
      });
    }
    if (count) return { stdout: matched + '\n', stderr: '', code: matched ? 0 : 1 };
    const body = outLines.join('\n') + (outLines.length ? '\n' : '');
    return { stdout: body, stderr: anyErr ? 'grep: some files could not be read\n' : '', code: matched ? 0 : 1 };
  },

  wc(sh, args, stdin) {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const files = args.filter((a) => !a.startsWith('-'));
    const only = { l: flags.includes('l'), w: flags.includes('w'), c: flags.includes('c') };
    const showAll = !only.l && !only.w && !only.c;
    function counts(text) {
      const lines = (text.match(/\n/g) || []).length;
      const words = (text.trim().match(/\S+/g) || []).length;
      const chars = text.length;
      return { lines, words, chars };
    }
    const fmt = (c, name) => {
      const parts = [];
      if (showAll || only.l) parts.push(String(c.lines).padStart(7));
      if (showAll || only.w) parts.push(String(c.words).padStart(7));
      if (showAll || only.c) parts.push(String(c.chars).padStart(7));
      return parts.join(' ') + (name ? ' ' + name : '');
    };
    if (!files.length) return ok(fmt(counts(stdin), '') + '\n');
    const out = [];
    const total = { lines: 0, words: 0, chars: 0 };
    for (const f of files) {
      let text; try { text = sh.vfs.readFile(f); } catch (e) { return fail('wc: ' + e.message); }
      const c = counts(text);
      total.lines += c.lines; total.words += c.words; total.chars += c.chars;
      out.push(fmt(c, f));
    }
    if (files.length > 1) out.push(fmt(total, 'total'));
    return ok(out.join('\n') + '\n');
  },

  head(sh, args, stdin) {
    let n = 10;
    const rest = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-n') { n = parseInt(args[++i], 10); }
      else if (/^-\d+$/.test(args[i])) { n = parseInt(args[i].slice(1), 10); }
      else rest.push(args[i]);
    }
    const text = rest.length ? safeRead(sh, rest[0]) : stdin;
    if (text === null) return fail('head: cannot open ' + rest[0]);
    const lines = text.split('\n');
    const trailingNL = text.endsWith('\n');
    if (trailingNL) lines.pop();
    const picked = lines.slice(0, n);
    return ok(picked.join('\n') + (picked.length ? '\n' : ''));
  },

  tail(sh, args, stdin) {
    let n = 10;
    const rest = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-n') { n = parseInt(args[++i], 10); }
      else if (/^-\d+$/.test(args[i])) { n = parseInt(args[i].slice(1), 10); }
      else rest.push(args[i]);
    }
    const text = rest.length ? safeRead(sh, rest[0]) : stdin;
    if (text === null) return fail('tail: cannot open ' + rest[0]);
    const lines = text.split('\n');
    if (text.endsWith('\n')) lines.pop();
    const picked = lines.slice(Math.max(0, lines.length - n));
    return ok(picked.join('\n') + (picked.length ? '\n' : ''));
  },

  sort(sh, args, stdin) {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const files = args.filter((a) => !a.startsWith('-'));
    let text = files.length ? files.map((f) => safeRead(sh, f) || '').join('') : stdin;
    const lines = text.split('\n');
    if (text.endsWith('\n')) lines.pop();
    let sorted;
    if (flags.includes('n')) sorted = lines.slice().sort((a, b) => parseFloat(a) - parseFloat(b));
    else sorted = lines.slice().sort();
    if (flags.includes('r')) sorted.reverse();
    if (flags.includes('u')) sorted = sorted.filter((l, i) => i === 0 || l !== sorted[i - 1]);
    return ok(sorted.join('\n') + (sorted.length ? '\n' : ''));
  },

  uniq(sh, args, stdin) {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const files = args.filter((a) => !a.startsWith('-'));
    const text = files.length ? (safeRead(sh, files[0]) || '') : stdin;
    const lines = text.split('\n');
    if (text.endsWith('\n')) lines.pop();
    const out = [];
    const counts = [];
    for (const line of lines) {
      if (out.length && out[out.length - 1] === line) counts[counts.length - 1]++;
      else { out.push(line); counts.push(1); }
    }
    let result;
    if (flags.includes('c')) result = out.map((l, i) => String(counts[i]).padStart(7) + ' ' + l);
    else if (flags.includes('d')) result = out.filter((l, i) => counts[i] > 1);
    else result = out;
    return ok(result.join('\n') + (result.length ? '\n' : ''));
  },

  tr(sh, args, stdin) {
    const sets = args.filter((a) => !a.startsWith('-'));
    const del = args.includes('-d');
    if (del && sets.length >= 1) {
      const chars = new Set(expandTrSet(sets[0]));
      return ok([...stdin].filter((c) => !chars.has(c)).join(''));
    }
    if (sets.length < 2) return fail('tr: missing operand');
    const from = expandTrSet(sets[0]);
    const to = expandTrSet(sets[1]);
    const map = {};
    for (let i = 0; i < from.length; i++) map[from[i]] = to[Math.min(i, to.length - 1)];
    return ok([...stdin].map((c) => (c in map ? map[c] : c)).join(''));
  },

  rev(sh, args, stdin) {
    const text = args.length ? (safeRead(sh, args[0]) || '') : stdin;
    const lines = text.split('\n');
    const trailing = text.endsWith('\n');
    if (trailing) lines.pop();
    return ok(lines.map((l) => [...l].reverse().join('')).join('\n') + (lines.length ? '\n' : ''));
  },

  seq(sh, args) {
    let start = 1, step = 1, end;
    const nums = args.map(Number);
    if (nums.length === 1) end = nums[0];
    else if (nums.length === 2) { start = nums[0]; end = nums[1]; }
    else if (nums.length >= 3) { start = nums[0]; step = nums[1]; end = nums[2]; }
    else return fail('seq: missing operand');
    const out = [];
    if (step === 0) return fail('seq: step cannot be zero');
    if (step > 0) for (let x = start; x <= end + 1e-9; x += step) out.push(trimNum(x));
    else for (let x = start; x >= end - 1e-9; x += step) out.push(trimNum(x));
    return ok(out.join('\n') + (out.length ? '\n' : ''));
  },

  yes(sh, args) {
    const msg = args.length ? args.join(' ') : 'y';
    // bounded to avoid infinite output in this environment
    return ok((msg + '\n').repeat(10));
  },

  history(sh) {
    const out = sh.history.map((h, i) => String(i + 1).padStart(4) + '  ' + h);
    return ok(out.join('\n') + (out.length ? '\n' : ''));
  },

  clear() { return ok('\u001b[2J\u001b[H'); },

  help(sh) {
    const names = Object.keys(BUILTINS).filter((n) => n !== '[').sort();
    return ok('msh built-ins:\n  ' + names.join('  ') + '\n');
  },

  expr(sh, args) {
    // tiny integer arithmetic: expr A op B  (+ - * / %), and length STR
    if (args[0] === 'length') return ok(String((args[1] || '').length) + '\n');
    if (args.length === 3) {
      const a = parseInt(args[0], 10), b = parseInt(args[2], 10);
      let r;
      switch (args[1]) {
        case '+': r = a + b; break;
        case '-': r = a - b; break;
        case '*': r = a * b; break;
        case '/': if (b === 0) return fail('expr: division by zero', 2); r = Math.trunc(a / b); break;
        case '%': if (b === 0) return fail('expr: division by zero', 2); r = a % b; break;
        default: return fail('expr: unknown operator ' + args[1], 2);
      }
      return { stdout: r + '\n', stderr: '', code: r === 0 ? 1 : 0 };
    }
    return fail('expr: syntax error', 2);
  },

  basename(sh, args) {
    if (!args.length) return fail('basename: missing operand');
    let b = args[0].replace(/\/+$/, '');
    b = b.slice(b.lastIndexOf('/') + 1);
    if (args[1] && b.endsWith(args[1]) && b !== args[1]) b = b.slice(0, -args[1].length);
    return ok(b + '\n');
  },

  dirname(sh, args) {
    if (!args.length) return fail('dirname: missing operand');
    let p = args[0].replace(/\/+$/, '');
    const idx = p.lastIndexOf('/');
    if (idx === -1) return ok('.\n');
    if (idx === 0) return ok('/\n');
    return ok(p.slice(0, idx) + '\n');
  },
};

function safeRead(sh, path) { try { return sh.vfs.readFile(path); } catch { return null; } }

function expandTrSet(set) {
  // Expand a range like a-z into characters.
  const out = [];
  for (let i = 0; i < set.length; i++) {
    if (set[i + 1] === '-' && set[i + 2]) {
      for (let c = set.charCodeAt(i); c <= set.charCodeAt(i + 2); c++) out.push(String.fromCharCode(c));
      i += 2;
    } else out.push(set[i]);
  }
  return out;
}

function trimNum(x) {
  const r = Math.round(x * 1e9) / 1e9;
  return String(r);
}

function testBuiltin(sh, args) {
  // Supports: -z -n -e -f -d string tests, =, !=, -eq -ne -lt -le -gt -ge, ! negation.
  function evalTest(a) {
    if (a.length === 0) return false;
    if (a.length === 1) return a[0] !== '';
    if (a.length === 2) {
      const [op, x] = a;
      switch (op) {
        case '-z': return x === '';
        case '-n': return x !== '';
        case '-e': return sh.vfs.exists(x);
        case '-f': return sh.vfs.isFile(x);
        case '-d': return sh.vfs.isDir(x);
        case '!': return !evalTest([x]);
        default: return x !== '';
      }
    }
    if (a.length === 3) {
      const [x, op, y] = a;
      switch (op) {
        case '=': case '==': return x === y;
        case '!=': return x !== y;
        case '-eq': return parseInt(x, 10) === parseInt(y, 10);
        case '-ne': return parseInt(x, 10) !== parseInt(y, 10);
        case '-lt': return parseInt(x, 10) < parseInt(y, 10);
        case '-le': return parseInt(x, 10) <= parseInt(y, 10);
        case '-gt': return parseInt(x, 10) > parseInt(y, 10);
        case '-ge': return parseInt(x, 10) >= parseInt(y, 10);
        default: return false;
      }
    }
    if (a[0] === '!') return !evalTest(a.slice(1));
    return false;
  }
  const result = evalTest(args);
  return { stdout: '', stderr: '', code: result ? 0 : 1 };
}

/* ============================================================================
 * A convenience: build a shell with a small demo filesystem.
 * ========================================================================== */

function demoShell() {
  const vfs = VFS.seed({
    '/home/user/readme.txt': 'msh — a tiny shell\nbuilt from scratch\nno real processes\n',
    '/home/user/notes/todo.md': '- write parser\n- write tests\n- ship it\n',
    '/home/user/data/fruits.txt': 'banana\napple\ncherry\napple\nbanana\napple\n',
    '/home/user/data/numbers.txt': '3\n1\n10\n2\n',
    '/home/user/projects/': {},
    '/etc/motd': 'Welcome to msh.\n',
    '/bin/': {},
  });
  vfs.chdir('/home/user');
  const sh = new Shell({ vfs });
  sh.env.PWD = '/home/user';
  return sh;
}

/* ============================================================================
 * Exports (CommonJS for Node; attach to window for the browser).
 * ========================================================================== */

const API = { VFS, Shell, tokenize, parse, globToMatcher, demoShell, BUILTINS, VFSError, ShellError };

if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.MSH = API;
