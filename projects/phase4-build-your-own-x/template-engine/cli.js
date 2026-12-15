#!/usr/bin/env node
/*
 * cli.js — render a template from the command line.
 *
 * Usage:
 *   node cli.js <template-file> [--data data.json] [--no-escape]
 *   node cli.js --string "<src>" [--data data.json] [--set key=value ...]
 *   echo '{"name":"Ada"}' | node cli.js tpl.html --data -
 *   node cli.js --demo
 *
 * Options:
 *   --data <file>     JSON file providing the render context ("-" = stdin)
 *   --set k=v         set a single string context key (repeatable)
 *   --no-escape       disable HTML autoescaping
 *   --include <f>     register another template file as an includable partial;
 *                     its include-name is the file's basename without extension
 *                     (repeatable)
 *   --demo            render a built-in demo template and exit
 *   -h, --help        show this help
 *
 * No dependencies — just Node's fs.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Environment } = require('./template-core.js');

function usage() {
  console.log(`template-engine — render a template with a JSON context

Usage:
  node cli.js <template-file> [--data data.json] [--no-escape]
  node cli.js --string "<src>" [--data data.json] [--set key=value ...]
  node cli.js --demo

Options:
  --data <file>    JSON context file ("-" reads stdin)
  --set k=v        set one string context key (repeatable)
  --include <f>    register <f> as a partial (name = basename without ext)
  --no-escape      disable HTML autoescaping
  --demo           render a built-in demo and exit
  -h, --help       this help`);
}

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch (e) { return ''; }
}

const DEMO_TEMPLATE = `<h1>{{ title | upper }}</h1>
{% if users | length %}
<ul>
{% for u in users %}
  <li>{{ loop.index }}. {{ u.name }}{% if u.admin %} <strong>(admin)</strong>{% endif %}</li>
{% endfor %}
</ul>
<p>{{ users | length }} user(s). First up: {{ users | first | json }}.</p>
{% else %}
<p>No users yet.</p>
{% endif %}`;

const DEMO_DATA = {
  title: 'project team',
  users: [
    { name: 'Ada Lovelace', admin: true },
    { name: '<script>bad</script>', admin: false },
    { name: 'Grace Hopper', admin: false },
  ],
};

function main(argv) {
  const args = argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) { usage(); process.exit(args.length === 0 ? 1 : 0); }

  let source = null;
  let fromString = false;
  let dataFile = null;
  let autoescape = true;
  const sets = {};
  const includes = [];

  if (args.includes('--demo')) {
    const env = new Environment();
    process.stdout.write(env.renderString(DEMO_TEMPLATE, DEMO_DATA) + '\n');
    return 0;
  }

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--string') { fromString = true; source = args[++i]; }
    else if (a === '--data') { dataFile = args[++i]; }
    else if (a === '--no-escape') { autoescape = false; }
    else if (a === '--include') { includes.push(args[++i]); }
    else if (a === '--set') {
      const kv = args[++i] || '';
      const eq = kv.indexOf('=');
      if (eq === -1) { console.error(`--set expects key=value, got "${kv}"`); return 2; }
      sets[kv.slice(0, eq)] = kv.slice(eq + 1);
    } else if (!a.startsWith('-') && source == null && !fromString) {
      source = fs.readFileSync(a, 'utf8');
    } else {
      console.error(`Unknown or misplaced argument: ${a}`);
      return 2;
    }
  }

  if (source == null) { console.error('No template provided.'); usage(); return 2; }

  // Build context
  let context = {};
  if (dataFile) {
    const raw = dataFile === '-' ? readStdin() : fs.readFileSync(dataFile, 'utf8');
    try { context = JSON.parse(raw); } catch (e) { console.error('Invalid JSON data: ' + e.message); return 2; }
  }
  Object.assign(context, sets);

  const env = new Environment({ autoescape });
  for (const inc of includes) {
    const name = path.basename(inc).replace(/\.[^.]+$/, '');
    env.register(name, fs.readFileSync(inc, 'utf8'));
  }

  try {
    process.stdout.write(env.renderString(source, context));
    if (!source.endsWith('\n')) process.stdout.write('\n');
  } catch (e) {
    console.error('Render error: ' + e.message);
    return 1;
  }
  return 0;
}

if (require.main === module) process.exit(main(process.argv));
module.exports = { main };
