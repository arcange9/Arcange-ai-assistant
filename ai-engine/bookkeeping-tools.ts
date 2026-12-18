/**
 * Bookkeeping tools for the AI agent loop.
 *
 * Lets the assistant act on the ledger in natural language: record a sale, note a
 * debt, import MoMo SMS, check the day, or produce a report — in English,
 * Kinyarwanda or French.
 *
 * Capability model adapted from Baza AI (MIT, see NOTICE.md).
 */

import { ToolDefinition } from './types.js';

export interface LedgerFacade {
  recordTransaction(input: any): { transaction: any; duplicate: boolean };
  recordDebt(input: any): any;
  payDebt(input: any): any;
  listDebts(filters?: any): any[];
  listInventory(): any[];
  upsertInventoryItem(input: any): any;
  dailySummary(dateIso?: string): any;
  lowStockItems(): any[];
}

export interface BookkeepingToolDeps {
  ledger: LedgerFacade;
  parseMoMo: (text: string) => any[];
  formatDailySummary: (summary: any, lang?: string) => string;
  language?: 'en' | 'rw' | 'fr';
}

export const BOOKKEEPING_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'bookkeeping_record_sale',
    description:
      'Record a sale in the shop ledger. Use when the user says they sold something or received money for goods.',
    parameters: {
      amount_rwf: { type: 'number', description: 'Sale amount in Rwandan francs', required: true },
      payment_method: { type: 'string', enum: ['cash', 'momo', 'credit'], description: 'How it was paid' },
      description: { type: 'string', description: 'What was sold' },
      items: {
        type: 'array',
        description: 'Optional line items: [{name, quantity, unit_price_rwf}]',
      },
    },
    riskLevel: 'low',
  },
  {
    name: 'bookkeeping_record_expense',
    description: 'Record a shop expense (transport, rent, airtime, etc.).',
    parameters: {
      amount_rwf: { type: 'number', description: 'Expense amount in RWF', required: true },
      payment_method: { type: 'string', enum: ['cash', 'momo'] },
      description: { type: 'string', description: 'What the money was spent on' },
    },
    riskLevel: 'low',
  },
  {
    name: 'bookkeeping_record_debt',
    description: 'Record that a customer owes money (credit sale).',
    parameters: {
      customer_name: { type: 'string', description: 'Customer name', required: true },
      amount_rwf: { type: 'number', description: 'Amount owed in RWF', required: true },
      customer_phone: { type: 'string', description: 'Optional phone number' },
      due_date_iso: { type: 'string', description: 'Optional due date (ISO)' },
    },
    riskLevel: 'low',
  },
  {
    name: 'bookkeeping_pay_debt',
    description: 'Record a payment against an existing customer debt.',
    parameters: {
      debt_id: { type: 'string', description: 'Debt id, or customer name to match', required: true },
      amount_rwf: { type: 'number', description: 'Amount paid in RWF', required: true },
      payment_method: { type: 'string', enum: ['cash', 'momo'] },
    },
    riskLevel: 'low',
  },
  {
    name: 'bookkeeping_import_momo',
    description:
      'Import MTN MoMo SMS notifications pasted by the user (English, Kinyarwanda or French). Duplicate transaction ids are skipped.',
    parameters: {
      sms_text: { type: 'string', description: 'The raw SMS text', required: true },
    },
    riskLevel: 'low',
  },
  {
    name: 'bookkeeping_daily_summary',
    description: 'Report the day\'s sales, expenses, net, open debts and low stock.',
    parameters: {
      date_iso: { type: 'string', description: 'Optional date (defaults to today)' },
      language: { type: 'string', enum: ['en', 'rw', 'fr'], description: 'Report language' },
    },
    riskLevel: 'low',
  },
  {
    name: 'bookkeeping_list_debts',
    description: 'List open customer debts, optionally only those due now.',
    parameters: {
      only_due: { type: 'boolean', description: 'Only debts past their due date' },
    },
    riskLevel: 'low',
  },
  {
    name: 'bookkeeping_inventory',
    description: 'Check stock levels, including low-stock items.',
    parameters: {
      only_low: { type: 'boolean', description: 'Only items at or below their low-stock threshold' },
    },
    riskLevel: 'low',
  },
];

/**
 * Register bookkeeping handlers on a ToolExecutor.
 * Returns the number of tools registered.
 */
export function registerBookkeepingTools(
  executor: { registerToolHandler: (name: string, handler: (params: any) => Promise<any>) => void },
  deps: BookkeepingToolDeps
): number {
  const { ledger, parseMoMo, formatDailySummary, language = 'en' } = deps;

  const handlers: Record<string, (params: any) => Promise<any>> = {
    bookkeeping_record_sale: async (p) =>
      ledger.recordTransaction({
        type: 'sale',
        payment_method: p.payment_method || 'cash',
        amount_rwf: p.amount_rwf,
        description: p.description || 'Sale',
        source: 'text',
        items: p.items || [],
      }),

    bookkeeping_record_expense: async (p) =>
      ledger.recordTransaction({
        type: 'expense',
        payment_method: p.payment_method || 'cash',
        amount_rwf: p.amount_rwf,
        description: p.description || 'Expense',
        source: 'text',
      }),

    bookkeeping_record_debt: async (p) =>
      ledger.recordDebt({
        customer_name: p.customer_name,
        customer_phone: p.customer_phone,
        amount_rwf: p.amount_rwf,
        due_date_iso: p.due_date_iso,
      }),

    bookkeeping_pay_debt: async (p) => {
      let debtId = p.debt_id;
      const byId = ledger.listDebts().find((d) => d.id === debtId);
      if (!byId) {
        const match = ledger.listDebts().find(
          (d) => d.status !== 'paid' && d.customer_name.toLowerCase() === String(debtId).toLowerCase()
        );
        if (!match) throw new Error(`No open debt found for '${debtId}'`);
        debtId = match.id;
      }
      return ledger.payDebt({
        debt_id: debtId,
        amount_rwf: p.amount_rwf,
        payment_method: p.payment_method || 'cash',
      });
    },

    bookkeeping_import_momo: async (p) => {
      const parsed = parseMoMo(p.sms_text);
      let imported = 0;
      for (const sms of parsed) {
        const { duplicate } = ledger.recordTransaction({
          type: sms.suggestedType,
          payment_method: 'momo',
          amount_rwf: sms.amountRwf,
          momo_fee_rwf: sms.feeRwf,
          momo_tx_id: sms.txId,
          description: sms.counterpartyName ? `MoMo — ${sms.counterpartyName}` : 'MoMo transaction',
          source: 'momo_sms',
        });
        if (!duplicate) imported += 1;
      }
      return { parsed: parsed.length, imported, transactions: parsed };
    },

    bookkeeping_daily_summary: async (p) => {
      const summary = ledger.dailySummary(p.date_iso);
      return { summary, text: formatDailySummary(summary, p.language || language) };
    },

    bookkeeping_list_debts: async (p) => {
      const rows = ledger.listDebts().filter((d) => d.status !== 'paid');
      return p.only_due ? rows.filter((d) => d.due_date_iso && new Date(d.due_date_iso) <= new Date()) : rows;
    },

    bookkeeping_inventory: async (p) =>
      p.only_low ? ledger.lowStockItems() : ledger.listInventory(),
  };

  for (const [name, handler] of Object.entries(handlers)) {
    executor.registerToolHandler(name, handler);
  }
  return Object.keys(handlers).length;
}
