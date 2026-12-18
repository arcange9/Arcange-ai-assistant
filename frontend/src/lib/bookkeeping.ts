/**
 * Bookkeeping client.
 *
 * Uses the Electron IPC bridge when available. In browser dev mode it falls back
 * to an in-memory + localStorage ledger so the UI is fully usable without Electron.
 */

import type {
  BookkeepingSettings,
  BookkeepingTransaction,
  CustomerDebt,
  DailySummary,
  InventoryItem,
  ParsedMoMoSms,
  PaymentMethod,
  StagedBatch,
  TransactionType,
} from '../types/bookkeeping';

const isIpc = () => typeof window !== 'undefined' && Boolean(window.arcange?.bookkeeping);

async function call<T>(channel: string, ...args: any[]): Promise<T> {
  const bridge = window.arcange?.bookkeeping;
  if (bridge && bridge[channel]) return (await bridge[channel](...args)) as T;
  return localFallback<T>(channel, ...args);
}

// ---- Browser fallback (localStorage) ----

const STORAGE_KEY = 'arcange.bookkeeping.fallback';

interface FallbackState {
  settings: BookkeepingSettings;
  transactions: BookkeepingTransaction[];
  debts: CustomerDebt[];
  inventory: InventoryItem[];
  staged: StagedBatch[];
}

function loadFallback(): FallbackState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as FallbackState;
  } catch {
    /* ignore corrupt state */
  }
  return {
    settings: { shopName: 'My Shop', currency: 'RWF', language: 'en' },
    transactions: [],
    debts: [],
    inventory: [],
    staged: [],
  };
}

function saveFallback(state: FallbackState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage full or unavailable */
  }
}

function id(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function summarize(state: FallbackState, dateIso?: string): DailySummary {
  const day = dateIso ? new Date(dateIso) : new Date();
  const start = new Date(day); start.setHours(0, 0, 0, 0);
  const end = new Date(day); end.setHours(23, 59, 59, 999);
  const rows = state.transactions.filter((t) => t.created_at >= start.toISOString() && t.created_at <= end.toISOString());
  const sum = (type: TransactionType) => rows.filter((t) => t.type === type).reduce((a, t) => a + t.amount_rwf, 0);
  const byMethod: Record<PaymentMethod, number> = { cash: 0, momo: 0, credit: 0 };
  rows.filter((t) => t.type === 'sale').forEach((t) => { byMethod[t.payment_method] += t.amount_rwf; });
  return {
    date: start.toISOString().slice(0, 10),
    sales_rwf: sum('sale'),
    debt_payments_rwf: sum('debt_payment'),
    stock_purchases_rwf: sum('stock_purchase'),
    expenses_rwf: sum('expense'),
    momo_fees_rwf: rows.reduce((a, t) => a + t.momo_fee_rwf, 0),
    net_rwf: sum('sale') + sum('debt_payment') - sum('stock_purchase') - sum('expense') - rows.reduce((a, t) => a + t.momo_fee_rwf, 0),
    transaction_count: rows.length,
    sales_by_method: byMethod,
    open_debts_rwf: state.debts.filter((d) => d.status !== 'paid').reduce((a, d) => a + d.remaining_amount_rwf, 0),
    top_items: [],
    low_stock: state.inventory.filter((i) => i.low_stock_threshold > 0 && i.quantity_on_hand <= i.low_stock_threshold)
      .map((i) => ({ name: i.name, quantity_on_hand: i.quantity_on_hand, low_stock_threshold: i.low_stock_threshold })),
  };
}

async function localFallback<T>(channel: string, ...args: any[]): Promise<T> {
  const state = loadFallback();
  switch (channel) {
    case 'getSettings':
      return state.settings as T;
    case 'updateSettings':
      state.settings = { ...state.settings, ...(args[0] || {}) };
      saveFallback(state);
      return state.settings as T;
    case 'recordTransaction': {
      const input = args[0] || {};
      if (input.momo_tx_id && state.transactions.some((t) => t.momo_tx_id === input.momo_tx_id)) {
        return { transaction: state.transactions.find((t) => t.momo_tx_id === input.momo_tx_id), duplicate: true } as T;
      }
      const tx: BookkeepingTransaction = {
        id: id('tx'),
        type: input.type || 'sale',
        payment_method: input.payment_method || 'cash',
        amount_rwf: Math.round(Number(input.amount_rwf) || 0),
        momo_fee_rwf: Math.round(Number(input.momo_fee_rwf) || 0),
        momo_tx_id: input.momo_tx_id || null,
        description: input.description || '',
        source: input.source || 'manual',
        related_debt_id: null,
        items: input.items || [],
        created_at: new Date().toISOString(),
      };
      state.transactions.push(tx);
      saveFallback(state);
      return { transaction: tx, duplicate: false } as T;
    }
    case 'listTransactions':
      return state.transactions.slice().reverse() as T;
    case 'recordDebt': {
      const input = args[0] || {};
      const debt: CustomerDebt = {
        id: id('debt'),
        customer_name: input.customer_name,
        customer_phone: input.customer_phone || null,
        original_amount_rwf: Math.round(Number(input.amount_rwf) || 0),
        remaining_amount_rwf: Math.round(Number(input.amount_rwf) || 0),
        items_summary: input.items_summary || '',
        due_date_iso: input.due_date_iso || null,
        status: 'open',
        payments: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      state.debts.push(debt);
      saveFallback(state);
      return debt as T;
    }
    case 'payDebt': {
      const { debt_id, amount_rwf, payment_method = 'cash' } = args[0] || {};
      const debt = state.debts.find((d) => d.id === debt_id);
      if (!debt) throw new Error('Debt not found');
      const amount = Math.round(Number(amount_rwf) || 0);
      if (amount <= 0 || amount > debt.remaining_amount_rwf) throw new Error('Invalid payment amount');
      debt.payments.push({ amount_rwf: amount, payment_method, at: new Date().toISOString() });
      debt.remaining_amount_rwf -= amount;
      debt.status = debt.remaining_amount_rwf === 0 ? 'paid' : 'partial';
      saveFallback(state);
      return debt as T;
    }
    case 'listDebts':
      return state.debts.slice().reverse() as T;
    case 'dueDebts':
      return state.debts.filter((d) => d.status !== 'paid' && d.due_date_iso && new Date(d.due_date_iso) <= new Date()) as T;
    case 'upsertInventoryItem': {
      const input = args[0] || {};
      let item = state.inventory.find((i) => i.name.toLowerCase() === String(input.name || '').toLowerCase());
      if (!item) {
        item = { id: id('item'), name: input.name, quantity_on_hand: 0, low_stock_threshold: 0, cost_price_rwf: null, selling_price_rwf: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        state.inventory.push(item);
      }
      Object.assign(item, {
        quantity_on_hand: input.quantity_on_hand ?? item.quantity_on_hand,
        low_stock_threshold: input.low_stock_threshold ?? item.low_stock_threshold,
        cost_price_rwf: input.cost_price_rwf ?? item.cost_price_rwf,
        selling_price_rwf: input.selling_price_rwf ?? item.selling_price_rwf,
        updated_at: new Date().toISOString(),
      });
      saveFallback(state);
      return item as T;
    }
    case 'listInventory':
      return state.inventory as T;
    case 'lowStock':
      return state.inventory.filter((i) => i.low_stock_threshold > 0 && i.quantity_on_hand <= i.low_stock_threshold) as T;
    case 'stageBatch': {
      const batch: StagedBatch = { id: id('batch'), kind: args[1] || 'photo_ocr', status: 'staged', entries: (args[0] || []).map((e: any, index: number) => ({ index, ...e })), created_at: new Date().toISOString() };
      state.staged.push(batch);
      saveFallback(state);
      return batch as T;
    }
    case 'listStaged':
      return state.staged.filter((b) => b.status === 'staged') as T;
    case 'confirmBatch': {
      const batch = state.staged.find((b) => b.id === args[0]);
      if (!batch) throw new Error('Batch not found');
      batch.status = 'confirmed';
      saveFallback(state);
      return { batch, created: [] } as T;
    }
    case 'discardBatch': {
      const batch = state.staged.find((b) => b.id === args[0]);
      if (!batch) throw new Error('Batch not found');
      batch.status = 'discarded';
      saveFallback(state);
      return batch as T;
    }
    case 'parseMoMo':
      return [] as T;
    case 'importMoMo':
      return { parsed: 0, imported: 0, results: [] } as T;
    case 'dailySummary':
      return summarize(state, args[0]) as T;
    case 'dailyReport':
      return '' as T;
    case 'debtReminder':
      return '' as T;
    default:
      throw new Error(`Unknown bookkeeping channel: ${channel}`);
  }
}

export const bookkeeping = {
  getSettings: () => call<BookkeepingSettings>('getSettings'),
  updateSettings: (patch: Partial<BookkeepingSettings>) => call<BookkeepingSettings>('updateSettings', patch),

  recordTransaction: (input: {
    type: TransactionType;
    payment_method: PaymentMethod;
    amount_rwf: number;
    momo_fee_rwf?: number;
    momo_tx_id?: string;
    description?: string;
    items?: Array<{ name: string; quantity: number; unit?: string; unit_price_rwf?: number }>;
  }) => call<{ transaction: BookkeepingTransaction; duplicate: boolean }>('recordTransaction', input),
  listTransactions: (filters?: { from?: string; to?: string; type?: TransactionType; limit?: number }) =>
    call<BookkeepingTransaction[]>('listTransactions', filters),

  recordDebt: (input: { customer_name: string; customer_phone?: string; amount_rwf: number; items_summary?: string; due_date_iso?: string }) =>
    call<CustomerDebt>('recordDebt', input),
  payDebt: (input: { debt_id: string; amount_rwf: number; payment_method?: PaymentMethod; note?: string }) =>
    call<CustomerDebt>('payDebt', input),
  listDebts: (filters?: { status?: string }) => call<CustomerDebt[]>('listDebts', filters),
  dueDebts: () => call<CustomerDebt[]>('dueDebts'),

  upsertInventoryItem: (input: Partial<InventoryItem> & { name: string }) => call<InventoryItem>('upsertInventoryItem', input),
  listInventory: () => call<InventoryItem[]>('listInventory'),
  lowStock: () => call<InventoryItem[]>('lowStock'),

  stageBatch: (entries: any[], kind?: 'photo_ocr' | 'momo_bulk') => call<StagedBatch>('stageBatch', entries, kind),
  listStaged: () => call<StagedBatch[]>('listStaged'),
  confirmBatch: (id: string) => call<{ batch: StagedBatch; created: any[] }>('confirmBatch', id),
  discardBatch: (id: string) => call<StagedBatch>('discardBatch', id),

  parseMoMo: (text: string) => call<ParsedMoMoSms[]>('parseMoMo', text),
  importMoMo: (text: string) => call<{ parsed: number; imported: number; results: any[] }>('importMoMo', text),

  dailySummary: (dateIso?: string) => call<DailySummary>('dailySummary', dateIso),
  dailyReport: (dateIso?: string, lang?: string) => call<string>('dailyReport', dateIso, lang),
  debtReminder: (debtId: string, lang?: string) => call<string>('debtReminder', debtId, lang),
};

export { isIpc as isBookkeepingIpc };
