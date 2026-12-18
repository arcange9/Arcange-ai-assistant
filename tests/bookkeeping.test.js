/**
 * Bookkeeping engine tests: MoMo parsing, ledger integrity, debts, reports.
 * Run with: npm run test:bookkeeping
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseMoMoSmsMessages, parseRwfNumber } = require('../backend/bookkeeping/momo-parser');
const { BookkeepingLedger } = require('../backend/bookkeeping/ledger');
const { formatDailySummary, buildDebtReminder } = require('../backend/bookkeeping/reports');

function freshLedger() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcange-bk-'));
  return { ledger: new BookkeepingLedger(dir), dir };
}

// ---- MoMo parser ----

test('parses an incoming English MoMo SMS', () => {
  const [sms] = parseMoMoSmsMessages(
    'You have received 15,000 RWF from MUKAMANA Alice (250788123456) on 12/18/2026. Financial Transaction Id: 1234567890. Your new balance: 45,000 RWF.'
  );
  assert.strictEqual(sms.direction, 'in');
  assert.strictEqual(sms.amountRwf, 15000);
  assert.strictEqual(sms.txId, '1234567890');
  assert.strictEqual(sms.counterpartyName, 'MUKAMANA Alice');
  assert.strictEqual(sms.counterpartyPhone, '250788123456');
  assert.strictEqual(sms.balanceAfterRwf, 45000);
  assert.strictEqual(sms.suggestedType, 'sale');
});

test('parses a Kinyarwanda incoming SMS', () => {
  const [sms] = parseMoMoSmsMessages(
    "Wakiriye 8,500 RWF kuri MUKAMANA Jean. Nimero y'igikorwa: 9876543210. Asigaye: 20,000 RWF."
  );
  assert.strictEqual(sms.amountRwf, 8500);
  assert.strictEqual(sms.direction, 'in');
  assert.strictEqual(sms.txId, '9876543210');
});

test('parses a French outgoing SMS', () => {
  const [sms] = parseMoMoSmsMessages(
    'Vous avez envoyé 12,000 RWF à BOUTIQUE KIGALI. Frais: 200 RWF. Nouveau solde: 8,000 RWF.'
  );
  assert.strictEqual(sms.direction, 'out');
  assert.strictEqual(sms.amountRwf, 12000);
  assert.strictEqual(sms.feeRwf, 200);
  assert.strictEqual(sms.suggestedType, 'expense');
});

test('parses several forwarded SMS messages at once', () => {
  const batch = parseMoMoSmsMessages(
    'You have received 1,000 RWF from A. Financial Transaction Id: 111111111. Your new balance: 5,000 RWF.\n\n' +
    'You have received 2,000 RWF from B. Financial Transaction Id: 222222222. Your new balance: 7,000 RWF.'
  );
  assert.strictEqual(batch.length, 2);
  assert.deepStrictEqual(batch.map((b) => b.amountRwf), [1000, 2000]);
});

test('ignores ordinary chat that mentions MoMo', () => {
  assert.deepStrictEqual(parseMoMoSmsMessages('I paid with MoMo yesterday, it was fine.'), []);
});

test('parses RWF numbers with separators', () => {
  assert.strictEqual(parseRwfNumber('1,234,567'), 1234567);
  assert.strictEqual(parseRwfNumber('12 500'), 12500);
  assert.strictEqual(parseRwfNumber(''), 0);
});

// ---- Ledger ----

test('records a sale and computes the daily net', () => {
  const { ledger } = freshLedger();
  ledger.recordTransaction({ type: 'sale', payment_method: 'cash', amount_rwf: 5000 });
  ledger.recordTransaction({ type: 'expense', payment_method: 'cash', amount_rwf: 1200, description: 'Transport' });
  const summary = ledger.dailySummary();
  assert.strictEqual(summary.sales_rwf, 5000);
  assert.strictEqual(summary.expenses_rwf, 1200);
  assert.strictEqual(summary.net_rwf, 3800);
});

test('rejects an invalid transaction type', () => {
  const { ledger } = freshLedger();
  assert.throws(() => ledger.recordTransaction({ type: 'donation', amount_rwf: 100 }), /Invalid transaction type/);
});

test('rejects a non-positive amount', () => {
  const { ledger } = freshLedger();
  assert.throws(() => ledger.recordTransaction({ type: 'sale', amount_rwf: 0 }), /greater than zero/);
});

test('deduplicates MoMo transactions by transaction id', () => {
  const { ledger } = freshLedger();
  const first = ledger.recordTransaction({ type: 'sale', amount_rwf: 5000, momo_tx_id: 'TX-1' });
  const second = ledger.recordTransaction({ type: 'sale', amount_rwf: 5000, momo_tx_id: 'TX-1' });
  assert.strictEqual(first.duplicate, false);
  assert.strictEqual(second.duplicate, true);
  assert.strictEqual(ledger.listTransactions().length, 1);
});

test('decrements inventory when a sale includes items', () => {
  const { ledger } = freshLedger();
  ledger.upsertInventoryItem({ name: 'Sugar', quantity_on_hand: 10, selling_price_rwf: 1200 });
  ledger.recordTransaction({
    type: 'sale', amount_rwf: 2400, items: [{ name: 'Sugar', quantity: 2, unit_price_rwf: 1200 }],
  });
  const item = ledger.listInventory().find((i) => i.name === 'Sugar');
  assert.strictEqual(item.quantity_on_hand, 8);
});

test('flags low stock at or below the threshold', () => {
  const { ledger } = freshLedger();
  ledger.upsertInventoryItem({ name: 'Soap', quantity_on_hand: 3, low_stock_threshold: 5 });
  assert.strictEqual(ledger.lowStockItems().length, 1);
});

// ---- Debts ----

test('records a debt, accepts partial payments and settles it', () => {
  const { ledger } = freshLedger();
  const debt = ledger.recordDebt({ customer_name: 'Alice', amount_rwf: 3000 });
  const afterPartial = ledger.payDebt({ debt_id: debt.id, amount_rwf: 1000 });
  assert.strictEqual(afterPartial.remaining_amount_rwf, 2000);
  assert.strictEqual(afterPartial.status, 'partial');
  const settled = ledger.payDebt({ debt_id: debt.id, amount_rwf: 2000 });
  assert.strictEqual(settled.status, 'paid');
  assert.strictEqual(settled.remaining_amount_rwf, 0);
});

test('refuses an overpayment', () => {
  const { ledger } = freshLedger();
  const debt = ledger.recordDebt({ customer_name: 'Bob', amount_rwf: 1000 });
  assert.throws(() => ledger.payDebt({ debt_id: debt.id, amount_rwf: 1500 }), /exceeds remaining debt/);
});

test('a debt payment appears in the daily summary', () => {
  const { ledger } = freshLedger();
  const debt = ledger.recordDebt({ customer_name: 'Carla', amount_rwf: 4000 });
  ledger.payDebt({ debt_id: debt.id, amount_rwf: 1500 });
  const summary = ledger.dailySummary();
  assert.strictEqual(summary.debt_payments_rwf, 1500);
  assert.strictEqual(summary.open_debts_rwf, 2500);
});

// ---- Staged batches ----

test('stages a photo batch and only writes it on confirm', () => {
  const { ledger } = freshLedger();
  const batch = ledger.stageBatch([
    { type: 'sale', payment_method: 'cash', amount_rwf: 2000, description: 'Bread' },
    { type: 'sale', payment_method: 'cash', amount_rwf: 3000, description: 'Milk' },
  ], 'photo_ocr');
  assert.strictEqual(ledger.listTransactions().length, 0, 'nothing written before confirmation');
  ledger.confirmBatch(batch.id);
  assert.strictEqual(ledger.listTransactions().length, 2);
});

// ---- Reports ----

test('daily summary renders in English and Kinyarwanda', () => {
  const { ledger } = freshLedger();
  ledger.recordTransaction({ type: 'sale', payment_method: 'momo', amount_rwf: 5000 });
  const summary = ledger.dailySummary();
  assert.match(formatDailySummary(summary, 'en'), /Sales: 5,000 RWF/);
  assert.match(formatDailySummary(summary, 'rw'), /Ibyagurishijwe: 5,000 RWF/);
});

test('debt reminder is built per language', () => {
  const debt = { customer_name: 'Alice', remaining_amount_rwf: 2500 };
  assert.match(buildDebtReminder(debt, 'en'), /outstanding balance of 2,500 RWF/);
  assert.match(buildDebtReminder(debt, 'rw'), /Muraho Alice/);
  assert.match(buildDebtReminder(debt, 'fr'), /Bonjour Alice/);
});

test('the ledger survives a restart', () => {
  const { ledger, dir } = freshLedger();
  ledger.recordTransaction({ type: 'sale', amount_rwf: 7000, description: 'Persisted' });
  const reopened = new BookkeepingLedger(dir);
  assert.strictEqual(reopened.listTransactions().length, 1);
  assert.strictEqual(reopened.listTransactions()[0].amount_rwf, 7000);
});
