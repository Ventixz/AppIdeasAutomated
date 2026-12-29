'use strict';
/*
 * husk-core.js — Husk, a POSIX-style shell from scratch.
 *
 * Husk is a faithful, dependency-free reimplementation of the core of a Bourne-
 * family shell: it turns a line of text into a program and runs it. The whole
 * pipeline a real shell walks is here, written by hand with no dependencies,
 * no eval and no new Function:
 *
 *   1. LEXER        — split a line into words + operators honouring POSIX
 *                     quoting: single quotes (literal), double quotes (vars but
 *                     no splitting), backslash escapes, operators | ; && || > >> <,
 *                     comments, and \<newline> line continuations.
 *   2. PARSER       — a recursive-descent grammar building an AST:
 *                     list → and-or (&& ||) → pipeline (|) → command
 *                     (assignments + words + redirections). Correct precedence.
 *   3. EXPANSION    — tilde (~ → $HOME), parameters ($VAR, ${VAR}, $?, $$),
 *                     quote removal, IFS field splitting (only on UNquoted
 *                     expansions), and pathname globbing (* ? against the VFS).
 *   4. VFS          — an in-memory filesystem (dirs + files) so the shell is
 *                     fully deterministic and headless: no real disk, no I/O.
 *   5. INTERPRETER  — runs the AST: builtins, pipelines wired stdout→stdin,
 *                     redirections to/from VFS files, &&/||/; short-circuiting
 *                     on $?, temporary vs persistent assignments, exit status.
 *
 * This is Source 4 — build-your-own-x — in the AppIdeasAutomated routine, from
 * the "Build your own Shell" category.
 *
 * The oracle is POSIX itself: quoting, expansion, pipeline and exit-status
 * behaviour are precisely specified, so every behaviour here is checked against
 * a hand-computed expected token list, parse tree, or command output.
 *
 * Runs unchanged in Node and the browser (pure strings and Maps):
 *   const { Shell } = require('./husk-core.js');   // Node
 *   const sh = new Shell();
 *   sh.run('echo hello | rev').stdout;             // "olleh\n"
 */

// ── Constants ────────────────────────────────────────────────────────────────
const IFS = ' \t\n';
const isIFS = (ch) => ch === ' ' || ch === '\t' || ch === '\n';
const isNameStart = (ch) => /[A-Za-z_]/.test(ch);
const isNameChar = (ch) => /[A-Za-z0-9_]/.test(ch);
const DEFAULT_HOME = '/home/user';

// ─────────────────────────────────────────────────────────────────────────────
// 1. LEXER
//
// A word token is a list of fragments, each tagged with its quoting MODE:
//   'bare'   — unquoted: expand parameters, then field-split, then glob.
//   'dq'     — double-quoted: expand parameters, but no splitting, no globbing.
//   'sq'     — single-quoted: fully literal.
// Keeping the mode per fragment is what lets expansion get `echo "$x"` vs
// `echo $x` exactly right.
// ─────────────────────────────────────────────────────────────────────────────

const OPERATORS = ['&&', '||', ';;', ';', '|', '>>', '>', '<', '\n'];

function tokenize(src) {
  const toks = [];
  let i = 0;
  const n = src.length;

  // Fragments of the word currently being built.
  let frags = null;
  const startWord = () => { if (!frags) frags = []; };
  const pushBare = (s) => {
    startWord();
    const last = frags[frags.length - 1];
    if (last && last.mode === 'bare') last.text += s;
    else frags.push({ mode: 'bare', text: s });
  };
  const flushWord = () => {
    if (frags) { toks.push({ type: 'word', frags }); frags = null; }
  };

  while (i < n) {
    const ch = src[i];

    // Line continuation: a backslash immediately before a newline vanishes.
    if (ch === '\\' && src[i + 1] === '\n') { i += 2; continue; }

    // Blanks separate words (but never appear inside a word unquoted).
    if (ch === ' ' || ch === '\t') { flushWord(); i++; continue; }

    // A comment runs to end of line, but only when it begins a token.
    if (ch === '#' && frags === null) {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    // Operators (longest match first). A newline is a command separator.
    let matchedOp = null;
    for (const op of OPERATORS) {
      if (src.startsWith(op, i)) { matchedOp = op; break; }
    }
    if (matchedOp) {
      flushWord();
      toks.push({ type: 'op', value: matchedOp === '\n' ? ';' : matchedOp });
      i += matchedOp.length;
      continue;
    }

    // Single quotes: everything until the next ' is literal.
    if (ch === "'") {
      startWord();
      let j = i + 1, buf = '';
      while (j < n && src[j] !== "'") buf += src[j++];
      if (j >= n) throw new SyntaxError('husk: unterminated single quote');
      frags.push({ mode: 'sq', text: buf });
      i = j + 1;
      continue;
    }

    // Double quotes: parameters expand; backslash escapes only $ ` " \ newline.
    if (ch === '"') {
      startWord();
      let j = i + 1, buf = '';
      while (j < n && src[j] !== '"') {
        if (src[j] === '\\' && j + 1 < n && '$`"\\\n'.includes(src[j + 1])) {
          if (src[j + 1] === '\n') { j += 2; continue; }   // line continuation
          buf += src[j + 1]; j += 2; continue;
        }
        buf += src[j++];
      }
      if (j >= n) throw new SyntaxError('husk: unterminated double quote');
      frags.push({ mode: 'dq', text: buf });
      i = j + 1;
      continue;
    }

    // Backslash outside quotes: next char is a literal bare character.
    if (ch === '\\') {
      if (i + 1 < n) { pushBare(src[i + 1]); i += 2; }
      else i++;                                           // trailing backslash
      continue;
    }

    // Any other character extends the current bare fragment.
    pushBare(ch);
    i++;
  }
  flushWord();
  return toks;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. PARSER  (recursive descent)
//
//   list     := andor ( ';' andor )*
//   andor    := pipeline ( ('&&'|'||') pipeline )*
//   pipeline := command ( '|' command )*
//   command  := (assignment | redirection | WORD)+
// ─────────────────────────────────────────────────────────────────────────────

const ASSIGN_RE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;

function parse(tokens) {
  let p = 0;
  const peek = () => tokens[p];
  const atOp = (...vals) => peek() && peek().type === 'op' && vals.includes(peek().value);

  function parseCommand() {
    const cmd = { type: 'command', assigns: [], words: [], redirs: [] };
    let sawWord = false;
    while (peek()) {
      const t = peek();
      if (t.type === 'op') {
        if (t.value === '>' || t.value === '>>' || t.value === '<') {
          p++;
          const target = peek();
          if (!target || target.type !== 'word') throw new SyntaxError(`husk: syntax error near \`${t.value}'`);
          p++;
          cmd.redirs.push({ op: t.value, target: target.frags });
          continue;
        }
        break;                                   // a separator ends the command
      }
      // A word. Before the first real word, a NAME=value word is an assignment.
      if (!sawWord && isAssignmentWord(t.frags)) {
        const name = t.frags[0].text.slice(0, t.frags[0].text.indexOf('='));
        const rest = structuredSlice(t.frags, name.length + 1);
        cmd.assigns.push({ name, value: rest });
      } else {
        sawWord = true;
        cmd.words.push(t.frags);
      }
      p++;
    }
    if (!cmd.words.length && !cmd.assigns.length && !cmd.redirs.length) return null;
    return cmd;
  }

  function parsePipeline() {
    const commands = [];
    const first = parseCommand();
    if (!first) throw new SyntaxError('husk: syntax error: empty command');
    commands.push(first);
    while (atOp('|')) {
      p++;
      const c = parseCommand();
      if (!c) throw new SyntaxError("husk: syntax error near `|'");
      commands.push(c);
    }
    return { type: 'pipeline', commands };
  }

  function parseAndOr() {
    let node = parsePipeline();
    while (atOp('&&', '||')) {
      const op = peek().value; p++;
      const rhs = parsePipeline();
      node = { type: 'andor', op, left: node, right: rhs };
    }
    return node;
  }

  const list = { type: 'list', items: [] };
  while (peek()) {
    while (atOp(';')) p++;                        // skip leading/extra separators
    if (!peek()) break;
    list.items.push(parseAndOr());
    while (atOp(';')) p++;
  }
  return list;
}

// Is this word an assignment (NAME=...), where the NAME= part is bare?
function isAssignmentWord(frags) {
  if (!frags.length || frags[0].mode !== 'bare') return false;
  const m = ASSIGN_RE.exec(frags[0].text);
  if (!m) return false;
  // The '=' must fall inside the first (bare) fragment.
  return frags[0].text.indexOf('=') >= 0 && m[1].length + 1 <= frags[0].text.length;
}

// Return a copy of `frags` with the first `cut` characters of the first fragment
// removed — used to split NAME= off the assignment value.
function structuredSlice(frags, cut) {
  const out = [];
  const head = frags[0];
  const tail = head.text.slice(cut);
  if (tail.length || frags.length === 1) out.push({ mode: head.mode, text: tail });
  for (let k = 1; k < frags.length; k++) out.push(frags[k]);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. EXPANSION
//
// Each fragment expands to a list of char descriptors { ch, split, glob }:
//   split — this char came from an UNquoted parameter expansion, so IFS may
//           split on it.
//   glob  — this char is a bare, literal * or ? and may match path names.
// Quote removal is implicit: quote characters never become descriptors.
// ─────────────────────────────────────────────────────────────────────────────

function expandParams(text, shell, splittable) {
  // Expand $VAR / ${VAR} / $? / $$ inside `text`, returning char descriptors.
  const out = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '$' && i + 1 < text.length) {
      const next = text[i + 1];
      if (next === '{') {
        const close = text.indexOf('}', i + 2);
        if (close > 0) {
          const name = text.slice(i + 2, close);
          pushVal(out, shell.getVar(name), splittable);
          i = close + 1; continue;
        }
      } else if (next === '?') {
        pushVal(out, String(shell.status), splittable); i += 2; continue;
      } else if (next === '$') {
        pushVal(out, String(shell.pid), splittable); i += 2; continue;
      } else if (next === '#') {
        pushVal(out, String(shell.args.length), splittable); i += 2; continue;
      } else if (isNameStart(next)) {
        let j = i + 1; let name = '';
        while (j < text.length && isNameChar(text[j])) name += text[j++];
        pushVal(out, shell.getVar(name), splittable);
        i = j; continue;
      }
    }
    out.push({ ch, split: false, glob: false });
    i++;
  }
  return out;
}

function pushVal(out, val, splittable) {
  for (const c of String(val)) out.push({ ch: c, split: splittable, glob: false });
}

function expandFragment(frag, shell) {
  if (frag.mode === 'sq') {
    return [...frag.text].map((ch) => ({ ch, split: false, glob: false }));
  }
  if (frag.mode === 'dq') {
    return expandParams(frag.text, shell, false);      // vars, but never split
  }
  // bare: tilde at the head, then params (splittable), with literal * ? as glob.
  let text = frag.text;
  const out = [];
  // Parameter expansion first, but mark literal bare * ? as glob candidates.
  // We walk char by char so we can flag glob metachars that are NOT from a var.
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '$' && i + 1 < text.length &&
        (text[i + 1] === '{' || text[i + 1] === '?' || text[i + 1] === '$' ||
         text[i + 1] === '#' || isNameStart(text[i + 1]))) {
      // Delegate this run to expandParams by slicing a minimal chunk.
      const chunk = sliceParam(text, i);
      for (const d of expandParams(chunk.str, shell, true)) out.push(d);
      i = chunk.end;
      continue;
    }
    if (ch === '*' || ch === '?') out.push({ ch, split: false, glob: true });
    else out.push({ ch, split: false, glob: false });
    i++;
  }
  return out;
}

// Extract exactly one $… parameter reference starting at `start`.
function sliceParam(text, start) {
  let i = start + 1;
  if (text[i] === '{') { const c = text.indexOf('}', i); return { str: text.slice(start, c + 1), end: c + 1 }; }
  if (text[i] === '?' || text[i] === '$' || text[i] === '#') return { str: text.slice(start, i + 1), end: i + 1 };
  let j = i;
  while (j < text.length && isNameChar(text[j])) j++;
  return { str: text.slice(start, j), end: j };
}

function applyTilde(word, shell) {
  // Tilde only expands at the very start of a word's first bare fragment.
  if (!word.length || word[0].mode !== 'bare') return word;
  const t = word[0].text;
  if (t[0] === '~' && (t.length === 1 || t[1] === '/')) {
    const home = shell.getVar('HOME') || DEFAULT_HOME;
    const replaced = { mode: 'bare', text: home + t.slice(1) };
    return [replaced, ...word.slice(1)];
  }
  return word;
}

function expandWord(word, shell, { split = true, glob = true } = {}) {
  word = applyTilde(word, shell);
  const anyQuoted = word.some((f) => f.mode === 'sq' || f.mode === 'dq');
  let descs = [];
  for (const f of word) descs = descs.concat(expandFragment(f, shell));

  // Field splitting (only on split-eligible IFS runs).
  let fields;
  if (split) {
    fields = [];
    let cur = null;
    for (const d of descs) {
      if (d.split && isIFS(d.ch)) {
        if (cur) { fields.push(cur); cur = null; }
      } else {
        (cur = cur || []).push(d);
      }
    }
    if (cur) fields.push(cur);
  } else {
    fields = descs.length || anyQuoted ? [descs] : [];
  }
  if (!fields.length && anyQuoted) fields = [[]];        // "" / '' → one empty field

  // Pathname expansion.
  const result = [];
  for (const field of fields) {
    const str = field.map((d) => d.ch).join('');
    if (glob && field.some((d) => d.glob) && !str.includes('/')) {
      const matches = globMatch(field, shell);
      if (matches.length) { result.push(...matches); continue; }
    }
    result.push(str);
  }
  return result;
}

function globMatch(field, shell) {
  // Build a RegExp from the field: glob * → .*, glob ? → ., everything else literal.
  let re = '^';
  let leadingDot = false, first = true;
  for (const d of field) {
    if (first) { leadingDot = (d.ch === '.' && !d.glob); first = false; }
    if (d.glob && d.ch === '*') re += '[^/]*';
    else if (d.glob && d.ch === '?') re += '[^/]';
    else re += d.ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  re += '$';
  const rx = new RegExp(re);
  const names = shell.fs.readdir(shell.cwd) || [];
  const hits = names
    .filter((nm) => rx.test(nm))
    .filter((nm) => leadingDot || nm[0] !== '.')
    .sort();
  return hits;
}

// Expand an assignment value (or redirection target): no splitting, no glob.
function expandValue(word, shell) {
  const parts = expandWord(word, shell, { split: false, glob: false });
  return parts.join('');
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. VFS — a minimal in-memory filesystem.
// ─────────────────────────────────────────────────────────────────────────────

class VFS {
  constructor() { this.root = dir(); }

  resolve(path, cwd, home) {
    if (path === '' ) return cwd;
    if (path[0] === '~' && (path.length === 1 || path[1] === '/')) path = (home || DEFAULT_HOME) + path.slice(1);
    const base = path[0] === '/' ? [] : cwd.split('/').filter(Boolean);
    const stack = base.slice();
    for (const part of path.split('/')) {
      if (part === '' || part === '.') continue;
      if (part === '..') stack.pop();
      else stack.push(part);
    }
    return '/' + stack.join('/');
  }

  _node(abs) {
    if (abs === '/' || abs === '') return this.root;
    let node = this.root;
    for (const part of abs.split('/').filter(Boolean)) {
      if (node.type !== 'dir' || !node.children.has(part)) return null;
      node = node.children.get(part);
    }
    return node;
  }

  exists(abs) { return this._node(abs) !== null; }
  isDir(abs) { const n = this._node(abs); return !!n && n.type === 'dir'; }
  isFile(abs) { const n = this._node(abs); return !!n && n.type === 'file'; }

  readFile(abs) { const n = this._node(abs); return n && n.type === 'file' ? n.content : null; }

  readdir(abs) { const n = this._node(abs); return n && n.type === 'dir' ? [...n.children.keys()] : null; }

  _parent(abs) {
    const parts = abs.split('/').filter(Boolean);
    const name = parts.pop();
    const parent = this._node('/' + parts.join('/'));
    return { parent, name };
  }

  mkdir(abs, parents) {
    const parts = abs.split('/').filter(Boolean);
    let node = this.root;
    for (let k = 0; k < parts.length; k++) {
      const part = parts[k];
      const last = k === parts.length - 1;
      if (node.children.has(part)) {
        const child = node.children.get(part);
        if (child.type !== 'dir') throw new Error(`not a directory: ${part}`);
        if (last && !parents) throw new Error(`file exists: ${abs}`);
        node = child;
      } else {
        if (!last && !parents) throw new Error(`no such file or directory`);
        const d = dir(); node.children.set(part, d); node = d;
      }
    }
    return true;
  }

  writeFile(abs, content, append) {
    const { parent, name } = this._parent(abs);
    if (!parent || parent.type !== 'dir') throw new Error(`no such directory for ${abs}`);
    const existing = parent.children.get(name);
    if (existing && existing.type === 'dir') throw new Error(`is a directory: ${abs}`);
    if (append && existing && existing.type === 'file') existing.content += content;
    else parent.children.set(name, file(content));
    return true;
  }

  touch(abs) {
    if (this.isFile(abs)) return true;
    return this.writeFile(abs, '', false);
  }

  remove(abs, recursive) {
    const { parent, name } = this._parent(abs);
    if (!parent || !parent.children.has(name)) throw new Error(`no such file: ${abs}`);
    const node = parent.children.get(name);
    if (node.type === 'dir' && !recursive) throw new Error(`is a directory: ${abs}`);
    parent.children.delete(name);
    return true;
  }
}

const dir = () => ({ type: 'dir', children: new Map() });
const file = (content) => ({ type: 'file', content });

// ─────────────────────────────────────────────────────────────────────────────
// 5. INTERPRETER
// ─────────────────────────────────────────────────────────────────────────────

class Shell {
  constructor(opts = {}) {
    this.fs = new VFS();
    this.vars = Object.create(null);
    this.exported = new Set();
    this.status = 0;
    this.pid = 4242;
    this.args = [];                 // positional parameters (none by default)
    this.setVar('HOME', DEFAULT_HOME, true);
    this.setVar('PWD', DEFAULT_HOME);
    this.cwd = DEFAULT_HOME;
    this.fs.mkdir(DEFAULT_HOME, true);
    this._exit = null;              // set by the `exit` builtin
    if (opts.seedDemo) this.seedDemo();
  }

  getVar(name) {
    if (name in this.vars) return this.vars[name];
    return '';
  }
  setVar(name, value, exported) {
    this.vars[name] = String(value);
    if (exported) this.exported.add(name);
  }

  seedDemo() {
    const h = DEFAULT_HOME;
    this.fs.mkdir(`${h}/notes`, true);
    this.fs.writeFile(`${h}/readme.txt`, 'Husk is a shell built from scratch.\nNo dependencies. No eval.\nType `help` to begin.\n', false);
    this.fs.writeFile(`${h}/fruits.txt`, 'banana\napple\ncherry\napple\ndate\n', false);
    this.fs.writeFile(`${h}/notes/todo.md`, '# Todo\n- wire pipes\n- add globbing\n- ship it\n', false);
    this.fs.mkdir(`${h}/src`, true);
    this.fs.writeFile(`${h}/src/main.c`, 'int main(){return 0;}\n', false);
    this.fs.writeFile(`${h}/src/util.c`, 'void help(){}\n', false);
    this.setVar('USER', 'ada', true);
    this.setVar('SHELL', '/bin/husk', true);
    this.setVar('greeting', 'hello world');
  }

  // Parse + run a whole script, returning { stdout, stderr, status }.
  run(src) {
    let stdout = '', stderr = '';
    this._exit = null;
    let list;
    try {
      list = parse(tokenize(src));
    } catch (e) {
      this.status = 2;
      return { stdout: '', stderr: (e.message || String(e)) + '\n', status: 2 };
    }
    for (const item of list.items) {
      const r = this.evalAndOr(item, '');
      stdout += r.out; stderr += r.err;
      this.status = r.status;
      if (this._exit !== null) { this.status = this._exit; break; }
    }
    return { stdout, stderr, status: this.status };
  }

  evalAndOr(node, stdin) {
    if (node.type === 'pipeline') return this.evalPipeline(node, stdin);
    // node.type === 'andor'
    const left = this.evalAndOr(node.left, stdin);
    this.status = left.status;
    let out = left.out, err = left.err;
    const run = (node.op === '&&') ? left.status === 0 : left.status !== 0;
    if (run) {
      const right = this.evalAndOr(node.right, stdin);
      out += right.out; err += right.err;
      this.status = right.status;
      return { out, err, status: right.status };
    }
    return { out, err, status: left.status };
  }

  evalPipeline(node, stdin) {
    let err = '';
    let input = stdin;
    let last = { out: '', status: 0 };
    for (let k = 0; k < node.commands.length; k++) {
      const r = this.evalCommand(node.commands[k], input);
      err += r.err;
      input = r.out;                 // this command's stdout feeds the next stdin
      last = r;
      if (this._exit !== null) break;
    }
    // Only the final command's stdout reaches the terminal.
    return { out: last.out, err, status: last.status };
  }

  evalCommand(cmd, stdin) {
    // Redirections first (expanded targets).
    let outFile = null, outAppend = false, inFile = null;
    for (const r of cmd.redirs) {
      const target = expandValue(r.target, this);
      if (r.op === '<') inFile = target;
      else { outFile = target; outAppend = r.op === '>>'; }
    }

    // Assignments.
    const assignVals = cmd.assigns.map((a) => ({ name: a.name, value: expandValue(a.value, this) }));

    // A bare assignment list (no command word) mutates the shell persistently.
    if (!cmd.words.length) {
      for (const a of assignVals) this.setVar(a.name, a.value);
      return { out: '', err: '', status: 0 };
    }

    // Expand the command words into argv.
    let argv = [];
    for (const w of cmd.words) argv = argv.concat(expandWord(w, this));
    if (!argv.length) {                            // e.g. an all-empty expansion
      for (const a of assignVals) this.setVar(a.name, a.value);
      return { out: '', err: '', status: 0 };
    }

    // Resolve stdin: an input redirection overrides the pipe.
    let input = stdin;
    let redirErr = '';
    if (inFile !== null) {
      const abs = this.fs.resolve(inFile, this.cwd, this.getVar('HOME'));
      const content = this.fs.readFile(abs);
      if (content === null) return { out: '', err: `husk: ${inFile}: No such file\n`, status: 1 };
      input = content;
    }

    // Temporary (command-scoped) assignments: set, run, restore.
    const saved = [];
    for (const a of assignVals) {
      saved.push({ name: a.name, had: a.name in this.vars, prev: this.vars[a.name] });
      this.setVar(a.name, a.value, this.exported.has(a.name));
    }

    const name = argv[0];
    const builtin = BUILTINS[name];
    let res;
    if (builtin) {
      res = builtin({ argv, stdin: input, shell: this });
    } else {
      res = { out: '', err: `husk: command not found: ${name}\n`, status: 127 };
    }

    // Restore temporary assignments.
    for (const s of saved) { if (s.had) this.vars[s.name] = s.prev; else delete this.vars[s.name]; }

    res.err = (redirErr || '') + (res.err || '');

    // Output redirection: capture stdout into a file instead of the pipe.
    if (outFile !== null && res.out !== undefined) {
      try {
        const abs = this.fs.resolve(outFile, this.cwd, this.getVar('HOME'));
        this.fs.writeFile(abs, res.out, outAppend);
        res.out = '';
      } catch (e) {
        res = { out: '', err: `husk: ${outFile}: ${e.message}\n`, status: 1 };
      }
    }
    return res;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Builtins. Each: ({ argv, stdin, shell }) → { out, err, status }
// ─────────────────────────────────────────────────────────────────────────────

const lines = (s) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'));
const ok = (out = '') => ({ out, err: '', status: 0 });
const fail = (err, status = 1) => ({ out: '', err, status });

const BUILTINS = {
  echo({ argv }) {
    let args = argv.slice(1);
    let nl = true;
    while (args[0] === '-n') { nl = false; args = args.slice(1); }
    return ok(args.join(' ') + (nl ? '\n' : ''));
  },

  printf({ argv }) {
    // A tiny printf: %s consumes args, \n \t escapes, %% literal.
    const fmt = argv[1] || '';
    const rest = argv.slice(2);
    let ai = 0, out = '';
    for (let i = 0; i < fmt.length; i++) {
      const c = fmt[i];
      if (c === '%' && fmt[i + 1] === 's') { out += rest[ai++] !== undefined ? rest[ai - 1] : ''; i++; }
      else if (c === '%' && fmt[i + 1] === '%') { out += '%'; i++; }
      else if (c === '\\' && fmt[i + 1] === 'n') { out += '\n'; i++; }
      else if (c === '\\' && fmt[i + 1] === 't') { out += '\t'; i++; }
      else out += c;
    }
    return ok(out);
  },

  pwd({ shell }) { return ok(shell.cwd + '\n'); },

  cd({ argv, shell }) {
    const to = argv[1] || shell.getVar('HOME') || DEFAULT_HOME;
    const abs = shell.fs.resolve(to, shell.cwd, shell.getVar('HOME'));
    if (!shell.fs.isDir(abs)) return fail(`husk: cd: ${to}: No such directory\n`);
    shell.cwd = abs === '' ? '/' : abs;
    shell.setVar('PWD', shell.cwd);
    return ok();
  },

  ls({ argv, shell }) {
    let args = argv.slice(1), all = false, long = false;
    args = args.filter((a) => {
      if (a === '-a') { all = true; return false; }
      if (a === '-l') { long = true; return false; }
      if (a === '-la' || a === '-al') { all = long = true; return false; }
      return true;
    });
    const targets = args.length ? args : ['.'];
    let out = '', err = '', status = 0;
    for (const t of targets) {
      const abs = shell.fs.resolve(t, shell.cwd, shell.getVar('HOME'));
      if (shell.fs.isDir(abs)) {
        let names = shell.fs.readdir(abs).slice().sort();
        if (!all) names = names.filter((nm) => nm[0] !== '.');
        if (long) {
          out += names.map((nm) => {
            const child = shell.fs.resolve(nm, abs, shell.getVar('HOME'));
            const isd = shell.fs.isDir(child);
            const size = isd ? 0 : (shell.fs.readFile(child) || '').length;
            return `${isd ? 'd' : '-'}  ${String(size).padStart(5)}  ${nm}${isd ? '/' : ''}`;
          }).join('\n') + (names.length ? '\n' : '');
        } else {
          out += names.join('\n') + (names.length ? '\n' : '');
        }
      } else if (shell.fs.isFile(abs)) {
        out += t + '\n';
      } else {
        err += `husk: ls: ${t}: No such file or directory\n`; status = 2;
      }
    }
    return { out, err, status };
  },

  cat({ argv, stdin, shell }) {
    const files = argv.slice(1);
    if (!files.length) return ok(stdin);
    let out = '', err = '', status = 0;
    for (const f of files) {
      if (f === '-') { out += stdin; continue; }
      const abs = shell.fs.resolve(f, shell.cwd, shell.getVar('HOME'));
      const content = shell.fs.readFile(abs);
      if (content === null) { err += `husk: cat: ${f}: No such file\n`; status = 1; }
      else out += content;
    }
    return { out, err, status };
  },

  export({ argv, shell }) {
    for (const a of argv.slice(1)) {
      const m = ASSIGN_RE.exec(a);
      if (m) shell.setVar(m[1], m[2], true);
      else shell.exported.add(a);
    }
    return ok();
  },

  unset({ argv, shell }) {
    for (const n of argv.slice(1)) { delete shell.vars[n]; shell.exported.delete(n); }
    return ok();
  },

  env({ shell }) {
    const names = [...shell.exported].filter((n) => n in shell.vars).sort();
    return ok(names.map((n) => `${n}=${shell.vars[n]}`).join('\n') + (names.length ? '\n' : ''));
  },

  set({ shell }) {
    const names = Object.keys(shell.vars).sort();
    return ok(names.map((n) => `${n}=${shell.vars[n]}`).join('\n') + (names.length ? '\n' : ''));
  },

  mkdir({ argv, shell }) {
    let args = argv.slice(1), parents = false;
    args = args.filter((a) => (a === '-p' ? (parents = true, false) : true));
    let err = '', status = 0;
    for (const d of args) {
      try { shell.fs.mkdir(shell.fs.resolve(d, shell.cwd, shell.getVar('HOME')), parents); }
      catch (e) { err += `husk: mkdir: ${d}: ${e.message}\n`; status = 1; }
    }
    return { out: '', err, status };
  },

  rm({ argv, shell }) {
    let args = argv.slice(1), rec = false;
    args = args.filter((a) => {
      if (a === '-r' || a === '-rf' || a === '-fr' || a === '-R') { rec = true; return false; }
      if (a === '-f') return false;
      return true;
    });
    let err = '', status = 0;
    for (const f of args) {
      try { shell.fs.remove(shell.fs.resolve(f, shell.cwd, shell.getVar('HOME')), rec); }
      catch (e) { err += `husk: rm: ${f}: ${e.message}\n`; status = 1; }
    }
    return { out: '', err, status };
  },

  touch({ argv, shell }) {
    let err = '', status = 0;
    for (const f of argv.slice(1)) {
      try { shell.fs.touch(shell.fs.resolve(f, shell.cwd, shell.getVar('HOME'))); }
      catch (e) { err += `husk: touch: ${f}: ${e.message}\n`; status = 1; }
    }
    return { out: '', err, status };
  },

  wc({ argv, stdin, shell }) {
    let args = argv.slice(1), mode = null;
    args = args.filter((a) => {
      if (a === '-l' || a === '-w' || a === '-c') { mode = a; return false; }
      return true;
    });
    const sources = [];
    if (args.length) {
      for (const f of args) {
        const abs = shell.fs.resolve(f, shell.cwd, shell.getVar('HOME'));
        const c = shell.fs.readFile(abs);
        if (c === null) return fail(`husk: wc: ${f}: No such file\n`);
        sources.push(c);
      }
    } else sources.push(stdin);
    const text = sources.join('');
    const l = lines(text).length, w = text.split(/\s+/).filter(Boolean).length, c = text.length;
    if (mode === '-l') return ok(`${l}\n`);
    if (mode === '-w') return ok(`${w}\n`);
    if (mode === '-c') return ok(`${c}\n`);
    return ok(`${l} ${w} ${c}\n`);
  },

  grep({ argv, stdin, shell }) {
    let args = argv.slice(1), ci = false, inv = false, count = false;
    args = args.filter((a) => {
      if (a === '-i') { ci = true; return false; }
      if (a === '-v') { inv = true; return false; }
      if (a === '-c') { count = true; return false; }
      if (a === '-iv' || a === '-vi') { ci = inv = true; return false; }
      return true;
    });
    if (!args.length) return fail('husk: grep: missing pattern\n', 2);
    const pat = ci ? args[0].toLowerCase() : args[0];
    const fileArgs = args.slice(1);
    let text = stdin;
    if (fileArgs.length) {
      text = '';
      for (const f of fileArgs) {
        const c = shell.fs.readFile(shell.fs.resolve(f, shell.cwd, shell.getVar('HOME')));
        if (c === null) return fail(`husk: grep: ${f}: No such file\n`, 2);
        text += c;
      }
    }
    const matched = lines(text).filter((ln) => {
      const hay = ci ? ln.toLowerCase() : ln;
      const hit = hay.includes(pat);
      return inv ? !hit : hit;
    });
    if (count) return ok(matched.length + '\n');
    return { out: matched.join('\n') + (matched.length ? '\n' : ''), err: '', status: matched.length ? 0 : 1 };
  },

  head({ argv, stdin, shell }) { return headTail(argv, stdin, shell, true); },
  tail({ argv, stdin, shell }) { return headTail(argv, stdin, shell, false); },

  rev({ stdin }) {
    return ok(lines(stdin).map((l) => [...l].reverse().join('')).join('\n') + (lines(stdin).length ? '\n' : ''));
  },

  sort({ argv, stdin, shell }) {
    let args = argv.slice(1), rev = false, num = false;
    args = args.filter((a) => {
      if (a === '-r') { rev = true; return false; }
      if (a === '-n') { num = true; return false; }
      return true;
    });
    let text = stdin;
    if (args.length) {
      const c = shell.fs.readFile(shell.fs.resolve(args[0], shell.cwd, shell.getVar('HOME')));
      if (c === null) return fail(`husk: sort: ${args[0]}: No such file\n`);
      text = c;
    }
    let ls = lines(text).slice();
    ls.sort(num ? (a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0) : (a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (rev) ls.reverse();
    return ok(ls.join('\n') + (ls.length ? '\n' : ''));
  },

  uniq({ argv, stdin }) {
    let args = argv.slice(1), count = false;
    args = args.filter((a) => (a === '-c' ? (count = true, false) : true));
    const ls = lines(stdin);
    const out = [];
    for (const l of ls) {
      if (out.length && out[out.length - 1].line === l) out[out.length - 1].n++;
      else out.push({ line: l, n: 1 });
    }
    const rendered = out.map((e) => (count ? `${String(e.n).padStart(4)} ${e.line}` : e.line));
    return ok(rendered.join('\n') + (rendered.length ? '\n' : ''));
  },

  seq({ argv }) {
    const nums = argv.slice(1).map(Number);
    let start = 1, step = 1, end;
    if (nums.length === 1) end = nums[0];
    else if (nums.length === 2) { start = nums[0]; end = nums[1]; }
    else if (nums.length >= 3) { start = nums[0]; step = nums[1]; end = nums[2]; }
    else return fail('husk: seq: missing operand\n', 2);
    const out = [];
    if (step === 0) return fail('husk: seq: step cannot be 0\n', 2);
    if (step > 0) for (let v = start; v <= end; v += step) out.push(v);
    else for (let v = start; v >= end; v += step) out.push(v);
    return ok(out.join('\n') + (out.length ? '\n' : ''));
  },

  tr({ argv, stdin }) {
    const set1 = expandTrSet(argv[1] || ''), set2 = expandTrSet(argv[2] || '');
    let out = '';
    for (const ch of stdin) {
      const idx = set1.indexOf(ch);
      if (idx >= 0 && set2) out += set2[Math.min(idx, set2.length - 1)];
      else if (idx >= 0 && !set2) continue;             // delete
      else out += ch;
    }
    return ok(out);
  },

  'true': () => ({ out: '', err: '', status: 0 }),
  'false': () => ({ out: '', err: '', status: 1 }),

  test({ argv, shell }) { return doTest(argv.slice(1), shell); },
  '[': ({ argv, shell }) => {
    const a = argv.slice(1);
    if (a[a.length - 1] !== ']') return fail('husk: [: missing `]\'\n', 2);
    return doTest(a.slice(0, -1), shell);
  },

  exit({ argv, shell }) {
    const code = argv[1] !== undefined ? (parseInt(argv[1], 10) || 0) : shell.status;
    shell._exit = code & 0xff;
    return { out: '', err: '', status: shell._exit };
  },

  help() {
    const names = Object.keys(BUILTINS).filter((n) => n !== '[').sort();
    return ok(
      'husk — a shell built from scratch. Builtins:\n  ' +
      names.join('  ') +
      '\nOperators: |  >  >>  <  &&  ||  ;   Quoting: \' "  \\   Vars: $x ${x} $?\n'
    );
  },

  'husk-version': () => ok('husk 1.0 (from-scratch, no dependencies)\n'),
};

// Expand a tr set like "a-z" into "abcdefghijklmnopqrstuvwxyz".
function expandTrSet(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i + 1] === '-' && i + 2 < s.length) {
      const lo = s.charCodeAt(i), hi = s.charCodeAt(i + 2);
      for (let c = lo; c <= hi; c++) out += String.fromCharCode(c);
      i += 2;
    } else out += s[i];
  }
  return out;
}

function headTail(argv, stdin, shell, isHead) {
  let args = argv.slice(1), n = 10;
  const out2 = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-n') { n = parseInt(args[++i], 10) || 0; }
    else if (/^-\d+$/.test(args[i])) { n = parseInt(args[i].slice(1), 10); }
    else out2.push(args[i]);
  }
  let text = stdin;
  if (out2.length) {
    const c = shell.fs.readFile(shell.fs.resolve(out2[0], shell.cwd, shell.getVar('HOME')));
    if (c === null) return fail(`husk: ${isHead ? 'head' : 'tail'}: ${out2[0]}: No such file\n`);
    text = c;
  }
  const ls = lines(text);
  const picked = isHead ? ls.slice(0, n) : ls.slice(Math.max(0, ls.length - n));
  return ok(picked.join('\n') + (picked.length ? '\n' : ''));
}

function doTest(a, shell) {
  // Supports: -z S, -n S, -e FILE, -f FILE, -d FILE, S1 = S2, S1 != S2, N -eq M, etc.
  const T = { out: '', err: '', status: 0 }, F = { out: '', err: '', status: 1 };
  if (a.length === 0) return F;
  if (a.length === 1) return a[0] !== '' ? T : F;
  if (a.length === 2) {
    const [op, x] = a;
    if (op === '-z') return x === '' ? T : F;
    if (op === '-n') return x !== '' ? T : F;
    const abs = shell.fs.resolve(x, shell.cwd, shell.getVar('HOME'));
    if (op === '-e') return shell.fs.exists(abs) ? T : F;
    if (op === '-f') return shell.fs.isFile(abs) ? T : F;
    if (op === '-d') return shell.fs.isDir(abs) ? T : F;
    return F;
  }
  if (a.length === 3) {
    const [x, op, y] = a;
    switch (op) {
      case '=': case '==': return x === y ? T : F;
      case '!=': return x !== y ? T : F;
      case '-eq': return Number(x) === Number(y) ? T : F;
      case '-ne': return Number(x) !== Number(y) ? T : F;
      case '-lt': return Number(x) < Number(y) ? T : F;
      case '-le': return Number(x) <= Number(y) ? T : F;
      case '-gt': return Number(x) > Number(y) ? T : F;
      case '-ge': return Number(x) >= Number(y) ? T : F;
      default: return F;
    }
  }
  return F;
}

// ── Exports ──────────────────────────────────────────────────────────────────
const API = {
  Shell, VFS,
  tokenize, parse, expandWord, expandValue,
  BUILTINS, IFS, DEFAULT_HOME,
};

if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.Husk = API;
