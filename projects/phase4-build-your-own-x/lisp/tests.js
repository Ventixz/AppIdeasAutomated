'use strict';
/*
 * tests.js — unit suite for Sprig, the from-scratch Lisp.
 * Dependency-free; run with `node tests.js`.
 *
 * There is no host oracle for a Lisp, so (like the physics engine) the suite
 * leans on KNOWN RESULTS and LANGUAGE INVARIANTS: classic programs with
 * computable answers (factorial, fib, FizzBuzz, quicksort), closures that keep
 * provably-independent state, mutual recursion, macros that expand to the right
 * code, quasiquote templating, and a proper-tail-call stress test that counts
 * to a million without blowing the JS stack.
 */

const S = require('./sprig-core.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; fails.push(msg); }
}

// Run source in a FRESH interpreter and return the writeStr of the last value.
function ev(src) {
  const i = new S.Interpreter();
  return S.writeStr(i.run(src));
}
// Run source and return the raw last value.
function raw(src) { return new S.Interpreter().run(src); }
// Run and return captured display/print output.
function out(src) { const i = new S.Interpreter(); i.run(src); return i.getOutput(); }

function eq(src, expected, msg) {
  let got;
  try { got = ev(src); } catch (e) { got = 'ERROR: ' + e.message; }
  ok(got === expected, `${msg || src}\n     expected ${expected}\n     got      ${got}`);
}
function throws(src, msg) {
  let threw = false;
  try { ev(src); } catch { threw = true; }
  ok(threw, msg || `should throw: ${src}`);
}

// ─────────────────────────────────────────────────── 1. reader & literals ──
(() => {
  eq('42', '42', 'integer');
  eq('-7', '-7', 'negative integer');
  eq('3.14', '3.14', 'float');
  eq('1e3', '1000', 'exponent literal');
  eq('-0.5', '-0.5', 'negative float');
  eq('#t', '#t', 'true literal');
  eq('#f', '#f', 'false literal');
  eq('"hello"', '"hello"', 'string literal (writeStr quotes it)');
  eq("'foo", 'foo', 'quoted symbol');
  eq("'()", '()', 'empty list');
  eq("'(1 2 3)", '(1 2 3)', 'quoted list');
  eq("'(1 . 2)", '(1 . 2)', 'dotted pair');
  eq("'(1 2 . 3)", '(1 2 . 3)', 'improper list');
  eq("'(a (b c) d)", '(a (b c) d)', 'nested list');
  eq('"a\\nb"', '"a\\nb"', 'string escape round-trips');
  eq('(+ 1 2) ; a comment\n', '3', 'line comment ignored');
  eq("'[1 2 3]", '(1 2 3)', 'square brackets read as a list');
})();

// ───────────────────────────────────────────────────────── 2. arithmetic ──
(() => {
  eq('(+ 1 2 3 4)', '10', 'variadic +');
  eq('(+)', '0', '+ identity');
  eq('(* 2 3 4)', '24', 'variadic *');
  eq('(*)', '1', '* identity');
  eq('(- 10 3 2)', '5', 'left-fold -');
  eq('(- 5)', '-5', 'unary negate');
  eq('(/ 100 2 5)', '10', 'left-fold /');
  eq('(/ 4)', '0.25', 'unary reciprocal');
  eq('(modulo 13 4)', '1', 'modulo');
  eq('(modulo -7 3)', '2', 'modulo sign follows divisor');
  eq('(remainder -7 3)', '-1', 'remainder sign follows dividend');
  eq('(quotient 17 5)', '3', 'quotient');
  eq('(abs -9)', '9', 'abs');
  eq('(expt 2 10)', '1024', 'expt');
  eq('(gcd 48 36)', '12', 'gcd');
  eq('(max 3 7 2)', '7', 'max');
  eq('(min 3 7 2)', '2', 'min');
  eq('(sqrt 16)', '4', 'sqrt');
  eq('(< 1 2 3)', '#t', 'chained <');
  eq('(< 1 3 2)', '#f', 'chained < fails');
  eq('(= 2 2 2)', '#t', 'chained =');
  eq('(<= 1 1 2)', '#t', 'chained <=');
  throws('(/ 1 0)', 'division by zero throws');
  throws('(+ 1 "x")', 'adding a string throws');
})();

// ──────────────────────────────────────────── 3. define / set! / lambda ──
(() => {
  eq('(define x 10) x', '10', 'define a value');
  eq('(define x 10) (set! x 20) x', '20', 'set! mutates');
  eq('((lambda (x) (* x x)) 5)', '25', 'immediate lambda');
  eq('(define sq (lambda (x) (* x x))) (sq 9)', '81', 'named lambda via define');
  eq('(define (cube x) (* x x x)) (cube 3)', '27', 'define function shorthand');
  eq('((lambda (a b . rest) rest) 1 2 3 4)', '(3 4)', 'rest parameter');
  eq('((lambda args args) 1 2 3)', '(1 2 3)', 'all-args lambda');
  eq('((lambda (a b) (+ a b)) 3 4)', '7', 'two-arg lambda');
  throws('(set! nope 1)', 'set! on unbound throws');
  throws('((lambda (x) x) 1 2)', 'arity mismatch throws');
  throws('(undefined-var)', 'unbound variable throws');
})();

// ───────────────────────────────────── 4. if / cond / case / and / or ──
(() => {
  eq('(if #t 1 2)', '1', 'if true');
  eq('(if #f 1 2)', '2', 'if false');
  eq('(if (> 3 2) "yes" "no")', '"yes"', 'if with condition');
  eq('(if #f 1)', '()', 'if with no else → ()');
  eq("(if '() 'truthy 'falsy)", 'truthy', 'empty list is truthy (Scheme)');
  eq('(if 0 1 2)', '1', 'zero is truthy');
  eq('(cond (#f 1) (#t 2) (else 3))', '2', 'cond picks first true');
  eq('(cond (#f 1) (else 99))', '99', 'cond else');
  eq('(cond ((assq (quote b) (quote ((a 1) (b 2)))) => cadr) (else 0))', '2', 'cond => form');
  eq('(case 2 ((1) "one") ((2 3) "two-three") (else "other"))', '"two-three"', 'case matches datum');
  eq('(case 9 ((1) "one") (else "other"))', '"other"', 'case else');
  eq('(and 1 2 3)', '3', 'and returns last');
  eq('(and 1 #f 3)', '#f', 'and short-circuits');
  eq('(and)', '#t', 'empty and is #t');
  eq('(or #f #f 5)', '5', 'or returns first truthy');
  eq('(or #f #f)', '#f', 'or all false');
  eq('(or)', '#f', 'empty or is #f');
  eq('(when (> 3 2) 1 2 3)', '3', 'when runs body');
  eq('(when #f 1)', '()', 'when false → ()');
  eq('(unless #f 42)', '42', 'unless runs when false');
})();

// ───────────────────────────────────────── 5. let / let* / letrec / named ──
(() => {
  eq('(let ((a 1) (b 2)) (+ a b))', '3', 'let');
  eq('(let ((x 10)) (let ((x 20)) x))', '20', 'nested let shadows');
  eq('(let ((x 10)) (let ((y x)) (+ x y)))', '20', 'inner let sees outer');
  eq('(let* ((a 1) (b (+ a 1)) (c (+ b 1))) c)', '3', 'let* sequential');
  eq('(letrec ((ev? (lambda (n) (if (= n 0) #t (od? (- n 1))))) (od? (lambda (n) (if (= n 0) #f (ev? (- n 1)))))) (ev? 10))', '#t', 'letrec mutual recursion');
  eq('(let loop ((i 0) (acc 0)) (if (> i 5) acc (loop (+ i 1) (+ acc i))))', '15', 'named let sums 0..5');
})();

// ──────────────────────────────────────────── 6. pairs, lists, library ──
(() => {
  eq('(cons 1 2)', '(1 . 2)', 'cons makes a pair');
  eq('(cons 1 (cons 2 (quote ())))', '(1 2)', 'cons builds a list');
  eq("(car '(1 2 3))", '1', 'car');
  eq("(cdr '(1 2 3))", '(2 3)', 'cdr');
  eq("(cadr '(1 2 3))", '2', 'cadr');
  eq("(caddr '(1 2 3))", '3', 'caddr');
  eq('(list 1 2 3)', '(1 2 3)', 'list');
  eq("(length '(a b c d))", '4', 'length');
  eq("(append '(1 2) '(3 4) '(5))", '(1 2 3 4 5)', 'append');
  eq("(reverse '(1 2 3))", '(3 2 1)', 'reverse');
  eq("(list-ref '(a b c) 1)", 'b', 'list-ref');
  eq("(member 3 '(1 2 3 4))", '(3 4)', 'member');
  eq("(assoc 'b '((a 1) (b 2)))", '(b 2)', 'assoc');
  eq('(define p (cons 1 2)) (set-car! p 9) p', '(9 . 2)', 'set-car!');
  eq('(define p (cons 1 2)) (set-cdr! p 9) p', '(1 . 9)', 'set-cdr!');
  eq("(map (lambda (x) (* x x)) '(1 2 3 4))", '(1 4 9 16)', 'map');
  eq("(map + '(1 2 3) '(10 20 30))", '(11 22 33)', 'map over two lists');
  eq("(filter odd? '(1 2 3 4 5 6))", '(1 3 5)', 'filter');
  eq("(fold-left + 0 '(1 2 3 4 5))", '15', 'fold-left sum');
  eq("(fold-right cons '() '(1 2 3))", '(1 2 3)', 'fold-right rebuilds');
  eq("(reduce + 0 '(1 2 3 4))", '10', 'reduce');
  eq("(apply + '(1 2 3 4))", '10', 'apply');
  eq("(apply + 1 2 '(3 4))", '10', 'apply with leading args');
  eq("(sort '(3 1 4 1 5 9 2 6) <)", '(1 1 2 3 4 5 6 9)', 'sort');
  eq("(for-each display '(1 2 3))", '()', 'for-each returns ()');
})();

// ─────────────────────────────────────── 7. predicates & equality ──
(() => {
  eq("(null? '())", '#t', 'null? empty');
  eq("(null? '(1))", '#f', 'null? nonempty');
  eq("(pair? '(1))", '#t', 'pair?');
  eq("(pair? '())", '#f', 'pair? on nil');
  eq("(list? '(1 2 3))", '#t', 'list? proper');
  eq("(list? '(1 . 2))", '#f', 'list? improper');
  eq("(symbol? 'x)", '#t', 'symbol?');
  eq('(number? 42)', '#t', 'number?');
  eq('(string? "x")', '#t', 'string?');
  eq('(procedure? car)', '#t', 'procedure? builtin');
  eq('(procedure? (lambda (x) x))', '#t', 'procedure? lambda');
  eq("(eq? 'a 'a)", '#t', 'eq? interned symbols');
  eq("(eq? '() '())", '#t', 'eq? nil singleton');
  eq("(equal? '(1 (2 3)) '(1 (2 3)))", '#t', 'equal? deep');
  eq("(equal? '(1 2) '(1 3))", '#f', 'equal? deep mismatch');
  eq('(equal? "ab" "ab")', '#t', 'equal? strings');
  eq('(not #f)', '#t', 'not false');
  eq('(not 0)', '#f', 'not 0 is #f (0 is truthy)');
})();

// ──────────────────────────────────────── 8. strings & symbols ──
(() => {
  eq('(string-append "foo" "bar" "baz")', '"foobarbaz"', 'string-append');
  eq('(string-length "hello")', '5', 'string-length');
  eq('(substring "hello" 1 4)', '"ell"', 'substring');
  eq('(string-upcase "abc")', '"ABC"', 'string-upcase');
  eq("(symbol->string 'hello)", '"hello"', 'symbol->string');
  eq('(string->symbol "hello")', 'hello', 'string->symbol');
  eq("(eq? (string->symbol \"x\") 'x)", '#t', 'string->symbol interns');
  eq('(string->number "42")', '42', 'string->number');
  eq('(string->number "nope")', '#f', 'string->number fail → #f');
  eq('(number->string 3.5)', '"3.5"', 'number->string');
  eq('(string-split "a,b,c" ",")', '("a" "b" "c")', 'string-split');
  eq('(list->string (string->list "abc"))', '"abc"', 'string<->list round trip');
})();

// ─────────────────────────────────── 9. closures keep private state ──
(() => {
  const src = `
    (define (make-counter)
      (let ((n 0))
        (lambda () (set! n (+ n 1)) n)))
    (define c1 (make-counter))
    (define c2 (make-counter))
    (list (c1) (c1) (c1) (c2) (c1))`;
  eq(src, '(1 2 3 1 4)', 'two counters have independent private state');

  const adder = `
    (define (adder n) (lambda (x) (+ x n)))
    (define add5 (adder 5))
    (define add10 (adder 10))
    (list (add5 1) (add10 1))`;
  eq(adder, '(6 11)', 'curried adders capture their own n');
})();

// ────────────────────────────── 10. recursion: classic programs ──
(() => {
  eq('(define (fact n) (if (= n 0) 1 (* n (fact (- n 1))))) (fact 10)', '3628800', 'factorial 10');
  eq('(define (fib n) (if (< n 2) n (+ (fib (- n 1)) (fib (- n 2))))) (fib 15)', '610', 'fib 15 (tree recursion)');
  const qsort = `
    (define (quicksort lst)
      (if (or (null? lst) (null? (cdr lst)))
          lst
          (let ((pivot (car lst)) (rest (cdr lst)))
            (append
              (quicksort (filter (lambda (x) (< x pivot)) rest))
              (list pivot)
              (quicksort (filter (lambda (x) (>= x pivot)) rest))))))
    (quicksort '(3 1 4 1 5 9 2 6 5 3 5))`;
  eq(qsort, '(1 1 2 3 3 4 5 5 5 6 9)', 'quicksort written in Sprig');

  const ackermann = `
    (define (ack m n)
      (cond ((= m 0) (+ n 1))
            ((= n 0) (ack (- m 1) 1))
            (else (ack (- m 1) (ack m (- n 1))))))
    (ack 2 3)`;
  eq(ackermann, '9', 'Ackermann(2,3)');
})();

// ────────────────────────────── 11. PROPER TAIL CALLS (constant stack) ──
(() => {
  // A naive recursion would overflow the JS stack around ~10k frames. If tail
  // calls are proper, this counts to a MILLION in constant space.
  const loop = `
    (define (count-up i limit)
      (if (= i limit) i (count-up (+ i 1) limit)))
    (count-up 0 1000000)`;
  eq(loop, '1000000', 'tail-recursive loop to 1,000,000 (proves TCO)');

  // Tail-recursive accumulator sum.
  const sum = `
    (define (sum-to n acc)
      (if (= n 0) acc (sum-to (- n 1) (+ acc n))))
    (sum-to 100000 0)`;
  eq(sum, '5000050000', 'tail-recursive sum to 100,000');

  // Mutual tail recursion (even?/odd?) also runs in constant space.
  const mutual = `
    (define (my-even? n) (if (= n 0) #t (my-odd? (- n 1))))
    (define (my-odd? n) (if (= n 0) #f (my-even? (- n 1))))
    (my-even? 200000)`;
  eq(mutual, '#t', 'mutual tail recursion to 200,000');

  // A tail call through cond / and / or / when must also be proper.
  const viaCond = `
    (define (c i) (cond ((= i 500000) 'done) (else (c (+ i 1)))))
    (c 0)`;
  eq(viaCond, 'done', 'tail call through cond is proper');
})();

// ───────────────────────────────── 12. quasiquote / unquote / splicing ──
(() => {
  eq('(define x 5) `(a b ,x)', '(a b 5)', 'unquote');
  eq("(define xs '(1 2 3)) `(a ,@xs b)", '(a 1 2 3 b)', 'unquote-splicing');
  eq('(define x 5) `(x is ,x and ,(* x 2))', '(x is 5 and 10)', 'unquote expression');
  eq("`(1 2 3)", '(1 2 3)', 'quasiquote with no unquote is just a list');
  eq('(define n 2) `(outer `(inner ,(+ n 1)))', '(outer (quasiquote (inner (unquote (+ n 1)))))', 'nested quasiquote preserved');
  eq('(define a 1) (define b 2) `(,a . ,b)', '(1 . 2)', 'quasiquote dotted tail');
})();

// ──────────────────────────────────────── 13. macros (define-macro) ──
(() => {
  // A macro that swaps two variables (needs the unevaluated names).
  const swap = `
    (define-macro (swap! a b)
      \`(let ((tmp ,a)) (set! ,a ,b) (set! ,b tmp)))
    (define x 1) (define y 2)
    (swap! x y)
    (list x y)`;
  eq(swap, '(2 1)', 'swap! macro exchanges two variables');

  // A macro implementing `my-if` in terms of cond — proves macros see code.
  const myif = `
    (define-macro (my-if c t e) \`(cond (,c ,t) (else ,e)))
    (my-if (> 3 2) 'yes 'no)`;
  eq(myif, 'yes', 'my-if macro expands to cond');

  // A short-circuiting `my-and` built as a macro.
  const myand = `
    (define-macro (my-and . clauses)
      (if (null? clauses)
          #t
          (if (null? (cdr clauses))
              (car clauses)
              \`(if ,(car clauses) (my-and ,@(cdr clauses)) #f))))
    (define calls 0)
    (define (bump v) (set! calls (+ calls 1)) v)
    (define r (my-and (bump #t) (bump #f) (bump #t)))
    (list r calls)`;
  eq(myand, '(#f 2)', 'my-and macro short-circuits (3rd clause never runs)');

  // `inc!` macro that mutates in place.
  const incm = `
    (define-macro (inc! v) \`(set! ,v (+ ,v 1)))
    (define n 10) (inc! n) (inc! n) n`;
  eq(incm, '12', 'inc! macro mutates its argument variable');
})();

// ───────────────────────────────── 14. begin, nesting, output ──
(() => {
  eq('(begin 1 2 3)', '3', 'begin returns last');
  eq('(begin)', '()', 'empty begin');
  ok(out('(display "hi") (newline) (display 42)') === 'hi\n42', 'display/newline buffered output');
  ok(out("(print 'a 'b 'c)") === 'a b c\n', 'print joins with spaces + newline');
  eq('(define r 0) (for-each (lambda (x) (set! r (+ r x))) (list 1 2 3 4)) r', '10', 'for-each side effects');
})();

// ───────────────────────────────── 15. error reporting has positions ──
(() => {
  let msg = '';
  try { new S.Interpreter().run('(+ 1\n   (foo 2))'); } catch (e) { msg = e.message; }
  ok(/unbound variable: foo/.test(msg), `unbound variable names the symbol (got "${msg}")`);

  let pmsg = '';
  try { S.readAll('(+ 1 2'); } catch (e) { pmsg = e.message; }
  ok(/line \d+, column \d+/.test(pmsg), `reader error carries line & column (got "${pmsg}")`);

  let smsg = '';
  try { S.readAll('"unterminated'); } catch (e) { smsg = e.message; }
  ok(/unterminated string/.test(smsg), 'unterminated string is reported');

  throws("(car '())", 'car of () throws');
  throws('(error "boom")', 'user error throws');
})();

// ───────────────────────────────── 16. a bigger program: FizzBuzz ──
(() => {
  const fizzbuzz = `
    (define (fb n)
      (cond ((= 0 (modulo n 15)) "FizzBuzz")
            ((= 0 (modulo n 3)) "Fizz")
            ((= 0 (modulo n 5)) "Buzz")
            (else (number->string n))))
    (map fb '(1 2 3 4 5 6 10 15))`;
  eq(fizzbuzz, '("1" "2" "Fizz" "4" "Buzz" "Fizz" "Buzz" "FizzBuzz")', 'FizzBuzz 1..15 sampled');

  // Church-ish: build range then sum of squares with the library.
  const sq = `
    (define (range a b) (if (>= a b) '() (cons a (range (+ a 1) b))))
    (fold-left + 0 (map (lambda (x) (* x x)) (range 1 6)))`;
  eq(sq, '55', 'sum of squares 1..5 via range+map+fold');

  // Higher-order: compose.
  const compose = `
    (define (compose f g) (lambda (x) (f (g x))))
    (define inc (lambda (x) (+ x 1)))
    (define dbl (lambda (x) (* x 2)))
    ((compose inc dbl) 10)`;
  eq(compose, '21', 'function composition');
})();

// ───────────────────────────────────── 17. eval & homoiconicity ──
(() => {
  eq("(eval '(+ 1 2 3))", '6', 'eval runs a quoted form');
  eq("(eval (list '+ 1 2 3))", '6', 'eval a list built at runtime (code is data)');
  eq("(eval (cons '* '(2 3 4)))", '24', 'build and eval an expression');
})();

// ──────────────────────────────────────────────────────────── report ──
console.log(`\nsprig (lisp) tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('All assertions passed. ✓');
}
