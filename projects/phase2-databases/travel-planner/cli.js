#!/usr/bin/env node
/*
 * cli.js — a terminal travel planner backed by a JSON "database" file.
 *
 * The same engine as the browser UI (planner-core.js). A trip lives in a JSON
 * file (default ./trip.json, override with --file PATH). You describe the trip,
 * then `plan` generates the day-by-day itinerary.
 *
 *   node cli.js new --name "Euro trip" --start 2026-06-01 --nights 6 \
 *        --cities "Paris:2, Rome:1" --budget 3000 \
 *        --interests "art:3, food:2, history:2" --hours 8
 *   node cli.js show                      # print the stored trip
 *   node cli.js plan                      # generate + print the itinerary (text)
 *   node cli.js plan --format md          # markdown
 *   node cli.js plan --format csv --out itinerary.csv
 *   node cli.js plan --format json
 *   node cli.js cities                    # list the cities the catalogue knows
 *   node cli.js set --budget 2500         # tweak a field and re-plan
 */
'use strict';

const fs = require('fs');
const path = require('path');
const P = require('./planner-core.js');

/* ---- args ---------------------------------------------------------------- */
function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { flags[key] = true; }
      else { flags[key] = next; i++; }
    } else positionals.push(a);
  }
  return { positionals, flags };
}

function parseCities(s) {
  // "Paris:2, Rome:1" or "Paris, Rome"
  return String(s).split(',').map((part) => {
    const [name, w] = part.split(':').map((x) => x.trim());
    const city = { name };
    if (w != null && w !== '') city.weight = parseInt(w, 10);
    return city;
  });
}
function parseInterests(s) {
  const out = {};
  if (!s || s === true) return out;
  for (const part of String(s).split(',')) {
    const [tag, w] = part.split(':').map((x) => x.trim());
    if (tag) out[tag] = w != null && w !== '' ? Number(w) : 1;
  }
  return out;
}

/* ---- store --------------------------------------------------------------- */
function storePath(flags) { return path.resolve(flags.file || 'trip.json'); }
function load(flags) {
  const p = storePath(flags);
  if (!fs.existsSync(p)) return null;
  return P.deserializeTrip(fs.readFileSync(p, 'utf8'));
}
function save(trip, flags) {
  fs.writeFileSync(storePath(flags), P.serializeTrip(trip) + '\n');
}
function requireTrip(flags) {
  const t = load(flags);
  if (!t) { console.error('No trip found at ' + storePath(flags) + '. Create one with `new`.'); process.exit(1); }
  return t;
}

/* ---- commands ------------------------------------------------------------ */
function cmdNew(flags) {
  const trip = {
    name: flags.name === true || flags.name == null ? 'My trip' : flags.name,
    startDate: flags.start,
    nights: parseInt(flags.nights, 10),
    cities: flags.cities ? parseCities(flags.cities) : [],
    budget: flags.budget != null ? String(flags.budget) : '0',
    interests: parseInterests(flags.interests),
    dailyHours: flags.hours != null ? Number(flags.hours) : 8,
  };
  P.normaliseTrip(trip); // validate before writing
  save(trip, flags);
  console.log('Saved trip to ' + storePath(flags) + '.');
  cmdShow(flags);
}

function cmdSet(flags) {
  const trip = requireTrip(flags);
  if (flags.name != null && flags.name !== true) trip.name = flags.name;
  if (flags.start != null && flags.start !== true) trip.startDate = flags.start;
  if (flags.nights != null && flags.nights !== true) trip.nights = parseInt(flags.nights, 10);
  if (flags.cities != null && flags.cities !== true) trip.cities = parseCities(flags.cities);
  if (flags.budget != null && flags.budget !== true) { trip.budget = String(flags.budget); delete trip.budgetIsCents; }
  if (flags.interests != null && flags.interests !== true) trip.interests = parseInterests(flags.interests);
  if (flags.hours != null && flags.hours !== true) trip.dailyHours = Number(flags.hours);
  P.normaliseTrip(trip);
  save(trip, flags);
  console.log('Updated.');
  cmdShow(flags);
}

function cmdShow(flags) {
  const t = P.normaliseTrip(requireTrip(flags));
  console.log(t.name);
  console.log('  start   ' + P.formatDate(t.startEpoch) + '  (' + t.nights + ' nights, ' + (t.nights + 1) + ' days)');
  console.log('  cities  ' + t.cities.map((c) => c.name + ' x' + c.weight).join(', '));
  console.log('  budget  ' + P.formatMoney(t.budgetCents));
  console.log('  hours   ' + t.dailyHours + ' / full day');
  const ints = Object.keys(t.interests);
  console.log('  interests ' + (ints.length ? ints.map((k) => k + ':' + t.interests[k]).join(', ') : '(none)'));
}

function cmdPlan(flags) {
  const trip = requireTrip(flags);
  const result = P.plan(trip);
  const fmt = (flags.format || 'text').toLowerCase();
  let out;
  if (fmt === 'json') out = JSON.stringify(result, null, 2);
  else if (fmt === 'csv') out = P.renderCsv(result);
  else if (fmt === 'md' || fmt === 'markdown') out = P.renderMarkdown(result);
  else out = P.renderText(result);
  if (flags.out && flags.out !== true) {
    fs.writeFileSync(path.resolve(flags.out), out + (fmt === 'csv' || fmt === 'json' ? '\n' : '\n'));
    console.log('Wrote ' + fmt + ' itinerary to ' + path.resolve(flags.out) + '.');
  } else {
    console.log(out);
  }
}

function cmdCities(flags) {
  const cat = P.sampleCatalogue();
  const cities = P.citiesInCatalogue(cat);
  console.log('Catalogue cities (' + cities.length + '):');
  for (const city of cities) {
    const n = cat.filter((a) => a.city === city).length;
    console.log('  ' + city + '  — ' + n + ' activities');
  }
}

function usage() {
  console.log([
    'Travel Planner — generate a day-by-day itinerary from your trip details.',
    '',
    'Usage: node cli.js <command> [options]',
    '',
    'Commands:',
    '  new     create a trip        --name --start YYYY-MM-DD --nights N',
    '                               --cities "Paris:2, Rome:1" --budget 3000',
    '                               --interests "art:3, food:2" --hours 8',
    '  set     change fields and re-save (same flags as new)',
    '  show    print the stored trip',
    '  plan    generate the itinerary   --format text|md|csv|json  --out FILE',
    '  cities  list the cities the catalogue knows',
    '',
    'Global:  --file PATH   use a specific store file (default ./trip.json)',
  ].join('\n'));
}

/* ---- main ---------------------------------------------------------------- */
function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];
  try {
    switch (cmd) {
      case 'new': return cmdNew(flags);
      case 'set': return cmdSet(flags);
      case 'show': return cmdShow(flags);
      case 'plan': return cmdPlan(flags);
      case 'cities': return cmdCities(flags);
      case undefined:
      case 'help':
      case '--help': return usage();
      default:
        console.error('Unknown command: ' + cmd + '\n');
        usage();
        process.exit(1);
    }
  } catch (e) {
    console.error('Error: ' + e.message);
    process.exit(1);
  }
}
main();
