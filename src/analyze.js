import { parse } from 'lossless-json';
import { normalize, shift, fyOfDate, fyLabel } from './normalize.js';

const MAX_BYTES = 5 * 1024 * 1024, MAX_RECORDS = 10000;
const fail = (error, message) => ({ ok: false, error, message });

// exact comparison of two decimal strings, ignoring sign
function atLeast(a, b) {
  const [x, y] = [a, b].map(s => s.replace('-', '').split('.'));
  const n = Math.max(x[1]?.length ?? 0, y[1]?.length ?? 0);
  const big = ([i, f = '']) => BigInt(i + f.padEnd(n, '0'));
  return big(x) >= big(y);
}
const lower = v => typeof v === 'string' ? v.toLowerCase() : Array.isArray(v) ? v.map(lower) : v;
const sameKey = ({ id, ...rest }) =>
  JSON.stringify(Object.keys(rest).sort().map(k => [k, ['name', 'lender', 'directors'].includes(k) ? lower(rest[k]) : rest[k]]));

export function analyze(text, today = new Date().toISOString().slice(0, 10)) {
  if (!text?.trim()) return fail('empty', 'Add a filings file, or try the sample.');
  if (new TextEncoder().encode(text).length > MAX_BYTES) return fail('too_large', 'The file is over 5 MB.');
  let data;
  try { data = parse(text.replace(/^\uFEFF/, '')); }
  catch { return fail('invalid_json', 'This file could not be read as JSON.'); }
  if (!Array.isArray(data?.filings)) return fail('no_filings', 'Expected { "company": "...", "filings": [ ... ] }.');
  if (data.filings.length > MAX_RECORDS) return fail('too_many', 'The file has over 10,000 records.');

  const warnings = [], warn = (type, message, ...ids) => warnings.push({ type, message, ids });
  const records = [], byId = new Map(), byValue = new Map();
  let setAside = 0;
  for (const raw of data.filings) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.isLosslessNumber) { setAside++; continue; }
    const { clean, problems } = normalize(raw);
    const key = sameKey(clean), twins = byId.get(clean.id) ?? [];
    if (clean.id && twins.includes(key)) { warn('duplicate', 'Entered more than once; counted once.', clean.id); continue; }
    if (clean.id && twins.length) warn('conflict', 'Same ID with different values; both kept.', clean.id);
    else if (byValue.has(key)) warn('possible_duplicate', 'Same values under different IDs; both kept.', byValue.get(key), clean.id);
    if (clean.id) byId.set(clean.id, [...twins, key]);
    byValue.set(key, clean.id);
    problems.forEach(([type, message]) => warn(type, message, clean.id));
    records.push({ ...clean, original: raw, dated: /^\d{4}-\d{2}-\d{2}$/.test(clean.filed) });
  }
  if (setAside) warn('not_a_record', `${setAside} entries were not records and were set aside.`);

  // IDs dated earlier than an ID before them
  let latest = '';
  for (const r of [...records].filter(r => r.dated && r.id).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))) {
    if (r.filed < latest) warn('id_order', 'Dated earlier than a lower ID.', r.id);
    else latest = r.filed;
  }
  records.sort((a, b) => (a.dated ? a.filed : '9999').localeCompare(b.dated ? b.filed : '9999'));

  const inc = records.find(r => r.form === 'Incorporation' && r.dated);
  const years = new Map(), undated = [], noYear = [];
  const year = fy => years.get(fy) ?? years.set(fy, { fy, accounts: [], events: [], hasReturn: false }).get(fy);
  for (const r of records) {
    const fy = /^\d{4}-\d{2}$/.test(r.financial_year) ? r.financial_year : null;
    if (r.dated && r.filed > today) warn('future_date', 'Filing date is in the future.', r.id);
    if (r.dated && inc && r.filed < inc.filed) warn('before_incorporation', 'Dated before incorporation.', r.id);
    if (r.revenue?.startsWith('-')) warn('negative_revenue', 'Revenue is negative.', r.id);
    if (r.form === 'Accounts') fy ? year(fy).accounts.push(r) : noYear.push(r);
    else if (r.form === 'Annual return') fy ? (year(fy).hasReturn = true, year(fy).events.push(r)) : noYear.push(r);
    else r.dated ? year(fyOfDate(r.filed)).events.push(r) : undated.push(r);
  }

  for (const r of records.filter(r => r.form === 'Loan repaid' && r.dated)) {
    const loans = records.filter(l => l.form === 'Loan registered' && l.dated &&
      lower(l.lender) === lower(r.lender) && l.amount_inr === r.amount_inr);
    if (loans.length && loans.every(l => l.filed > r.filed))
      warn('repaid_before_loan', 'Repayment is dated before the loan was registered.', r.id);
  }

  // accounts: the latest filed is used; flag revisions and tenfold revenue changes
  const starts = [...years.keys()].map(f => Number(f.slice(0, 4))).sort((a, b) => a - b);
  let previous;
  for (const s of starts) {
    const y = years.get(fyLabel(s)), list = y.accounts;
    y.used = list.at(-1);
    if (list.length > 1) warn('revised', `More than one set of accounts for ${y.fy}; the latest filed is used.`, ...list.map(r => r.id));
    const now = y.used?.unit === 'rupees' && shift(y.used.revenue ?? '') ? y.used : null;
    if (now && previous?.s === s - 1) {
      const [a, b] = [previous.r.revenue, now.revenue];
      if (a !== '0' && b !== '0' && (atLeast(a, shift(b, 1)) || atLeast(b, shift(a, 1))))
        warn('big_change', `Revenue changes tenfold or more in ${y.fy}. Check the unit in the original filing.`, previous.r.id, now.id);
    }
    if (now) previous = { s, r: now };
  }

  // gaps, up to the latest financial year named in the file
  const named = records.map(r => r.financial_year).filter(f => /^\d{4}-\d{2}$/.test(f)).sort();
  const first = inc ? fyOfDate(inc.filed) : named[0];
  if (first && named.length) {
    const from = Number(first.slice(0, 4)), to = Number(named.at(-1).slice(0, 4));
    for (let s = from; s <= to && s - from < 200; s++) {
      const y = year(fyLabel(s));
      if (!y.accounts.length) warn('missing_accounts', `No accounts for ${y.fy} in this file.`);
      if (!y.hasReturn) warn('missing_return', `No annual return for ${y.fy} in this file.`);
    }
  }
  if (inc && !inc.filed.endsWith('-04-01')) {
    year(first).partYear = true;
    warn('part_year', `${first} is a part year; do not compare its growth.`, inc.id);
  }
  return { ok: true, company: data.company ?? null, note: data.note ?? null, records, undated, noYear, setAside, warnings,
    years: [...years.values()].sort((a, b) => a.fy.localeCompare(b.fy)) };
}
