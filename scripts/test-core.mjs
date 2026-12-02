// Quick logic tests: node scripts/test-core.mjs   (or: npm test)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
globalThis.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = v; } };
const C = require(path.join(here, '..', 'www', 'js', 'core.js'));

const w = C.amountToWords;
assert.equal(w(101), 'Rupees One Hundred One Only');
assert.equal(w(1101), 'Rupees One Thousand One Hundred One Only');
assert.equal(w(100000), 'Rupees One Lakh Only');
assert.equal(w(251.5), 'Rupees Two Hundred Fifty One and Fifty Paise Only');
assert.equal(C.parseAmount('१,१०१'), 1101);   // Devanagari digits -> English
assert.equal(C.parseAmount('೫೦೦'), 500);       // Kannada digits -> English
assert.equal(C.fmtINR(101101), '₹1,01,101');

const st = C.defaultStore();
const mk = (o) => ({ name: 'Ramesh', type: 'donation', otherType: '', amount: 101, mode: 'cash', date: '2026-11-16', ...o });
const a = C.addDonation(st, mk({}));
C.addDonation(st, mk({ name: 'रमेश', type: 'food', amount: 500, mode: 'upi', date: '2026-11-15' }));
assert.equal(a.receiptNo, '0001');
assert.equal(C.filterDonations(st.donations, { mode: 'upi' }).length, 1);
assert.equal(C.summarize(st.donations).total, 601);

// backup -> import on a "second phone" with its own prefix
const st2 = C.defaultStore(); st2.settings.prefix = 'B';
const parsed = C.parseBackup(C.makeBackup(st));
assert.ok(parsed.ok);
const r = C.applyImport(st2, parsed, 'merge');
assert.equal(r.added, 2);
assert.equal(C.nextReceiptNumber(st2).no, 1);   // prefix B starts at B-0001

// xlsx is a valid zip (CRC checked by Python/Excel when opened)
const labels = { sr: '#', receipt: 'No', date: 'Date', name: 'Name', type: 'Type', amount: 'Amount', mode: 'Mode', words: 'Words', total: 'Total', title: 'T', period: 'P', item: 'I', count: 'C', byType: 'BT', daily: 'D', sheetData: 'Data', sheetSummary: 'Sum' };
const x = C.buildDonationsWorkbook(st.donations, labels, (d) => d.type, (m) => m, 'all');
assert.equal(x[0], 0x50); assert.equal(x[1], 0x4b);
console.log('All tests passed');
