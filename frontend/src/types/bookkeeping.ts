/**
 * Bookkeeping types — shared shape between the IPC bridge and the UI.
 * Capability model adapted from Baza AI (MIT, see NOTICE.md).
 */

export type TransactionType = 'sale' | 'stock_purchase' | 'expense' | 'debt_payment';
export type PaymentMethod = 'cash' | 'momo' | 'credit';
export type TransactionSource = 'text' | 'voice' | 'momo_sms' | 'photo_batch' | 'manual';
export type BookkeepingLanguage = 'en' | 'rw' | 'fr';

export interface LineItem {
  name: string;
  quantity: number;
  unit?: string;
  unit_price_rwf?: number | null;
}

export interface BookkeepingTransaction {
  id: string;
  type: TransactionType;
  payment_method: PaymentMethod;
  amount_rwf: number;
  momo_fee_rwf: number;
  momo_tx_id: string | null;
  description: string;
  source: TransactionSource;
  related_debt_id: string | null;
  items: LineItem[];
  created_at: string;
}

export interface DebtPayment {
  amount_rwf: number;
  payment_method: PaymentMethod;
  note?: string;
  at: string;
}

export interface CustomerDebt {
  id: string;
  customer_name: string;
  customer_phone: string | null;
  original_amount_rwf: number;
  remaining_amount_rwf: number;
  items_summary: string;
  due_date_iso: string | null;
  status: 'open' | 'partial' | 'paid';
  payments: DebtPayment[];
  created_at: string;
  updated_at: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  quantity_on_hand: number;
  low_stock_threshold: number;
  cost_price_rwf: number | null;
  selling_price_rwf: number | null;
  created_at: string;
  updated_at: string;
}

export interface StagedEntry {
  index: number;
  type: TransactionType;
  payment_method: PaymentMethod;
  amount_rwf: number;
  description: string;
  customer_name: string | null;
  items: LineItem[];
}

export interface StagedBatch {
  id: string;
  kind: 'photo_ocr' | 'momo_bulk';
  status: 'staged' | 'confirmed' | 'discarded';
  entries: StagedEntry[];
  created_at: string;
}

export interface ParsedMoMoSms {
  rawText: string;
  txId?: string;
  direction: 'in' | 'out';
  amountRwf: number;
  feeRwf: number;
  counterpartyName?: string;
  counterpartyPhone?: string;
  balanceAfterRwf?: number;
  suggestedType: TransactionType;
}

export interface DailySummary {
  date: string;
  sales_rwf: number;
  debt_payments_rwf: number;
  stock_purchases_rwf: number;
  expenses_rwf: number;
  momo_fees_rwf: number;
  net_rwf: number;
  transaction_count: number;
  sales_by_method: Record<PaymentMethod, number>;
  open_debts_rwf: number;
  top_items: Array<{ name: string; quantity: number; revenue_rwf: number }>;
  low_stock: Array<{ name: string; quantity_on_hand: number; low_stock_threshold: number }>;
}

export interface BookkeepingSettings {
  shopName: string;
  currency: string;
  language: BookkeepingLanguage;
}
