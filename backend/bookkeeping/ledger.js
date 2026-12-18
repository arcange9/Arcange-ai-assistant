/**
 * Arcange AI Assistant — Bookkeeping Ledger
 *
 * Local, offline-first ledger for small shops: sales, expenses, stock purchases,
 * customer debts, inventory, and staged photo/OCR batches awaiting confirmation.
 *
 * Data lives in one JSON file under the app data directory. Writes are atomic
 * (tmp file + rename) so a crash never leaves a half-written ledger.
 *
 * Capability model adapted from Baza AI (https://github.com/nshh123/Baza-AI),
 * MIT License with attribution requirement, Copyright (c) 2026 Sam Musoni.
 * Re-implemented for local desktop storage. See NOTICE.md.
 */

const fs = require('fs');
const path = require('path');

const TRANSACTION_TYPES = ['sale', 'stock_purchase', 'expense', 'debt_payment'];
const PAYMENT_METHODS = ['cash', 'momo', 'credit'];

function nowIso() {
  return new Date().toISOString();
}

function roundRwf(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v) : 0;
}

class BookkeepingLedger {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'bookkeeping.json');
    this.data = this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
        return {
          version: 1,
          settings: parsed.settings || { shopName: 'My Shop', currency: 'RWF', language: 'en' },
          transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
          debts: Array.isArray(parsed.debts) ? parsed.debts : [],
          inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
          staged: Array.isArray(parsed.staged) ? parsed.staged : [],
        };
      }
    } catch (err) {
      console.error('[BookkeepingLedger] Failed to load:', err.message);
    }
    return {
      version: 1,
      settings: { shopName: 'My Shop', currency: 'RWF', language: 'en' },
      transactions: [],
      debts: [],
      inventory: [],
      staged: [],
    };
  }

  save() {
    try {
      if (!fs.existsSync(this.dataDir)) fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = this.filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('[BookkeepingLedger] Failed to save:', err.message);
      throw err;
    }
  }

  // ---- Settings ----

  getSettings() {
    return { ...this.data.settings };
  }

  updateSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
    return this.getSettings();
  }

  // ---- Transactions ----

  /**
   * Record a transaction. Validates type, method and amount, deduplicates MoMo
   * transaction ids so a forwarded SMS pasted twice is not counted twice.
   */
  recordTransaction(input) {
    const type = input.type;
    if (!TRANSACTION_TYPES.includes(type)) {
      throw new Error(`Invalid transaction type '${type}'. Use one of: ${TRANSACTION_TYPES.join(', ')}`);
    }
    const paymentMethod = input.payment_method || 'cash';
    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      throw new Error(`Invalid payment method '${paymentMethod}'. Use one of: ${PAYMENT_METHODS.join(', ')}`);
    }
    const amount = roundRwf(input.amount_rwf);
    if (amount <= 0) throw new Error('amount_rwf must be greater than zero');

    if (input.momo_tx_id) {
      const existing = this.data.transactions.find((t) => t.momo_tx_id === input.momo_tx_id);
      if (existing) return { transaction: existing, duplicate: true };
    }

    const items = Array.isArray(input.items)
      ? input.items.map((it) => ({
          name: String(it.name || '').trim(),
          quantity: Number(it.quantity || 1),
          unit: it.unit || 'pcs',
          unit_price_rwf: it.unit_price_rwf != null ? roundRwf(it.unit_price_rwf) : null,
        }))
      : [];

    const tx = {
      id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      type,
      payment_method: paymentMethod,
      amount_rwf: amount,
      momo_fee_rwf: roundRwf(input.momo_fee_rwf || 0),
      momo_tx_id: input.momo_tx_id || null,
      description: input.description ? String(input.description).trim() : '',
      source: input.source || 'text',
      related_debt_id: input.related_debt_id || null,
      items,
      created_at: nowIso(),
    };

    this.data.transactions.push(tx);

    // Keep inventory in step with sales and stock purchases when items are given.
    for (const item of items) {
      if (!item.name) continue;
      const stock = this.data.inventory.find(
        (i) => i.name.toLowerCase() === item.name.toLowerCase()
      );
      if (!stock) continue;
      if (type === 'sale') stock.quantity_on_hand -= item.quantity;
      if (type === 'stock_purchase') stock.quantity_on_hand += item.quantity;
      if (item.unit_price_rwf != null) {
        if (type === 'sale') stock.selling_price_rwf = item.unit_price_rwf;
        if (type === 'stock_purchase') stock.cost_price_rwf = item.unit_price_rwf;
      }
      stock.updated_at = nowIso();
    }

    this.save();
    return { transaction: tx, duplicate: false };
  }

  listTransactions({ from, to, type, limit = 200 } = {}) {
    let rows = this.data.transactions.slice();
    if (from) rows = rows.filter((t) => t.created_at >= from);
    if (to) rows = rows.filter((t) => t.created_at <= to);
    if (type) rows = rows.filter((t) => t.type === type);
    rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return rows.slice(0, limit);
  }

  // ---- Debts ----

  recordDebt(input) {
    const name = String(input.customer_name || '').trim();
    if (!name) throw new Error('customer_name is required');
    const amount = roundRwf(input.amount_rwf);
    if (amount <= 0) throw new Error('amount_rwf must be greater than zero');

    const debt = {
      id: `debt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      customer_name: name,
      customer_phone: input.customer_phone || null,
      original_amount_rwf: amount,
      remaining_amount_rwf: amount,
      items_summary: input.items_summary || '',
      due_date_iso: input.due_date_iso || null,
      status: 'open',
      payments: [],
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    this.data.debts.push(debt);
    this.save();
    return debt;
  }

  payDebt({ debt_id, amount_rwf, payment_method = 'cash', note }) {
    const debt = this.data.debts.find((d) => d.id === debt_id);
    if (!debt) throw new Error(`Debt '${debt_id}' not found`);
    if (debt.status === 'paid') throw new Error('This debt is already fully paid');

    const amount = roundRwf(amount_rwf);
    if (amount <= 0) throw new Error('amount_rwf must be greater than zero');
    if (amount > debt.remaining_amount_rwf) {
      throw new Error(
        `Payment ${amount} RWF exceeds remaining debt ${debt.remaining_amount_rwf} RWF`
      );
    }

    debt.payments.push({ amount_rwf: amount, payment_method, note: note || '', at: nowIso() });
    debt.remaining_amount_rwf -= amount;
    debt.status = debt.remaining_amount_rwf === 0 ? 'paid' : 'partial';
    debt.updated_at = nowIso();

    this.data.transactions.push({
      id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      type: 'debt_payment',
      payment_method,
      amount_rwf: amount,
      momo_fee_rwf: 0,
      momo_tx_id: null,
      description: `Debt payment — ${debt.customer_name}`,
      source: 'text',
      related_debt_id: debt.id,
      items: [],
      created_at: nowIso(),
    });

    this.save();
    return debt;
  }

  listDebts({ status } = {}) {
    let rows = this.data.debts.slice();
    if (status) rows = rows.filter((d) => d.status === status);
    rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return rows;
  }

  dueDebts(asOf = new Date()) {
    return this.data.debts.filter(
      (d) =>
        d.status !== 'paid' &&
        d.due_date_iso &&
        new Date(d.due_date_iso).getTime() <= asOf.getTime()
    );
  }

  // ---- Inventory ----

  upsertInventoryItem(input) {
    const name = String(input.name || '').trim();
    if (!name) throw new Error('name is required');
    let item = this.data.inventory.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (!item) {
      item = {
        id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name,
        quantity_on_hand: 0,
        low_stock_threshold: 0,
        cost_price_rwf: null,
        selling_price_rwf: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      this.data.inventory.push(item);
    }
    if (input.quantity_on_hand != null) item.quantity_on_hand = Number(input.quantity_on_hand);
    if (input.low_stock_threshold != null) item.low_stock_threshold = Number(input.low_stock_threshold);
    if (input.cost_price_rwf != null) item.cost_price_rwf = roundRwf(input.cost_price_rwf);
    if (input.selling_price_rwf != null) item.selling_price_rwf = roundRwf(input.selling_price_rwf);
    item.updated_at = nowIso();
    this.save();
    return item;
  }

  listInventory() {
    return this.data.inventory.slice();
  }

  lowStockItems() {
    return this.data.inventory.filter(
      (i) => Number(i.low_stock_threshold) > 0 && Number(i.quantity_on_hand) <= Number(i.low_stock_threshold)
    );
  }

  // ---- Staged batches (photo OCR / bulk MoMo) ----

  /** Stage entries for human review before they enter the ledger. */
  stageBatch(entries, kind = 'photo_ocr') {
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new Error('entries must be a non-empty array');
    }
    const batch = {
      id: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      kind,
      status: 'staged',
      entries: entries.map((e, index) => ({
        index,
        type: e.type || 'sale',
        payment_method: e.payment_method || 'cash',
        amount_rwf: roundRwf(e.amount_rwf),
        description: e.description || '',
        customer_name: e.customer_name || null,
        items: Array.isArray(e.items) ? e.items : [],
      })),
      created_at: nowIso(),
    };
    this.data.staged.push(batch);
    this.save();
    return batch;
  }

  listStaged() {
    return this.data.staged.filter((b) => b.status === 'staged');
  }

  /** Confirm a staged batch: every entry becomes a real ledger row. */
  confirmBatch(batchId) {
    const batch = this.data.staged.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch '${batchId}' not found`);
    if (batch.status !== 'staged') throw new Error('Batch is not awaiting confirmation');

    const created = [];
    for (const entry of batch.entries) {
      if (entry.customer_name && entry.type === 'credit') {
        created.push({ debt: this.recordDebt(entry) });
      } else {
        const { transaction } = this.recordTransaction({
          type: entry.type,
          payment_method: entry.payment_method,
          amount_rwf: entry.amount_rwf,
          description: entry.description,
          source: batch.kind,
          items: entry.items,
        });
        created.push({ transaction });
      }
    }
    batch.status = 'confirmed';
    batch.confirmed_at = nowIso();
    this.save();
    return { batch, created };
  }

  discardBatch(batchId) {
    const batch = this.data.staged.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch '${batchId}' not found`);
    batch.status = 'discarded';
    batch.discarded_at = nowIso();
    this.save();
    return batch;
  }

  // ---- Summaries ----

  dailySummary(dateIso) {
    const day = dateIso ? new Date(dateIso) : new Date();
    const start = new Date(day);
    start.setHours(0, 0, 0, 0);
    const end = new Date(day);
    end.setHours(23, 59, 59, 999);
    const from = start.toISOString();
    const to = end.toISOString();

    const rows = this.data.transactions.filter((t) => t.created_at >= from && t.created_at <= to);

    const sum = (type) =>
      rows.filter((t) => t.type === type).reduce((acc, t) => acc + t.amount_rwf, 0);

    const byMethod = (type) => {
      const out = { cash: 0, momo: 0, credit: 0 };
      for (const t of rows) {
        if (t.type === type) out[t.payment_method] = (out[t.payment_method] || 0) + t.amount_rwf;
      }
      return out;
    };

    const sales = sum('sale');
    const debtPayments = sum('debt_payment');
    const stockPurchases = sum('stock_purchase');
    const expenses = sum('expense');
    const momoFees = rows.reduce((acc, t) => acc + (t.momo_fee_rwf || 0), 0);

    const itemTotals = {};
    for (const t of rows) {
      if (t.type !== 'sale') continue;
      for (const item of t.items || []) {
        if (!item.name) continue;
        const key = item.name.toLowerCase();
        itemTotals[key] = itemTotals[key] || { name: item.name, quantity: 0, revenue_rwf: 0 };
        itemTotals[key].quantity += Number(item.quantity || 0);
        itemTotals[key].revenue_rwf += Number(item.unit_price_rwf || 0) * Number(item.quantity || 0);
      }
    }

    return {
      date: start.toISOString().slice(0, 10),
      sales_rwf: sales,
      debt_payments_rwf: debtPayments,
      stock_purchases_rwf: stockPurchases,
      expenses_rwf: expenses,
      momo_fees_rwf: momoFees,
      net_rwf: sales + debtPayments - stockPurchases - expenses - momoFees,
      transaction_count: rows.length,
      sales_by_method: byMethod('sale'),
      open_debts_rwf: this.data.debts
        .filter((d) => d.status !== 'paid')
        .reduce((acc, d) => acc + d.remaining_amount_rwf, 0),
      top_items: Object.values(itemTotals)
        .sort((a, b) => b.revenue_rwf - a.revenue_rwf)
        .slice(0, 5),
      low_stock: this.lowStockItems().map((i) => ({
        name: i.name,
        quantity_on_hand: i.quantity_on_hand,
        low_stock_threshold: i.low_stock_threshold,
      })),
    };
  }
}

module.exports = { BookkeepingLedger, TRANSACTION_TYPES, PAYMENT_METHODS };
