'use strict';
/*
 * tests.js — unit tests for Husk, the from-scratch shell.
 *
 * A shell has an unusually clean oracle: POSIX. Quoting, parameter expansion,
 * field splitting, pipeline semantics and exit status are all precisely
 * specified, so every case below is anchored to a HAND-COMPUTED expected token
 * list, parse tree, or exact program output — not to Husk's own behaviour.
 *
 *   node tests.js
 */

const H = require('./husk-core.js');
const { Shell, tokenize, parse, expandWord } = H;

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); console.log('  ✗ ' + msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`); }
function deq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`); }
function group(name) { console.log('• ' + name); }

// Helper: fresh shell, run a line, return stdout.
function out(line, sh) { return (sh || new Shell()).run(line).stdout; }
// Helper: run and return the full { stdout, stderr, status }.
function run(line, sh) { return (sh || new Shell()).run(line); }
// Helper: the "shape" of a tokenized line as plain strings for easy asserting.
function toks(line) {
  return tokenize(line).map((t) =>
    t.type === 'op' ? '<' + t.value + '>'
      : t.frags.map((f) => `${f.mode[0]}:${f.text}`).join('|'));
}

// ── 1. LEXER: quoting, operators, comments, continuations ────────────────────
group('lexer — words, quoting and operators');
deq(toks('echo hello world'), ['b:echo', 'b:hello', 'b:world'], 'plain words split on blanks');
deq(toks("echo 'a b'"), ['b:echo', 's:a b'], 'single quotes keep internal spaces as one word');
deq(toks('echo "a b"'), ['b:echo', 'd:a b'], 'double quotes keep internal spaces as one word');
deq(toks('echo a"b"c'), ['b:echo', 'b:a|d:b|b:c'], 'adjacent quoted/unquoted fragments join into one word');
deq(toks('echo a\\ b'), ['b:echo', 'b:a b'], 'a backslashed space joins two words into one');
deq(toks('a|b'), ['b:a', '<|>', 'b:b'], 'pipe splits touching words');
deq(toks('a && b || c'), ['b:a', '<&&>', 'b:b', '<||>', 'b:c'], '&& and || are their own operators');
deq(toks('a > f < g >> h'), ['b:a', '<>>', 'b:f', '<<>', 'b:g', '<>>>', 'b:h'], 'redirection operators tokenize (>> longest-match)');
deq(toks('echo hi # a comment'), ['b:echo', 'b:hi'], '# starts a comment at a token boundary');
deq(toks('echo a#b'), ['b:echo', 'b:a#b'], '# inside a word is literal');
deq(toks('echo a;echo b'), ['b:echo', 'b:a', '<;>', 'b:echo', 'b:b'], 'semicolon separates commands');
deq(toks('echo one\\\ntwo'), ['b:echo', 'b:onetwo'], 'backslash-newline is a line continuation');
deq(toks('echo "he said \\"hi\\""'), ['b:echo', 'd:he said "hi"'], 'escaped quotes inside double quotes');
{
  let threw = false; try { tokenize("echo 'unterminated"); } catch { threw = true; }
  ok(threw, 'an unterminated single quote is a syntax error');
}

// ── 2. PARSER: precedence and structure ──────────────────────────────────────
group('parser — grammar and precedence');
{
  const ast = parse(tokenize('a | b | c'));
  eq(ast.items.length, 1, 'one and-or item');
  eq(ast.items[0].type, 'pipeline', 'a|b|c is a pipeline');
  eq(ast.items[0].commands.length, 3, 'pipeline has three commands');
}
{
  const ast = parse(tokenize('a && b | c'));
  eq(ast.items[0].type, 'andor', 'a && b|c is an and-or at the top');
  eq(ast.items[0].op, '&&', 'the connector is &&');
  eq(ast.items[0].right.type, 'pipeline', '|| binds looser than |, so the RHS is a pipeline');
  eq(ast.items[0].right.commands.length, 2, 'the RHS pipeline has two commands');
}
{
  const ast = parse(tokenize('x=1 y=2 echo hi'));
  const cmd = ast.items[0].commands[0];
  eq(cmd.assigns.length, 2, 'two leading assignments are recognised');
  eq(cmd.assigns[0].name, 'x', 'first assignment name');
  eq(cmd.words.length, 2, 'the command words are `echo` and `hi`');
}
{
  const ast = parse(tokenize('echo a=b'));           // not leading → a plain word
  const cmd = ast.items[0].commands[0];
  eq(cmd.assigns.length, 0, 'a=b after the command word is NOT an assignment');
  eq(cmd.words.length, 2, 'it stays a normal argument');
}
{
  const ast = parse(tokenize('cat < in > out'));
  const cmd = ast.items[0].commands[0];
  eq(cmd.redirs.length, 2, 'both redirections attach to the command');
  eq(cmd.redirs[0].op, '<', 'input redirection parsed');
  eq(cmd.redirs[1].op, '>', 'output redirection parsed');
}

// ── 3. EXPANSION: parameters, quoting, splitting, globbing ───────────────────
group('expansion — parameters, splitting, globbing, tilde');
{
  const sh = new Shell();
  sh.setVar('x', 'a b c');
  deq(expandWord(tokenize('$x')[0].frags, sh), ['a', 'b', 'c'], 'unquoted $x field-splits into three words');
  deq(expandWord(tokenize('"$x"')[0].frags, sh), ['a b c'], 'quoted "$x" stays a single word');
  deq(expandWord(tokenize("'$x'")[0].frags, sh), ['$x'], 'single quotes suppress expansion entirely');
  sh.setVar('empty', '');
  deq(expandWord(tokenize('$empty')[0].frags, sh), [], 'an unquoted empty expansion yields no words');
  deq(expandWord(tokenize('"$empty"')[0].frags, sh), [''], 'a quoted empty expansion yields one empty word');
}
{
  const sh = new Shell();
  sh.setVar('name', 'Ada');
  deq(expandWord(tokenize('hi-${name}-end')[0].frags, sh), ['hi-Ada-end'], '${name} braces delimit the name');
  deq(expandWord(tokenize('$HOME')[0].frags, sh), ['/home/user'], '$HOME reads the default home');
  deq(expandWord(tokenize('~/docs')[0].frags, sh), ['/home/user/docs'], 'leading tilde expands to $HOME');
  deq(expandWord(tokenize('a~b')[0].frags, sh), ['a~b'], 'a tilde not at the start is literal');
}
{
  const sh = new Shell();
  sh.status = 3;
  deq(expandWord(tokenize('$?')[0].frags, sh), ['3'], '$? expands to the last exit status');
}
{
  const sh = new Shell();                            // uses the demo-less VFS
  sh.run('touch a.txt b.txt c.log');
  deq(expandWord(tokenize('*.txt')[0].frags, sh), ['a.txt', 'b.txt'], 'glob *.txt matches and sorts, excludes c.log');
  deq(expandWord(tokenize('*.md')[0].frags, sh), ['*.md'], 'a glob with no matches stays literal (noglob default)');
  sh.run("touch '*literal*'");
  // A quoted star does not glob:
  deq(expandWord(tokenize("'*.txt'")[0].frags, sh), ['*.txt'], 'a quoted pattern does not glob');
}

// ── 4. EXECUTION: builtins, pipes, redirection, control operators ────────────
group('execution — echo, pipes and redirection');
eq(out('echo hello world'), 'hello world\n', 'echo joins args with spaces and a newline');
eq(out('echo -n no-newline'), 'no-newline', 'echo -n omits the trailing newline');
eq(out('echo hello | rev'), 'olleh\n', 'a pipe feeds stdout into the next stdin');
eq(out('seq 1 5 | tail -n 2'), '4\n5\n', 'seq into tail');
eq(out('seq 1 3 | rev | sort'), '1\n2\n3\n', 'three-stage pipeline');
eq(run('echo a; echo b; echo c').stdout, 'a\nb\nc\n', 'semicolons sequence commands');
{
  const sh = new Shell();
  eq(run('echo one > f.txt', sh).stdout, '', 'redirection captures stdout (nothing to terminal)');
  eq(run('cat f.txt', sh).stdout, 'one\n', 'the file holds the redirected bytes');
  run('echo two >> f.txt', sh);
  eq(run('cat f.txt', sh).stdout, 'one\ntwo\n', '>> appends rather than truncates');
  run('echo three > f.txt', sh);
  eq(run('cat f.txt', sh).stdout, 'three\n', '> truncates');
}
{
  const sh = new Shell();
  run('echo "a\nb\nc" > lines.txt', sh);
  eq(run('wc -l < lines.txt', sh).stdout, '3\n', 'input redirection feeds a file to stdin');
}

group('execution — control operators and exit status');
eq(run('true && echo yes').stdout, 'yes\n', '&& runs the RHS when the LHS succeeds');
eq(run('false && echo yes').stdout, '', '&& skips the RHS when the LHS fails');
eq(run('false || echo recovered').stdout, 'recovered\n', '|| runs the RHS when the LHS fails');
eq(run('true || echo nope').stdout, '', '|| skips the RHS when the LHS succeeds');
eq(run('false; echo $?').stdout, '1\n', '$? reflects the previous command (false → 1)');
eq(run('true; echo $?').stdout, '0\n', '$? is 0 after true');
eq(run('nosuchcmd').status, 127, 'an unknown command exits 127');
eq(run('nosuchcmd 2>&1').stderr !== '' || run('nosuchcmd').stderr.includes('command not found'), true, 'unknown command prints command-not-found');
eq(run('grep zzz', new Shell()).status, 1, 'grep with no match exits 1');

group('execution — assignment scope');
{
  const sh = new Shell();
  run('x=hello', sh);
  eq(run('echo $x', sh).stdout, 'hello\n', 'a bare assignment persists in the shell');
  run('y=temp echo hi', sh);
  eq(run('echo "[$y]"', sh).stdout, '[]\n', 'a command-prefix assignment does NOT persist');
}

group('builtins — filesystem and text tools');
{
  const sh = new Shell();
  run('mkdir -p a/b/c', sh);
  eq(run('cd a/b/c; pwd', sh).stdout, '/home/user/a/b/c\n', 'mkdir -p + cd + pwd');
  eq(run('cd /home/user; cd ..; pwd', sh).stdout, '/home\n', 'cd .. climbs a directory');
}
{
  const sh = new Shell({ seedDemo: true });
  eq(run('cat fruits.txt | sort | uniq', sh).stdout, 'apple\nbanana\ncherry\ndate\n', 'sort | uniq collapses duplicates');
  eq(run('cat fruits.txt | grep apple | wc -l', sh).stdout, '2\n', 'grep | wc -l counts matching lines');
  eq(run('cat fruits.txt | wc -l', sh).stdout, '5\n', 'wc -l counts lines in the file');
  eq(run('head -n 2 fruits.txt', sh).stdout, 'banana\napple\n', 'head -n 2');
  eq(run('ls', sh).stdout.split('\n').includes('fruits.txt'), true, 'ls lists the seeded file');
  eq(run('echo $greeting', sh).stdout, 'hello world\n', 'the seeded variable expands');
  eq(run('env', sh).stdout.includes('USER=ada'), true, 'env prints exported variables');
  eq(run('echo $greeting | tr a-z A-Z', sh).stdout, 'HELLO WORLD\n', 'tr translates ranges');
}
{
  const sh = new Shell();
  eq(run('test -z "" && echo empty', sh).stdout, 'empty\n', 'test -z detects an empty string');
  eq(run('[ 3 -gt 2 ] && echo bigger', sh).stdout, 'bigger\n', '[ N -gt M ] arithmetic comparison');
  eq(run('[ foo = foo ] && echo same', sh).stdout, 'same\n', '[ string = string ] equality');
}

// ── 5. A golden end-to-end script (hand-computed transcript) ─────────────────
group('golden script — a full session, exact output');
{
  const sh = new Shell();
  const script = [
    'mkdir -p project/src',
    'cd project',
    'echo "line one" > src/a.txt',
    'echo "line two" >> src/a.txt',
    'cat src/a.txt | wc -l',
    'name=World',
    'echo "Hello, $name!"',
    'echo done || echo failed',
  ].join('\n');
  const r = sh.run(script);
  eq(r.stdout,
     '2\n' +
     'Hello, World!\n' +
     'done\n',
     'the golden transcript matches byte-for-byte');
  eq(r.status, 0, 'the script ends with status 0');
}

// ── 6. Property-style robustness: no crash on fuzzed quoting ──────────────────
group('robustness — never throws on odd (but balanced) input');
{
  const sample = ['echo', 'ls -la', 'a|b|c', 'x=1;echo $x', 'echo "$x" | rev',
    'true && false || true', 'cat < nope', 'echo {a,b}', 'echo $undefined done',
    'grep -i FOO', 'seq 1 10 | head -n 3 | tail -n 1'];
  let crashes = 0;
  for (const s of sample) { try { new Shell({ seedDemo: true }).run(s); } catch { crashes++; } }
  eq(crashes, 0, 'a batch of varied commands all run without throwing');
}

// ── Summary ───────────────────────────────────────────────────────────────────
console.log(`\nhusk tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) { console.log('\nFailures:'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
process.exit(0);
