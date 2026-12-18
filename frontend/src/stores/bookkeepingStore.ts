/**
 * Bookkeeping store — one place the panel and chat share.
 */

import { create } from 'zustand';
import { bookkeeping } from '../lib/bookkeeping';
import type {
  BookkeepingSettings,
  BookkeepingTransaction,
  CustomerDebt,
  DailySummary,
  InventoryItem,
  PaymentMethod,
  TransactionType,
} from '../types/bookkeeping';

interface BookkeepingStore {
  loading: boolean;
  error: string | null;
  settings: BookkeepingSettings;
  transactions: BookkeepingTransaction[];
  debts: CustomerDebt[];
  inventory: InventoryItem[];
  summary: DailySummary | null;
  report: string;

  load: () => Promise<void>;
  setLanguage: (lang: 'en' | 'rw' | 'fr') => Promise<void>;
  addTransaction: (input: {
    type: TransactionType;
    payment_method: PaymentMethod;
    amount_rwf: number;
    description?: string;
    items?: Array<{ name: string; quantity: number; unit?: string; unit_price_rwf?: number }>;
  }) => Promise<{ duplicate: boolean }>;
  addDebt: (input: { customer_name: string; customer_phone?: string; amount_rwf: number; items_summary?: string; due_date_iso?: string }) => Promise<void>;
  payDebt: (input: { debt_id: string; amount_rwf: number; payment_method?: PaymentMethod }) => Promise<void>;
  saveItem: (input: Partial<InventoryItem> & { name: string }) => Promise<void>;
  importMoMo: (text: string) => Promise<{ parsed: number; imported: number }>;
  refreshReport: (lang?: 'en' | 'rw' | 'fr') => Promise<void>;
  clearError: () => void;
}

const DEFAULT_SETTINGS: BookkeepingSettings = { shopName: 'My Shop', currency: 'RWF', language: 'en' };

export const useBookkeepingStore = create<BookkeepingStore>((set, get) => ({
  loading: false,
  error: null,
  settings: DEFAULT_SETTINGS,
  transactions: [],
  debts: [],
  inventory: [],
  summary: null,
  report: '',

  load: async () => {
    set({ loading: true, error: null });
    try {
      const [settings, transactions, debts, inventory, summary] = await Promise.all([
        bookkeeping.getSettings(),
        bookkeeping.listTransactions({ limit: 100 }),
        bookkeeping.listDebts(),
        bookkeeping.listInventory(),
        bookkeeping.dailySummary(),
      ]);
      set({ settings, transactions, debts, inventory, summary, loading: false });
    } catch (err: any) {
      set({ error: err.message || 'Failed to load bookkeeping data', loading: false });
    }
  },

  setLanguage: async (lang) => {
    const settings = await bookkeeping.updateSettings({ language: lang });
    set({ settings });
    await get().refreshReport(lang);
  },

  addTransaction: async (input) => {
    try {
      const { duplicate } = await bookkeeping.recordTransaction(input);
      await get().load();
      return { duplicate };
    } catch (err: any) {
      set({ error: err.message });
      throw err;
    }
  },

  addDebt: async (input) => {
    try {
      await bookkeeping.recordDebt(input);
      await get().load();
    } catch (err: any) {
      set({ error: err.message });
      throw err;
    }
  },

  payDebt: async (input) => {
    try {
      await bookkeeping.payDebt(input);
      await get().load();
    } catch (err: any) {
      set({ error: err.message });
      throw err;
    }
  },

  saveItem: async (input) => {
    try {
      await bookkeeping.upsertInventoryItem(input);
      await get().load();
    } catch (err: any) {
      set({ error: err.message });
      throw err;
    }
  },

  importMoMo: async (text) => {
    try {
      const result = await bookkeeping.importMoMo(text);
      await get().load();
      return result;
    } catch (err: any) {
      set({ error: err.message });
      throw err;
    }
  },

  refreshReport: async (lang) => {
    try {
      const report = await bookkeeping.dailyReport(undefined, lang || get().settings.language);
      set({ report });
    } catch (err: any) {
      set({ error: err.message });
    }
  },

  clearError: () => set({ error: null }),
}));
