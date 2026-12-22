import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../src/analyze.js';

const sample = analyze(readFileSync('data/filings.json', 'utf8'), '2026-12-22');
const ids = type => sample.warnings.filter(w => w.type === type).flatMap(w => w.ids);
const fy = f => sample.years.find(y => y.fy === f);
const run = filings => analyze(JSON.stringify({ filings }), '2026-12-22');

test('sample: known problems are found', () => {
  assert.equal(sample.records.length, 18);
  assert.deepEqual(ids('duplicate'), ['S1081']);
  assert.deepEqual(ids('revised'), ['S1166', 'S1171']);
  assert.deepEqual(ids('repaid_before_loan'), ['S1190']);
  assert.deepEqual(ids('id_order'), ['S1130', 'S1131', 'S1190']);
  assert.equal(sample.warnings.filter(w => w.type === 'big_change').length, 2);
  assert.equal(sample.warnings.filter(w => w.type === 'missing_accounts').length, 1);
  assert.equal(sample.warnings.filter(w => w.type === 'missing_return').length, 6);
});
test('sample: values are exact and as filed', () => {
  assert.equal(fy('2023-24').used.revenue, '891000');
  assert.equal(fy('2024-25').used.revenue, '112460000');
  assert.equal(fy('2017-18').used.profit, '410000');
});
test('long decimals are not rounded', () => {
  const out = analyze('{"filings":[{"id":"a","form":"Accounts","financial_year":"2020-21","unit":"lakh","revenue":1.2345678901234567891}]}');
  assert.equal(out.records[0].revenue, '123456.78901234567891');
});
test('empty and wrong input', () => {
  assert.equal(analyze('  ').error, 'empty');
  assert.equal(analyze('{oops').error, 'invalid_json');
  assert.equal(analyze('{}').error, 'no_filings');
  assert.equal(run([]).ok, true);
  assert.equal(run([5, null]).setAside, 2);
  assert.equal(run([{ id: 'x', form: 'Director left', filed: '31/02/2020' }]).undated.length, 1);
});
