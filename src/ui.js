import { stringify } from 'lossless-json';
import { analyze } from './analyze.js';
import { shift, fyOfDate } from './normalize.js';

const $ = id => document.getElementById(id);
// all text goes in as text nodes, so data can never run as HTML
function h(tag, props = {}, ...kids) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return el;
}

const GLOSSARY = {
  'financial year': 'In India, 1 April to 31 March.',
  accounts: 'The yearly financial statements a company files.',
  'annual return': 'A yearly form about the company, such as who owns and runs it. Not a return on investment.',
  capital: 'Money put into the company in return for ownership.',
  incorporated: 'Legally formed and registered as a company.',
  'loan registered': 'The loan was recorded with the company registry. The money may have arrived on a different date.',
};
const pattern = new RegExp(`\\b(${Object.keys(GLOSSARY).join('|')})(s?)\\b`, 'gi');
function terms(text) {
  const out = [], seen = new Set();
  let at = 0;
  for (const m of text.matchAll(pattern)) {
    const key = m[1].toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const b = h('button', { type: 'button', className: 'term' }, m[0]);
    b.dataset.tip = GLOSSARY[key];
    out.push(text.slice(at, m.index), b);
    at = m.index + m[0].length;
  }
  return [...out, text.slice(at)];
}

function showTip(el) {
  const tip = $('tip'), box = el.getBoundingClientRect();
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  tip.style.left = `${Math.max(8, Math.min(box.left, document.documentElement.clientWidth - tip.offsetWidth - 8)) + scrollX}px`;
  tip.style.top = `${box.bottom + 6 + scrollY}px`;
}
for (const type of ['pointerover', 'focusin', 'click'])
  document.addEventListener(type, e => e.target.closest?.('.term') ? showTip(e.target.closest('.term')) : type === 'click' && ($('tip').hidden = true));
for (const type of ['pointerout', 'focusout'])
  document.addEventListener(type, e => { if (e.pointerType !== 'touch' && e.target.closest?.('.term')) $('tip').hidden = true; });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('tip').hidden = true; });

// exact rupees: Indian grouping, plus lakh or crore by moving the decimal point
function money(v) {
  const n = v === undefined ? null : shift(v);
  if (n === null) return v === undefined ? 'not given' : `${v} (as written)`;
  const [whole, frac] = n.replace('-', '').split('.');
  const grouped = whole.length > 3 ? whole.slice(0, -3).replace(/\B(?=(\d\d)+$)/g, ',') + ',' + whole.slice(-3) : whole;
  const sign = n.startsWith('-') ? '−' : '';
  const [places, unit] = whole.length > 7 ? [-7, 'crore'] : [-5, 'lakh'];
  const short = whole.length > 5 ? ` (${shift(n.replace('-', ''), places)} ${unit})` : '';
  return `${sign}₹${grouped}${frac ? '.' + frac : ''}${short}`;
}
const niceDate = r => r.dated ? new Date(r.filed + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'date unknown';
const count = v => /^\d+$/.test(v) ? Number(v).toLocaleString('en-IN') : v ?? 'an unstated number of';

function sentence(r) {
  const who = r.name ?? 'A person not named', lender = r.lender ?? 'a lender not named';
  return ({
    'Incorporation': `The company was incorporated. Directors: ${[].concat(r.directors ?? 'not given').join(', ')}. Capital: ${money(r.capital_inr)}.`,
    'Annual return': `Annual return filed. Shareholders: ${count(r.shareholders)}.`,
    'Share allotment': `Issued ${count(r.shares)} new shares and raised ${money(r.raised_inr)}.`,
    'Loan registered': `Loan registered. Lender: ${lender}. Amount: ${money(r.amount_inr)}.`,
    'Loan repaid': `Loan from ${lender} recorded as repaid: ${money(r.amount_inr)}.`,
    'Director joined': `${who} joined as a director.`,
    'Director left': `${who} stopped being a director.`,
  })[r.form] ?? `Filing of type “${r.form ?? 'not given'}”.`;
}

const TITLES = {
  duplicate: 'Entered twice', conflict: 'Same ID, different details', possible_duplicate: 'Possible double entry',
  big_change: 'Very large jump or fall in revenue', repaid_before_loan: 'Loan dates in an odd order',
  revised: 'Accounts filed more than once', missing_accounts: 'Accounts not in this file',
  missing_return: 'Annual returns not in this file', part_year: 'First year is shorter', negative_revenue: 'Negative revenue',
  bad_date: 'Dates that could not be read', bad_unit: 'Unknown money unit', bad_number: 'Numbers that could not be read',
  bad_year: 'Financial year not readable', unknown_form: 'Unfamiliar filing types', future_date: 'Dates in the future',
  before_incorporation: 'Dated before the company existed', not_a_record: 'Unreadable entries',
};

// underline a term only the first time in each section (and in each collapsible group)
function dedupe() {
  let section = new Set();
  const groups = new Map();
  for (const block of $('story').children) {
    if (block.id) section = new Set();
    for (const b of block.querySelectorAll('.term')) {
      const box = b.closest('details');
      const seen = box ? groups.get(box) ?? groups.set(box, new Set()).get(box) : section;
      if (seen.has(b.dataset.tip)) b.replaceWith(b.textContent);
      else seen.add(b.dataset.tip);
    }
  }
}

function paged(items, size, render) {
  const box = h('div'), more = h('button', { type: 'button' }, 'Show more');
  let at = 0;
  const next = () => { more.before(...items.slice(at, at += size).map(render)); more.hidden = at >= items.length; };
  box.append(more); more.onclick = () => { next(); dedupe(); }; next();
  return box;
}

function render(d) {
  const withAccounts = d.years.filter(y => y.used);
  const max = key => Math.max(1, ...withAccounts.map(y => Math.abs(Number(y.used[key])) || 0));
  const maxes = { revenue: max('revenue'), profit: max('profit') };
  const isLoss = v => String(v).startsWith('-');
  const losses = withAccounts.filter(y => isLoss(y.used.profit)).map(y => y.fy);
  const first = withAccounts.find(y => !y.partYear), last = withAccounts.at(-1);
  const lead = !last ? 'This file has no accounts, so there is no revenue or profit to show.'
    : `${first && first !== last ? `Revenue was ${money(first.used.revenue)} in ${first.fy} and ${money(last.used.revenue)} in ${last.fy}.` : `Revenue in ${last.fy} was ${money(last.used.revenue)}.`} ${losses.length ? `The company reported a loss in ${losses.join(' and ')}.` : 'No year shows a loss.'}`;

  const byFy = new Map();
  const fyOf = new Map(d.records.map(r => [r.id, /^\d{4}-\d{2}$/.test(r.financial_year) ? r.financial_year : r.dated ? fyOfDate(r.filed) : null]));
  const shown = d.warnings.filter(w => w.type !== 'id_order');
  for (const w of shown)
    for (const fy of new Set(w.type === 'missing_return' ? w.message.match(/\d{4}-\d{2}/) : w.ids.map(id => fyOf.get(id)).filter(Boolean))) byFy.set(fy, [...byFy.get(fy) ?? [], w]);
  const note = w => h('p', { className: 'warn' }, terms(`${TITLES[w.type] ?? 'Check'}: ${w.message}${w.ids.filter(Boolean).length ? ` (${w.ids.join(', ')})` : ''}`));
  const groups = Object.entries(shown.reduce((g, w) => ((g[w.type] ??= []).push(w), g), {}));
  const event = r => h('li', {}, terms(sentence(r)), h('br'), h('span', { className: 'soft' }, `Filed ${niceDate(r)}, ref. ${r.id ?? 'none'}`));

  // overview: only what the filings state
  const of = form => d.records.filter(r => r.form === form);
  const inc = of('Incorporation')[0], ret = d.years.flatMap(y => y.events).filter(r => r.form === 'Annual return').at(-1);
  const directors = new Set();
  for (const r of d.records) {
    if (r.form === 'Incorporation') [].concat(r.directors ?? []).forEach(n => directors.add(n));
    if (r.form === 'Director joined' && r.name) directors.add(r.name);
    if (r.form === 'Director left') directors.delete(r.name);
  }
  const card = (title, rows) => h('div', { className: 'card' }, h('h3', {}, title),
    h('dl', {}, rows.map(([k, ...v]) => h('div', {}, h('dt', {}, terms(k)), h('dd', {}, ...v)))));
  const name = String(d.company ?? 'Unnamed company');
  const section = (id, title, sub) => [h('h2', { id }, title), h('p', { className: 'soft' }, terms(sub))];

  const change = (y, key) => {
    const prev = d.years[d.years.indexOf(y) - 1];
    if (!prev?.used) return 'No earlier year to compare';
    if (prev.partYear) return 'Not compared: earlier year is a part year';
    const a = Number(prev.used[key]), b = Number(y.used[key]);
    if (!(a > 0) || !Number.isFinite(b)) return key === 'revenue' ? 'Not compared' : '';
    const pct = Math.round((b - a) / a * 100);
    return `${pct < 0 ? 'Down' : 'Up'} about ${Math.abs(pct).toLocaleString('en-IN')}% on ${prev.fy}`;
  };
  const cell = (y, key) => {
    const label = key === 'profit' ? 'Profit or loss' : 'Revenue';
    const td = h('td', {});
    td.dataset.label = label;
    if (!y.used) { td.append('Not in this file'); return td; }
    const v = y.used[key], n = Number(v), loss = key === 'profit' && isLoss(v);
    const bar = h('div', { className: `bar ${key === 'profit' ? (loss ? 'loss' : 'gain') : ''}` });
    bar.style.width = `${(Math.abs(n) || 0) / maxes[key] * 100}%`;
    td.append(h('strong', { className: loss ? 'losstext' : '' }, `${loss ? 'Loss ' : ''}${money(v)}`), bar);
    if (key === 'revenue') td.append(h('div', { className: 'soft' }, change(y, key)),
      ...d.warnings.filter(w => ['big_change', 'revised'].includes(w.type) && w.message.includes(y.fy)).map(note));
    return td;
  };

  const yearBlock = y => h('section', { className: 'year' },
    h('h3', {}, y.fy, y.partYear ? ' (part year)' : ''),
    h('div', { className: 'soft' }, terms(y.used ? `Accounts filed ${niceDate(y.used)}.` : 'No accounts for this year in the file.')),
    y.accounts.length > 1 && h('details', {}, h('summary', {}, 'Compare every version'),
      y.accounts.map(a => h('p', {}, `${a.id}, filed ${niceDate(a)}: revenue ${money(a.revenue)}, profit ${money(a.profit)}`))),
    y.events.length > 0 && h('ul', {}, paged(y.events, 10, event)),
    (byFy.get(y.fy) ?? []).map(note));
  const loose = [...d.undated, ...d.noYear];

  $('story').replaceChildren(...[
    h('div', { className: 'hero', id: 'overview' },
      h('div', { className: 'who' },
        h('span', { className: 'avatar', ariaHidden: 'true' }, name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()),
        h('div', {}, h('h1', {}, name), d.note && h('div', { className: 'soft' }, String(d.note)))),
      h('p', { className: 'lead' }, terms(lead))),
    h('div', { className: 'cards' },
      card('Company', [
        ['Incorporated', inc ? niceDate(inc) : 'Not in this file'],
        ['Directors', [...directors].join(', ') || 'Not in this file'],
        ['Shareholders', ret ? `${count(ret.shareholders)} (${ret.financial_year})` : 'Not in this file'],
        ['Starting capital', inc ? money(inc.capital_inr) : 'Not in this file'],
      ]),
      card('Latest figures', [
        ['Revenue', last ? `${money(last.used.revenue)} (${last.fy})` : 'Not in this file'],
        [last && isLoss(last.used.profit) ? 'Loss' : 'Profit', last ? money(last.used.profit) : 'Not in this file'],
        ['Loan filings', terms(`${of('Loan registered').length} loan registered, ${of('Loan repaid').length} repaid`)],
        ['To check', h('a', { href: '#checks' }, `${groups.length} kinds of points`)],
      ])),
    ...section('financials', 'Financials', 'Revenue and profit as filed, one row per financial year. Each column has its own bar scale.'),
    h('table', {}, h('thead', {}, h('tr', {}, ['Financial year', 'Revenue', 'Profit or loss'].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, d.years.map(y => h('tr', {}, h('th', { scope: 'row' }, y.fy), cell(y, 'revenue'), cell(y, 'profit'))))),
    ...section('timeline', 'Timeline', 'What was filed, year by year, oldest first.'),
    d.years.length ? h('div', { className: 'timeline' }, paged(d.years, 30, yearBlock)) : h('p', {}, 'There are no filings to show.'),
    loose.length > 0 && h('div', {}, h('h3', {}, 'Not placed in a year'), h('ul', {}, paged(loose, 20, event))),
    ...section('checks', 'Things to check', 'Points in this file that look unusual or incomplete.'),
    ...(groups.length ? groups.map(([type, list]) => h('details', {}, h('summary', {}, `${TITLES[type] ?? type} (${list.length})`), paged(list, 20, note))) : [h('p', {}, 'No problems were detected by these checks.')]),
    ...section('records', 'Records', 'Every record, with the original data.'),
    h('details', {}, h('summary', {}, `Show ${d.records.length} records`), paged(d.records, 20, r =>
      h('details', {}, h('summary', {}, `${r.id ?? 'No ID'}: ${r.form ?? 'No form'}, ${niceDate(r)}`),
        d.warnings.some(w => w.type === 'id_order' && w.ids.includes(r.id)) && h('p', { className: 'warn' }, 'Dated earlier than a lower ID.'),
        h('pre', {}, stringify(r.original, null, 2))))),
  ].filter(Boolean));
  dedupe();
  spy();
}

// highlight the section being read in "On this page"
let observer;
function spy() {
  observer?.disconnect();
  observer = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting)
      for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === `#${e.target.id}`);
  }, { rootMargin: '0px 0px -70% 0px' });
  for (const el of $('story').querySelectorAll('[id]')) observer.observe(el);
}

function load(text, isSample = false) {
  $('error').textContent = '';
  try {
    const d = analyze(text);
    if (d.ok) {
      render(d);
      $('sample').hidden = isSample; // only offered when viewing your own data
      return true;
    }
    $('error').textContent = d.message;
  } catch (e) {
    console.error(e);
    $('error').textContent = 'This file has a shape the page cannot show. Check it against the sample.';
  }
}
async function sample() {
  try {
    const res = await fetch('data/filings.json');
    if (!res.ok) throw new Error(res.status);
    load(await res.text(), true);
  } catch {
    $('story').textContent = 'The sample could not be loaded. Open a file instead.';
  }
}
$('file').onchange = async e => {
  const f = e.target.files[0];
  $('story').before($('error')); // file problems show at the top
  if (f) f.size > 5 * 1024 * 1024 ? ($('error').textContent = 'The file is over 5 MB.') : load(await f.text());
  e.target.value = '';
};
$('read').onclick = () => {
  $('read').after($('error')); // show problems beside the paste box
  if (load($('paste').value)) $('story').scrollIntoView(); // show the new story
};
$('sample').onclick = sample;
sample();