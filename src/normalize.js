// Standardise values without ever rounding. Originals are never modified.
export const FORMS = ['Incorporation', 'Accounts', 'Annual return', 'Share allotment',
  'Loan registered', 'Loan repaid', 'Director joined', 'Director left'];
const UNITS = { rupees: 0, rupee: 0, inr: 0, lakh: 5, lakhs: 5, lac: 5, lacs: 5, crore: 7, crores: 7, cr: 7 };
const tidy = s => String(s).trim().replace(/\s+/g, ' ');

// Move the decimal point in the text. Returns null if not a number.
export function shift(value, places = 0) {
  let t = String(value).trim();
  if (/^-?\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(t)) t = t.replaceAll(',', '');
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const [, sign, int, frac = '', exp = '0'] = m;
  let digits = int + frac, point = int.length + Number(exp) + places;
  if (point < 1) { digits = '0'.repeat(1 - point) + digits; point = 1; }
  digits = digits.padEnd(point, '0');
  const whole = digits.slice(0, point).replace(/^0+(?=\d)/, '');
  const rest = digits.slice(point).replace(/0+$/, '');
  const out = rest ? `${whole}.${rest}` : whole;
  return out === '0' ? out : sign + out;
}

export function date(value) {
  const t = String(value ?? '').trim();
  let m, y, mo, d;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) [, d, mo, y] = m; // day first
  else return null;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const check = new Date(iso + 'T00:00:00Z');
  return !isNaN(check) && check.toISOString().startsWith(iso) ? iso : null;
}

export const fyLabel = start => `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
export const fyOfDate = iso => fyLabel(Number(iso.slice(0, 4)) - (iso.slice(5, 7) < '04' ? 1 : 0));

export function financialYear(value) {
  const m = /^(?:FY\s*)?(\d{4})\s*-\s*(\d{2}|\d{4})$/i.exec(String(value ?? '').trim());
  return m && Number(m[2]) % 100 === (Number(m[1]) + 1) % 100 ? fyLabel(Number(m[1])) : null;
}

export function normalize(raw) {
  const r = {}, problems = [];
  for (const [k, v] of Object.entries(raw)) if (v !== null && v !== '') r[k] = v?.isLosslessNumber ? v.toString() : v;
  const fix = (key, fn, type) => {
    if (r[key] === undefined) return;
    const out = fn(r[key]);
    if (out === null) problems.push([type, `"${key}" could not be read: ${r[key]}`]);
    else r[key] = out;
  };
  if (r.id !== undefined) r.id = String(r.id).replace(/\s/g, '').toUpperCase();
  const known = FORMS.find(f => f.toLowerCase() === tidy(r.form).toLowerCase());
  if (known) r.form = known;
  else problems.push(['unknown_form', `Unknown form type: ${r.form ?? '(none)'}`]);
  fix('filed', date, 'bad_date');
  if (r.filed === undefined) problems.push(['bad_date', 'No filing date']);
  fix('financial_year', financialYear, 'bad_year');
  for (const k of ['capital_inr', 'raised_inr', 'amount_inr', 'shares', 'shareholders']) fix(k, v => shift(v), 'bad_number');
  if (r.revenue !== undefined || r.profit !== undefined) {
    const places = UNITS[String(r.unit).trim().toLowerCase()];
    if (places === undefined) problems.push(['bad_unit', `Missing or unknown unit: ${r.unit ?? '(none)'}`]);
    else {
      for (const k of ['revenue', 'profit']) fix(k, v => shift(v, places), 'bad_number');
      r.unit = 'rupees';
    }
  }
  for (const k of ['name', 'lender', 'note']) if (r[k] !== undefined) r[k] = tidy(r[k]);
  if (Array.isArray(r.directors)) r.directors = r.directors.map(tidy);
  return { clean: r, problems };
}
