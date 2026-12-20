'use strict';
/*
 * tests.js — assertion suite for the msh shell core.
 *
 * Covers: VFS, tokenizer, parser, expansion (vars, braces, command subst,
 * tilde, quoting, field splitting, globbing), pipelines, redirections,
 * conditionals (&& ||), exit status, and every built-in.
 *
 *   node tests.js
 */

const { VFS, Shell, tokenize, parse, globToMatcher, demoShell } = require('./msh-core.js');

let passed = 0, failed = 0;
const failures = [];
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; }
  else { failed++; failures.push(`${msg}\n    expected: ${e}\n    actual:   ${a}`); }
}
function ok(cond, msg) { if (cond) passed++; else { failed++; failures.push(msg); } }

// Helper: fresh shell with the demo filesystem.
function sh() { return demoShell(); }
// Helper: run and return stdout.
function out(shell, cmd, input) { return shell.run(cmd, input ? { input } : {}).stdout; }
function run(shell, cmd, input) { return shell.run(cmd, input ? { input } : {}); }

/* ---------------------------------------------------------------- VFS ---- */
(function () {
  const v = new VFS();
  v.mkdir('/a');
  v.mkdir('/a/b', { parents: true });
  v.writeFile('/a/b/f.txt', 'hi');
  ok(v.isDir('/a'), 'vfs: mkdir creates dir');
  ok(v.isDir('/a/b'), 'vfs: nested dir exists');
  ok(v.isFile('/a/b/f.txt'), 'vfs: writeFile creates file');
  eq(v.readFile('/a/b/f.txt'), 'hi', 'vfs: readFile');
  v.appendFile('/a/b/f.txt', '!');
  eq(v.readFile('/a/b/f.txt'), 'hi!', 'vfs: appendFile');
  eq(v.list('/a'), ['b'], 'vfs: list dir');
  v.chdir('/a/b');
  eq(v.absolute('c'), '/a/b/c', 'vfs: absolute relative to cwd');
  eq(v.cwd, '/a/b', 'vfs: chdir');
  eq(v.absolute('..'), '/a', 'vfs: absolute with ..');
  eq(v.absolute('../..'), '/', 'vfs: absolute to root');
  eq(v.absolute('.'), '/a/b', 'vfs: absolute .');
  ok(!v.exists('/nope'), 'vfs: missing path');
  v.mkdir('/d');
  let threw = false; try { v.rmdir('/a'); } catch { threw = true; }
  ok(threw, 'vfs: rmdir refuses non-empty');
  v.remove('/a', { recursive: true });
  ok(!v.exists('/a'), 'vfs: recursive remove');

  const seeded = VFS.seed({ '/x/y.txt': 'z', '/empty/': {} });
  ok(seeded.isFile('/x/y.txt'), 'vfs: seed file');
  ok(seeded.isDir('/empty'), 'vfs: seed empty dir');
  eq(seeded.readFile('/x/y.txt'), 'z', 'vfs: seed content');
})();

/* ---------------------------------------------------------- tokenizer ---- */
(function () {
  const t = tokenize('echo hello world');
  eq(t.filter((x) => x.type === 'word').length, 3, 'tok: three words');
  const q = tokenize("echo 'a b' c");
  eq(q[1].segs[0].mode, 'sq', 'tok: single-quote mode');
  const dq = tokenize('echo "a $b"');
  eq(dq[1].segs[0].mode, 'dq', 'tok: double-quote mode');
  const ops = tokenize('a | b && c || d ; e');
  const opVals = ops.filter((x) => x.type === 'op' && x.value !== 'EOF').map((x) => x.value);
  eq(opVals, ['|', '&&', '||', ';'], 'tok: operators');
  const redir = tokenize('cat < in > out >> app');
  const rvals = redir.filter((x) => x.type === 'op' && x.value !== 'EOF').map((x) => x.value);
  eq(rvals, ['<', '>', '>>'], 'tok: redirection ops');
  const comment = tokenize('echo hi # a comment');
  eq(comment.filter((x) => x.type === 'word').map((w) => w.segs.map((s) => s.text).join('')), ['echo', 'hi'], 'tok: comment stripped');
  let threw = false; try { tokenize("echo 'unterminated"); } catch { threw = true; }
  ok(threw, 'tok: unterminated single quote throws');
  const esc = tokenize('echo a\\ b');
  eq(esc.filter((x) => x.type === 'word').length, 2, 'tok: escaped space joins word');
  // adjacent quotes form one word
  const adj = tokenize('echo foo"bar"baz');
  eq(adj.filter((x) => x.type === 'word').length, 2, 'tok: adjacent quotes = one word');
})();

/* ------------------------------------------------------------- parser ---- */
(function () {
  const ast = parse(tokenize('a | b | c'));
  eq(ast.items[0].pipeline.commands.length, 3, 'parse: pipeline of three');
  const list = parse(tokenize('a && b ; c'));
  eq(list.items.map((i) => i.op), ['first', '&&', ';'], 'parse: list operators');
  const r = parse(tokenize('cat x > y'));
  eq(r.items[0].pipeline.commands[0].redirs.length, 1, 'parse: one redirection');
  let threw = false; try { parse(tokenize('| foo')); } catch { threw = true; }
  ok(threw, 'parse: leading pipe is error');
})();

/* -------------------------------------------------------------- echo ---- */
(function () {
  const s = sh();
  eq(out(s, 'echo hello world'), 'hello world\n', 'echo: basic');
  eq(out(s, 'echo -n hi'), 'hi', 'echo: -n no newline');
  eq(out(s, 'echo'), '\n', 'echo: empty');
  eq(out(s, "echo 'a   b'"), 'a   b\n', 'echo: single quotes preserve spaces');
  eq(out(s, 'echo a   b'), 'a b\n', 'echo: bare collapses spaces');
})();

/* --------------------------------------------------------- variables ---- */
(function () {
  const s = sh();
  eq(out(s, 'X=5; echo $X'), '5\n', 'var: assign and read');
  eq(out(s, 'echo ${X}'), '5\n', 'var: brace form');
  eq(out(s, 'echo ${NOPE:-default}'), 'default\n', 'var: default value');
  eq(out(s, 'echo ${X:-default}'), '5\n', 'var: default skipped when set');
  eq(out(s, 'echo ${X:+set}'), 'set\n', 'var: alternate when set');
  eq(out(s, 'echo ${NOPE:+set}'), '\n', 'var: alternate empty when unset');
  eq(out(s, 'Y=hello; echo ${#Y}'), '5\n', 'var: length');
  eq(out(s, 'echo "$X dollars"'), '5 dollars\n', 'var: expand in double quotes');
  eq(out(s, "echo '$X'"), '$X\n', 'var: no expand in single quotes');
  eq(out(s, 'echo a$X${X}b'), 'a55b\n', 'var: concatenation');
  eq(out(s, 'echo $UNDEFINED end'), 'end\n', 'var: undefined expands empty + drops field');
  eq(out(s, 'A=1 B=2; echo $A $B'), '1 2\n', 'var: two assignments');
})();

/* ----------------------------------------------------- exit status $? ---- */
(function () {
  const s = sh();
  s.run('true');
  eq(out(s, 'echo $?'), '0\n', 'status: true -> 0');
  s.run('false');
  eq(out(s, 'echo $?'), '1\n', 'status: false -> 1');
  s.run('cat /does/not/exist');
  ok(s.status !== 0, 'status: failed cat nonzero');
  s.run('nosuchcommand');
  eq(s.status, 127, 'status: command not found -> 127');
})();

/* ------------------------------------------------- conditionals && || ---- */
(function () {
  const s = sh();
  eq(out(s, 'true && echo yes'), 'yes\n', 'cond: && runs on success');
  eq(out(s, 'false && echo yes'), '', 'cond: && skips on failure');
  eq(out(s, 'false || echo recover'), 'recover\n', 'cond: || runs on failure');
  eq(out(s, 'true || echo recover'), '', 'cond: || skips on success');
  eq(out(s, 'false || true && echo chain'), 'chain\n', 'cond: chained');
})();

/* ----------------------------------------------------------- pipes ------ */
(function () {
  const s = sh();
  eq(out(s, 'echo hello | cat'), 'hello\n', 'pipe: echo into cat');
  eq(out(s, 'cat data/fruits.txt | sort | uniq'), 'apple\nbanana\ncherry\n', 'pipe: sort | uniq');
  eq(out(s, 'cat data/fruits.txt | sort | uniq -c | sort -rn | head -1').trim(), '3 apple', 'pipe: word frequency top');
  eq(out(s, 'echo one two three | wc -w').trim(), '3', 'pipe: wc -w');
  eq(out(s, 'printf | cat', ), '', 'pipe: empty works');
  eq(out(s, 'echo abc | rev'), 'cba\n', 'pipe: rev');
  eq(out(s, 'echo HELLO | tr A-Z a-z'), 'hello\n', 'pipe: tr lowercase');
})();

/* ----------------------------------------------------- redirections ----- */
(function () {
  const s = sh();
  s.run('echo first > tmp2.txt');
  // tmp2.txt is relative to cwd /home/user
  eq(s.vfs.readFile('/home/user/tmp2.txt'), 'first\n', 'redir: > writes file');
  s.run('echo second >> tmp2.txt');
  eq(s.vfs.readFile('/home/user/tmp2.txt'), 'first\nsecond\n', 'redir: >> appends');
  eq(out(s, 'cat < tmp2.txt'), 'first\nsecond\n', 'redir: < reads file');
  s.run('echo overwrite > tmp2.txt');
  eq(s.vfs.readFile('/home/user/tmp2.txt'), 'overwrite\n', 'redir: > truncates');
  // stderr redirect
  s.run('cat /nope 2> err.txt');
  ok(s.vfs.readFile('/home/user/err.txt').includes('no such file'), 'redir: 2> captures stderr');
  // pipe + redirect combo
  s.run('cat data/fruits.txt | sort | uniq > sorted.txt');
  eq(s.vfs.readFile('/home/user/sorted.txt'), 'apple\nbanana\ncherry\n', 'redir: pipeline into file');
})();

/* --------------------------------------------------------- globbing ----- */
(function () {
  const s = sh();
  s.run('mkdir -p g');
  s.run('cd g');
  s.run('touch a.txt b.txt c.md');
  eq(out(s, 'echo *.txt').trim(), 'a.txt b.txt', 'glob: *.txt');
  eq(out(s, 'echo *').trim(), 'a.txt b.txt c.md', 'glob: * all');
  eq(out(s, 'echo ?.md').trim(), 'c.md', 'glob: ? single char');
  eq(out(s, 'echo [ab].txt').trim(), 'a.txt b.txt', 'glob: [set]');
  eq(out(s, 'echo *.nope').trim(), '*.nope', 'glob: no match stays literal');
  eq(out(s, "echo '*.txt'").trim(), '*.txt', 'glob: quotes disable globbing');
  // matcher unit
  ok(globToMatcher('a*c')('abbbc'), 'glob: matcher a*c');
  ok(!globToMatcher('a*c')('abbbd'), 'glob: matcher reject');
  ok(globToMatcher('[!x]')('a'), 'glob: negated class');
  ok(!globToMatcher('[!x]')('x'), 'glob: negated class reject');
  ok(globToMatcher('f?o')('foo'), 'glob: ? matcher');
})();

/* --------------------------------------------- command substitution ----- */
(function () {
  const s = sh();
  eq(out(s, 'echo $(echo nested)'), 'nested\n', 'subst: basic');
  eq(out(s, 'X=$(echo 42); echo $X'), '42\n', 'subst: into variable');
  eq(out(s, 'echo "today: $(echo monday)"'), 'today: monday\n', 'subst: in double quotes');
  eq(out(s, 'echo count $(cat data/fruits.txt | wc -l)').trim(), 'count 6', 'subst: pipeline inside');
  // field splitting of unquoted subst
  eq(out(s, 'echo $(echo a b c) | wc -w').trim(), '3', 'subst: unquoted splits');
})();

/* ------------------------------------------------------ cd / pwd -------- */
(function () {
  const s = sh();
  eq(out(s, 'pwd'), '/home/user\n', 'cd: initial pwd');
  s.run('cd notes');
  eq(out(s, 'pwd'), '/home/user/notes\n', 'cd: relative');
  s.run('cd ..');
  eq(out(s, 'pwd'), '/home/user\n', 'cd: parent');
  s.run('cd /etc');
  eq(out(s, 'pwd'), '/etc\n', 'cd: absolute');
  s.run('cd -');
  eq(out(s, 'pwd'), '/home/user\n', 'cd: dash returns to OLDPWD');
  s.run('cd');
  eq(out(s, 'pwd'), '/home/user\n', 'cd: no-arg goes HOME');
  const r = s.run('cd /nope');
  ok(r.code !== 0 && r.stderr.includes('no such'), 'cd: error on missing dir');
})();

/* ----------------------------------------------------------- ls --------- */
(function () {
  const s = sh();
  const lsHome = out(s, 'ls').trim().split('\n').sort();
  ok(lsHome.includes('readme.txt') && lsHome.includes('notes'), 'ls: lists cwd');
  eq(out(s, 'ls data').trim().split('\n').sort(), ['fruits.txt', 'numbers.txt'], 'ls: lists given dir');
  ok(out(s, 'ls -l data').includes('fruits.txt'), 'ls: -l long format');
  ok(out(s, 'ls -l data').split('\n')[0].startsWith('-'), 'ls: -l file marker');
  const r = s.run('ls /nope');
  ok(r.code !== 0, 'ls: missing path errors');
  // hidden files
  s.run('touch .secret');
  ok(!out(s, 'ls').includes('.secret'), 'ls: hides dotfiles');
  ok(out(s, 'ls -a').includes('.secret'), 'ls: -a shows dotfiles');
})();

/* ------------------------------------------- file ops: cp mv rm touch --- */
(function () {
  const s = sh();
  s.run('touch f1');
  ok(s.vfs.isFile('/home/user/f1'), 'touch: creates file');
  s.run('echo data > f1');
  s.run('cp f1 f2');
  eq(s.vfs.readFile('/home/user/f2'), 'data\n', 'cp: copies content');
  s.run('mv f2 f3');
  ok(!s.vfs.exists('/home/user/f2') && s.vfs.isFile('/home/user/f3'), 'mv: renames');
  s.run('rm f1 f3');
  ok(!s.vfs.exists('/home/user/f1') && !s.vfs.exists('/home/user/f3'), 'rm: removes files');
  s.run('mkdir -p d1/d2');
  ok(s.vfs.isDir('/home/user/d1/d2'), 'mkdir: -p nested');
  const r = s.run('rm d1');
  ok(r.code !== 0, 'rm: refuses dir without -r');
  s.run('rm -r d1');
  ok(!s.vfs.exists('/home/user/d1'), 'rm: -r removes dir tree');
  // cp into directory
  s.run('mkdir dest');
  s.run('echo x > a');
  s.run('cp a dest');
  eq(s.vfs.readFile('/home/user/dest/a'), 'x\n', 'cp: into directory keeps name');
})();

/* ------------------------------------------- text tools head/tail/sort -- */
(function () {
  const s = sh();
  s.run('printf > seq.txt'); // ensure path
  s.run('echo "1\n2\n3\n4\n5" > nums.txt');
  // echo with \n literal — our echo doesn't interpret \n, so build differently
  s.vfs.writeFile('/home/user/nums.txt', '1\n2\n3\n4\n5\n');
  eq(out(s, 'head -2 nums.txt'), '1\n2\n', 'head: -2');
  eq(out(s, 'tail -2 nums.txt'), '4\n5\n', 'tail: -2');
  eq(out(s, 'head -n 1 nums.txt'), '1\n', 'head: -n 1');
  eq(out(s, 'sort -n data/numbers.txt').trim().split('\n'), ['1', '2', '3', '10'], 'sort: -n numeric');
  eq(out(s, 'sort data/numbers.txt').trim().split('\n'), ['1', '10', '2', '3'], 'sort: lexical');
  eq(out(s, 'sort -rn data/numbers.txt').trim().split('\n'), ['10', '3', '2', '1'], 'sort: -rn');
  eq(out(s, 'sort -u data/fruits.txt').trim().split('\n'), ['apple', 'banana', 'cherry'], 'sort: -u unique');
})();

/* ------------------------------------------------- grep / wc / uniq ----- */
(function () {
  const s = sh();
  eq(out(s, 'grep apple data/fruits.txt').trim().split('\n').length, 3, 'grep: count matches');
  eq(out(s, 'grep -v apple data/fruits.txt').trim().split('\n').sort(), ['banana', 'banana', 'cherry'], 'grep: -v invert');
  eq(out(s, 'grep -c apple data/fruits.txt').trim(), '3', 'grep: -c count');
  eq(out(s, 'echo hello | grep -i HELLO').trim(), 'hello', 'grep: -i ignore case');
  const gr = s.run('echo nope | grep xyz');
  eq(gr.code, 1, 'grep: no match exit 1');
  eq(out(s, 'grep -n banana data/fruits.txt').split('\n')[0], '1:banana', 'grep: -n line numbers');
  eq(out(s, 'cat data/fruits.txt | wc -l').trim(), '6', 'wc: -l lines');
  eq(out(s, 'echo "a b c" | wc -w').trim(), '3', 'wc: -w words');
  eq(out(s, 'cat data/fruits.txt | sort | uniq -c').trim().split('\n').length, 3, 'uniq: -c groups');
  eq(out(s, 'cat data/fruits.txt | sort | uniq -d').trim().split('\n').sort(), ['apple', 'banana'], 'uniq: -d duplicates');
})();

/* ----------------------------------------------- test / [ builtin ------- */
(function () {
  const s = sh();
  s.run('[ -f readme.txt ]'); eq(s.status, 0, 'test: -f true');
  s.run('[ -f nope ]'); eq(s.status, 1, 'test: -f false');
  s.run('[ -d notes ]'); eq(s.status, 0, 'test: -d true');
  s.run('[ abc = abc ]'); eq(s.status, 0, 'test: string eq');
  s.run('[ abc = xyz ]'); eq(s.status, 1, 'test: string neq');
  s.run('[ 5 -gt 3 ]'); eq(s.status, 0, 'test: -gt true');
  s.run('[ 5 -lt 3 ]'); eq(s.status, 1, 'test: -lt false');
  s.run('[ -z "" ]'); eq(s.status, 0, 'test: -z empty');
  s.run('[ -n x ]'); eq(s.status, 0, 'test: -n nonempty');
  eq(out(s, '[ -f readme.txt ] && echo exists'), 'exists\n', 'test: combine with &&');
})();

/* ---------------------------------------------- env / export / unset ---- */
(function () {
  const s = sh();
  s.run('export FOO=bar');
  ok(out(s, 'env').includes('FOO=bar'), 'export: sets env');
  eq(out(s, 'echo $FOO'), 'bar\n', 'export: readable');
  s.run('unset FOO');
  eq(out(s, 'echo $FOO'), '\n', 'unset: removes var');
  // prefixed assignment visible to that command's env only
  eq(out(s, 'TEMP=xyz env | grep TEMP').trim(), 'TEMP=xyz', 'env: prefixed assignment visible');
  eq(out(s, 'echo $TEMP'), '\n', 'env: prefixed assignment not persistent');
})();

/* -------------------------------------- misc builtins: expr/seq/etc ----- */
(function () {
  const s = sh();
  eq(out(s, 'expr 3 + 4'), '7\n', 'expr: addition');
  eq(out(s, 'expr 10 / 3'), '3\n', 'expr: integer division');
  eq(out(s, 'expr 10 % 3'), '1\n', 'expr: modulo');
  eq(out(s, 'seq 1 5').trim().split('\n'), ['1', '2', '3', '4', '5'], 'seq: range');
  eq(out(s, 'seq 2 2 8').trim().split('\n'), ['2', '4', '6', '8'], 'seq: step');
  eq(out(s, 'basename /a/b/c.txt'), 'c.txt\n', 'basename: path');
  eq(out(s, 'basename /a/b/c.txt .txt'), 'c\n', 'basename: strip suffix');
  eq(out(s, 'dirname /a/b/c.txt'), '/a/b\n', 'dirname: path');
  eq(out(s, 'dirname file'), '.\n', 'dirname: no slash');
  eq(out(s, 'echo hi | rev'), 'ih\n', 'rev: reverse line');
  eq(out(s, 'printf "%s-%s\\n" a b'), 'a-b\n', 'printf: %s substitution');
  eq(out(s, 'printf "%d\\n" 42'), '42\n', 'printf: %d numeric');
  eq(out(s, 'printf "x"'), 'x', 'printf: no trailing newline');
  ok(out(s, 'help').includes('echo'), 'help: lists builtins');
})();

/* --------------------------------------------- integration workflow ----- */
(function () {
  const s = sh();
  // a small script: compute the most common fruit, store to a file, read it back
  const script = [
    'cd /home/user',
    'cat data/fruits.txt | sort | uniq -c | sort -rn | head -1 > top.txt',
    'TOP=$(cat top.txt)',
    'echo "winner:$TOP"',
  ].join('\n');
  const r = s.run(script);
  ok(r.stdout.includes('winner:') && r.stdout.includes('apple'), 'integration: pipeline + subst + var');
  ok(s.vfs.isFile('/home/user/top.txt'), 'integration: file was written');

  // building a directory tree and listing it
  const s2 = sh();
  s2.run('mkdir -p build/src build/test');
  s2.run('echo code > build/src/main.js');
  s2.run('echo spec > build/test/main.test.js');
  eq(out(s2, 'ls build').trim().split('\n').sort(), ['src', 'test'], 'integration: tree built');
  eq(out(s2, 'cat build/src/main.js'), 'code\n', 'integration: nested file content');

  // multi-statement with conditional recovery
  const s3 = sh();
  eq(out(s3, 'cd /nope || echo "fallback"; pwd'), 'fallback\n/home/user\n', 'integration: recovery + continue');
})();

/* ------------------------------------------------------- error paths ---- */
(function () {
  const s = sh();
  let r = s.run('echo "unterminated');
  ok(r.code === 2 && r.stderr.includes('unterminated'), 'error: unterminated quote reported');
  r = s.run('| nope');
  ok(r.code === 2, 'error: syntax error reported');
  r = s.run('cat missingfile');
  ok(r.code !== 0 && r.stderr.length > 0, 'error: cat missing file');
  // command substitution depth guard does not crash
  r = s.run('echo $(echo $(echo deep))');
  eq(r.stdout, 'deep\n', 'error: nested subst ok');
})();

/* ----------------------------------------------------------- report ----- */
console.log('');
if (failures.length) {
  console.log('FAILURES:');
  for (const f of failures) console.log('  ✗ ' + f);
  console.log('');
}
console.log(`shell (msh) tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
