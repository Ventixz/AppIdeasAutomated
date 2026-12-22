'use strict';
/*
 * script.js — the browser playground for Sprig. Pure DOM, no bundler.
 * Uses window.Sprig from sprig-core.js (the same engine the tests exercise).
 */

(function () {
  const S = window.Sprig;

  const $ = (id) => document.getElementById(id);
  const inputEl = $('input');
  const outputEl = $('output');
  const resultEl = $('result');
  const errorEl = $('error');
  const statusEl = $('status');
  const examplesEl = $('examples');
  const replLog = $('repl-log');
  const replInput = $('repl-input');

  // A single interpreter shared by the editor and the REPL, so defines persist.
  let interp = new S.Interpreter();

  const EXAMPLES = {
    counters: `; Closures keep private, independent state.
(define (make-counter)
  (let ((n 0))
    (lambda () (set! n (+ n 1)) n)))

(define c1 (make-counter))
(define c2 (make-counter))
(print "c1:" (c1) (c1) (c1))
(print "c2:" (c2))
(print "c1:" (c1))`,

    quicksort: `; A quicksort written in Sprig itself.
(define (quicksort lst)
  (if (or (null? lst) (null? (cdr lst)))
      lst
      (let ((pivot (car lst)) (rest (cdr lst)))
        (append
          (quicksort (filter (lambda (x) (<  x pivot)) rest))
          (list pivot)
          (quicksort (filter (lambda (x) (>= x pivot)) rest))))))

(quicksort '(3 1 4 1 5 9 2 6 5 3 5))`,

    fizzbuzz: `; FizzBuzz via cond + map.
(define (fb n)
  (cond ((= 0 (modulo n 15)) "FizzBuzz")
        ((= 0 (modulo n 3))  "Fizz")
        ((= 0 (modulo n 5))  "Buzz")
        (else (number->string n))))

(map fb '(1 2 3 4 5 6 7 8 9 10 11 12 13 14 15))`,

    macro: `; A macro sees unevaluated code. swap! exchanges two variables.
(define-macro (swap! a b)
  \`(let ((tmp ,a)) (set! ,a ,b) (set! ,b tmp)))

(define x 1)
(define y 2)
(swap! x y)
(print "x =" x " y =" y)

; my-and: a short-circuiting macro built from scratch
(define-macro (my-and . cs)
  (cond ((null? cs) #t)
        ((null? (cdr cs)) (car cs))
        (else \`(if ,(car cs) (my-and ,@(cdr cs)) #f))))
(print "my-and:" (my-and (> 3 2) (< 1 5) 'ok))`,

    quasiquote: `; Quasiquote builds code/data templates.
(define name 'world)
(define xs '(1 2 3))

(print "unquote:        " \`(hello ,name))
(print "splicing:       " \`(before ,@xs after))
(print "expression:     " \`(sum is ,(+ 1 2 3)))`,

    tailcall: `; Proper tail calls: this loops a MILLION times in constant stack.
(define (count-up i limit)
  (if (= i limit) i (count-up (+ i 1) limit)))

(count-up 0 1000000)`,

    higherorder: `; Classic higher-order functions.
(define (compose f g) (lambda (x) (f (g x))))
(define (range a b) (if (>= a b) '() (cons a (range (+ a 1) b))))

(define inc (lambda (x) (+ x 1)))
(define sqr (lambda (x) (* x x)))

(print "map:   " (map sqr (range 1 8)))
(print "filter:" (filter even? (range 1 11)))
(print "fold:  " (fold-left + 0 (range 1 101)))
(print "compose:" ((compose sqr inc) 4))`,

    error: `; An error reports a precise message.
(define (f x) (g x))   ; g is never defined
(f 10)`,
  };

  function renderExamples() {
    for (const name of Object.keys(EXAMPLES)) {
      const b = document.createElement('button');
      b.textContent = name;
      b.addEventListener('click', () => {
        inputEl.value = EXAMPLES[name];
        runProgram();
      });
      examplesEl.appendChild(b);
    }
  }

  // Evaluate the whole editor buffer in a FRESH interpreter (so Run is a clean
  // slate), then adopt that interpreter for the REPL.
  function runProgram() {
    const src = inputEl.value;
    interp = new S.Interpreter();
    errorEl.textContent = '';
    resultEl.classList.remove('is-error');
    try {
      const forms = S.readAll(src);
      let last = S.NIL;
      for (const f of forms) last = interp.evalForm(f);
      outputEl.textContent = interp.getOutput();
      resultEl.textContent = last === S.NIL ? '()' : S.writeStr(last);
      statusEl.textContent = `ok — ${forms.length} form${forms.length === 1 ? '' : 's'} evaluated`;
      statusEl.className = 'status ok';
    } catch (e) {
      outputEl.textContent = interp.getOutput();
      resultEl.textContent = '';
      errorEl.textContent = (e && e.message) ? e.message : String(e);
      resultEl.classList.add('is-error');
      statusEl.textContent = 'error';
      statusEl.className = 'status err';
    }
  }

  function logRepl(cls, text) {
    const div = document.createElement('div');
    div.className = 'entry ' + cls;
    div.textContent = text;
    replLog.appendChild(div);
    replLog.scrollTop = replLog.scrollHeight;
  }

  function runRepl() {
    const src = replInput.value.trim();
    if (!src) return;
    logRepl('in', src);
    try {
      interp.clearOutput();
      const forms = S.readAll(src);
      let last = S.NIL;
      for (const f of forms) last = interp.evalForm(f);
      const disp = interp.getOutput();
      if (disp) logRepl('disp', disp.replace(/\n$/, ''));
      logRepl('out', last === S.NIL ? '()' : S.writeStr(last));
    } catch (e) {
      logRepl('rerr', (e && e.message) ? e.message : String(e));
    }
    replInput.value = '';
  }

  // wire up
  $('btn-run').addEventListener('click', runProgram);
  $('btn-clear').addEventListener('click', () => {
    inputEl.value = '';
    outputEl.textContent = '';
    resultEl.textContent = '';
    errorEl.textContent = '';
    statusEl.textContent = '';
    statusEl.className = 'status';
  });
  $('btn-repl').addEventListener('click', runRepl);
  replInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') runRepl(); });
  // Ctrl/Cmd-Enter in the editor runs it
  inputEl.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runProgram(); }
  });

  renderExamples();
  inputEl.value = EXAMPLES.counters;
  runProgram();

  // Hooks for the e2e harness.
  window.__run = runProgram;
  window.__repl = (src) => { replInput.value = src; runRepl(); };
  window.__state = () => ({
    output: outputEl.textContent,
    result: resultEl.textContent,
    error: errorEl.textContent,
    status: statusEl.textContent,
  });
})();
