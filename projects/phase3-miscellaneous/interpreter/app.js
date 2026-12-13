/*
 * app.js — browser glue for the Pascal-subset interpreter playground.
 *
 * Holds NO interpreter logic: every bit of lexing/parsing/evaluation lives in
 * interpreter-core.js (window.Interp). This file only wires the DOM to it and
 * renders output / globals / AST / tokens. It exposes the last run on
 * window.__interp for the end-to-end test.
 */
(function () {
  'use strict';
  const I = window.Interp;
  const $ = (id) => document.getElementById(id);

  const EXAMPLES = {
    'Factorial (recursion)': `PROGRAM factorials;
VAR i: INTEGER;

FUNCTION fact(n: INTEGER): INTEGER;
BEGIN
  IF n <= 1 THEN fact := 1
  ELSE fact := n * fact(n - 1)
END;

BEGIN
  i := 1;
  WHILE i <= 10 DO
  BEGIN
    writeln(i, '! = ', fact(i));
    i := i + 1
  END
END.`,
    'FizzBuzz': `PROGRAM fizzbuzz;
VAR i: INTEGER;
BEGIN
  i := 1;
  WHILE i <= 20 DO
  BEGIN
    IF (i MOD 15) = 0 THEN writeln('FizzBuzz')
    ELSE IF (i MOD 3) = 0 THEN writeln('Fizz')
    ELSE IF (i MOD 5) = 0 THEN writeln('Buzz')
    ELSE writeln(i);
    i := i + 1
  END
END.`,
    'Primes (boolean function)': `PROGRAM primes;
VAR n: INTEGER;

FUNCTION isPrime(k: INTEGER): BOOLEAN;
VAR d: INTEGER; VAR p: BOOLEAN;
BEGIN
  IF k < 2 THEN p := false
  ELSE BEGIN
    p := true; d := 2;
    WHILE (d * d <= k) AND p DO
    BEGIN
      IF (k MOD d) = 0 THEN p := false;
      d := d + 1
    END
  END;
  isPrime := p
END;

BEGIN
  n := 2;
  WHILE n < 50 DO
  BEGIN
    IF isPrime(n) THEN write(n, ' ');
    n := n + 1
  END;
  writeln()
END.`,
    'GCD + mean (Euclid)': `PROGRAM gcddemo;
VAR a, b: INTEGER; VAR mean: REAL;

FUNCTION gcd(x, y: INTEGER): INTEGER;
BEGIN
  IF y = 0 THEN gcd := x ELSE gcd := gcd(y, x MOD y)
END;

BEGIN
  a := 1071; b := 462;
  writeln('gcd(', a, ', ', b, ') = ', gcd(a, b));
  mean := (a + b) / 2;
  writeln('mean = ', mean)
END.`,
    'Types & operators': `PROGRAM types;
VAR i: INTEGER; r: REAL; flag: BOOLEAN; name: STRING;
BEGIN
  i := 7 DIV 2;             { integer division truncates }
  r := 7 / 2;              { real division }
  flag := (i < r) AND NOT (i = 0);
  name := 'result';
  writeln(name, ': i=', i, ' r=', r, ' flag=', flag)
END.`,
  };

  function render(result) {
    const out = $('output');
    out.classList.remove('error');
    out.textContent = result.output.length ? result.output : '(no output)';
    // globals
    const g = Object.entries(result.globals);
    $('globals').textContent = g.length ? g.map(([k, v]) => `${k} = ${v}`).join('\n') : '(no global variables)';
  }

  function renderInspectors(src) {
    // tokens
    try {
      const toks = I.tokenize(src);
      $('tokens').textContent = toks.map((t) =>
        `${String(t.line).padStart(3)}:${String(t.column).padStart(3)}  ${t.type.padEnd(14)} ${t.value === null ? '' : JSON.stringify(t.value)}`
      ).join('\n');
    } catch (e) { $('tokens').textContent = e.name + ': ' + e.message; }
    // ast
    try {
      const tree = I.analyze(src);
      $('ast').textContent = astToString(tree, 0);
    } catch (e) { $('ast').textContent = e.name + ': ' + e.message; }
  }

  function astToString(node, depth) {
    const pad = '  '.repeat(depth);
    if (node == null) return pad + '·';
    const name = node.constructor.name;
    const L = [];
    switch (name) {
      case 'Program': L.push(`${pad}Program ${node.name}`); L.push(astToString(node.block, depth + 1)); break;
      case 'Block': L.push(`${pad}Block`); node.declarations.forEach((d) => L.push(astToString(d, depth + 1))); L.push(astToString(node.compound, depth + 1)); break;
      case 'VarDecl': L.push(`${pad}VarDecl ${node.varNode.name}: ${node.typeNode.value}`); break;
      case 'ProcDecl': L.push(`${pad}Proc ${node.name}(${node.params.map((p) => p.varNode.name + ':' + p.typeNode.value).join(', ')})`); L.push(astToString(node.block, depth + 1)); break;
      case 'FuncDecl': L.push(`${pad}Func ${node.name}(${node.params.map((p) => p.varNode.name + ':' + p.typeNode.value).join(', ')}): ${node.returnType.value}`); L.push(astToString(node.block, depth + 1)); break;
      case 'Compound': L.push(`${pad}Compound`); node.children.forEach((c) => L.push(astToString(c, depth + 1))); break;
      case 'Assign': L.push(`${pad}Assign ${node.left.name} :=`); L.push(astToString(node.right, depth + 1)); break;
      case 'If': L.push(`${pad}If`); L.push(astToString(node.cond, depth + 1)); L.push(`${pad}  then`); L.push(astToString(node.thenBranch, depth + 2)); if (node.elseBranch) { L.push(`${pad}  else`); L.push(astToString(node.elseBranch, depth + 2)); } break;
      case 'While': L.push(`${pad}While`); L.push(astToString(node.cond, depth + 1)); L.push(astToString(node.body, depth + 1)); break;
      case 'Write': L.push(`${pad}${node.newline ? 'Writeln' : 'Write'}`); node.args.forEach((a) => L.push(astToString(a, depth + 1))); break;
      case 'ProcCall': L.push(`${pad}Call ${node.name}`); node.args.forEach((a) => L.push(astToString(a, depth + 1))); break;
      case 'FuncCall': L.push(`${pad}FuncCall ${node.name}`); node.args.forEach((a) => L.push(astToString(a, depth + 1))); break;
      case 'BinOp': L.push(`${pad}BinOp ${node.op.value}`); L.push(astToString(node.left, depth + 1)); L.push(astToString(node.right, depth + 1)); break;
      case 'UnaryOp': L.push(`${pad}Unary ${node.op.value}`); L.push(astToString(node.operand, depth + 1)); break;
      case 'Num': L.push(`${pad}Num ${node.value}${node.isReal ? ' (real)' : ''}`); break;
      case 'Str': L.push(`${pad}Str ${JSON.stringify(node.value)}`); break;
      case 'Bool': L.push(`${pad}Bool ${node.value}`); break;
      case 'NoOp': L.push(`${pad}NoOp`); break;
      default: L.push(`${pad}${name}`);
    }
    return L.join('\n');
  }

  function doRun() {
    const src = $('source').value;
    const status = $('status');
    renderInspectors(src);
    try {
      const result = I.run(src);
      render(result);
      window.__interp = { ok: true, result };
      status.textContent = 'ran ok';
      status.className = 'status ok';
    } catch (e) {
      const out = $('output');
      out.classList.add('error');
      out.textContent = (e.name || 'Error') + ': ' + (e.message || String(e));
      $('globals').textContent = '(error)';
      window.__interp = { ok: false, error: { name: e.name, message: e.message, kind: e.kind, line: e.line, column: e.column } };
      status.textContent = (e.kind || 'Error') + ' error';
      status.className = 'status err';
    }
  }

  function initTabs() {
    document.querySelectorAll('.tabs button').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tabs button').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.insp').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        $('tab-' + btn.dataset.tab).classList.add('active');
      });
    });
  }

  function initExamples() {
    const sel = $('examples');
    Object.keys(EXAMPLES).forEach((name) => {
      const o = document.createElement('option');
      o.value = name; o.textContent = name; sel.appendChild(o);
    });
    sel.addEventListener('change', () => { $('source').value = EXAMPLES[sel.value]; doRun(); });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initTabs();
    initExamples();
    $('source').value = EXAMPLES['Factorial (recursion)'];
    $('run').addEventListener('click', doRun);
    $('clear').addEventListener('click', () => { $('output').textContent = ''; $('output').classList.remove('error'); });
    $('source').addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doRun(); }
    });
    doRun();
  });

  // expose for tooling / tests
  window.__playground = { run: doRun, examples: EXAMPLES };
})();
