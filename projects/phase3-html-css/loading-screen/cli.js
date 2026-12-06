#!/usr/bin/env node
/*
 * cli.js — a terminal loading screen driven by the same engine as the web demo.
 *
 * Simulates preloading a handful of weighted "assets" over fake network delays,
 * drawing a live progress bar with an ETA. The point is that loader-core.js does
 * not care whether its output lands in a <div> or a TTY.
 *
 *   node cli.js                 # run the default simulated load
 *   node cli.js --fast          # smaller delays
 *   node cli.js --bar 40        # wider progress bar
 *   node cli.js --help
 */
'use strict';
var L = require('./loader-core.js');

function parseArgs(argv) {
  var o = { fast: false, width: 28, min: 600 };
  for (var i = 2; i < argv.length; i++) {
    var a = argv[i];
    if (a === '--fast') o.fast = true;
    else if (a === '--bar') o.width = parseInt(argv[++i], 10) || o.width;
    else if (a === '--min') o.min = parseInt(argv[++i], 10) || 0;
    else if (a === '--help' || a === '-h') o.help = true;
  }
  return o;
}

function help() {
  console.log([
    'Loading-screen CLI demo',
    '',
    'Usage: node cli.js [--fast] [--bar <width>] [--min <ms>]',
    '',
    '  --fast        shorter simulated delays',
    '  --bar <n>     progress bar width in characters (default 28)',
    '  --min <ms>    minimum on-screen time before "done" (default 600)',
    '  --help, -h    this message'
  ].join('\n'));
}

function draw(screen, label) {
  var bar = L.renderBar(screen.value(), WIDTH);
  var eta = screen.etaText();
  var line = bar + '   ETA ' + pad(eta, 6) + '   ' + label;
  if (process.stdout.isTTY) {
    process.stdout.write('\r' + line + '   ');
  } else {
    // non-TTY (piped/CI): print milestones instead of redrawing a line
    if (screen.percent() !== lastLogged) { console.log(line); lastLogged = screen.percent(); }
  }
}
function pad(s, n) { s = '' + s; while (s.length < n) s += ' '; return s; }

var opts = parseArgs(process.argv);
if (opts.help) { help(); process.exit(0); }

var WIDTH = opts.width;
var lastLogged = -1;
var scale = opts.fast ? 0.4 : 1;

// Weighted assets: the hero image is the heavy one, so finishing it should move
// the bar a lot more than finishing a tiny JSON config.
var ASSETS = [
  { id: 'fonts.woff2', weight: 1, ms: 300 },
  { id: 'app.js', weight: 2, ms: 600 },
  { id: 'hero.jpg', weight: 4, ms: 1100 },
  { id: 'styles.css', weight: 1, ms: 250 },
  { id: 'config.json', weight: 1, ms: 180 }
];

var screen = new L.LoadingScreen({ minDisplayMs: opts.min, rate: 0.25 });
var currentLabel = 'starting…';

var tasks = ASSETS.map(function (a) {
  return {
    id: a.id,
    weight: a.weight,
    run: function (report) {
      // stream a little sub-progress so even a single big asset animates
      var steps = 5, done = 0;
      return new Promise(function (resolve) {
        currentLabel = 'loading ' + a.id;
        var iv = setInterval(function () {
          done++;
          report(done / steps);
          if (done >= steps) { clearInterval(iv); resolve(a.id); }
        }, (a.ms * scale) / steps);
      });
    }
  };
});

// Animation clock: advance the smoother ~60fps independent of task timing.
var last = Date.now();
var frame = setInterval(function () {
  var now = Date.now();
  screen.tick(now - last);
  last = now;
  draw(screen, currentLabel);
}, 1000 / 60);

screen.on('loaded', function () { currentLabel = 'finalizing…'; });
screen.on('hide', function () {
  clearInterval(frame);
  draw(screen, 'done');
  if (process.stdout.isTTY) process.stdout.write('\n');
  console.log('\n✓ Loaded ' + ASSETS.length + ' assets in ' +
    L.formatDuration(screen.elapsedMs) + ' (min-display ' + opts.min + 'ms).');
  process.exit(0);
});

L.runTasks(tasks, { tracker: screen.tracker });
