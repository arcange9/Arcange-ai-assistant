/**
 * Arcange AI Assistant — Bookkeeping Service
 *
 * Wires the ledger, MoMo parser and reports into IPC handlers so the renderer
 * and the AI engine share one source of truth.
 */

const { BookkeepingLedger } = require('./ledger');
const { parseMoMoSmsMessages } = require('./momo-parser');
const { formatDailySummary, buildDebtReminder, formatRwf } = require('./reports');

/**
 * Register bookkeeping IPC handlers.
 * @param {{ ipcMain: any, dataDir: string }} deps
 */
function initializeBookkeeping({ ipcMain, dataDir }) {
  const ledger = new BookkeepingLedger(dataDir);

  const handlers = {
    // Settings
    'bookkeeping:getSettings': () => ledger.getSettings(),
    'bookkeeping:updateSettings': (_e, patch) => ledger.updateSettings(patch || {}),

    // Transactions
    'bookkeeping:recordTransaction': (_e, input) => ledger.recordTransaction(input || {}),
    'bookkeeping:listTransactions': (_e, filters) => ledger.listTransactions(filters || {}),

    // Debts
    'bookkeeping:recordDebt': (_e, input) => ledger.recordDebt(input || {}),
    'bookkeeping:payDebt': (_e, input) => ledger.payDebt(input || {}),
    'bookkeeping:listDebts': (_e, filters) => ledger.listDebts(filters || {}),
    'bookkeeping:dueDebts': () => ledger.dueDebts(),

    // Inventory
    'bookkeeping:upsertInventoryItem': (_e, input) => ledger.upsertInventoryItem(input || {}),
    'bookkeeping:listInventory': () => ledger.listInventory(),
    'bookkeeping:lowStock': () => ledger.lowStockItems(),

    // Staged batches
    'bookkeeping:stageBatch': (_e, entries, kind) => ledger.stageBatch(entries || [], kind),
    'bookkeeping:listStaged': () => ledger.listStaged(),
    'bookkeeping:confirmBatch': (_e, id) => ledger.confirmBatch(id),
    'bookkeeping:discardBatch': (_e, id) => ledger.discardBatch(id),

    // MoMo + reports
    'bookkeeping:parseMoMo': (_e, text) => parseMoMoSmsMessages(text),
    'bookkeeping:dailySummary': (_e, dateIso) => ledger.dailySummary(dateIso),
    'bookkeeping:dailyReport': (_e, dateIso, lang) =>
      formatDailySummary(ledger.dailySummary(dateIso), lang || ledger.getSettings().language || 'en'),
    'bookkeeping:debtReminder': (_e, debtId, lang) => {
      const debt = ledger.listDebts().find((d) => d.id === debtId);
      if (!debt) throw new Error(`Debt '${debtId}' not found`);
      return buildDebtReminder(debt, lang || ledger.getSettings().language || 'en');
    },

    // Import a pasted MoMo SMS batch straight into the ledger.
    'bookkeeping:importMoMo': (_e, text) => {
      const parsed = parseMoMoSmsMessages(text);
      const results = [];
      for (const sms of parsed) {
        const { transaction, duplicate } = ledger.recordTransaction({
          type: sms.suggestedType,
          payment_method: 'momo',
          amount_rwf: sms.amountRwf,
          momo_fee_rwf: sms.feeRwf,
          momo_tx_id: sms.txId,
          description: sms.counterpartyName
            ? `${sms.direction === 'in' ? 'From' : 'To'} ${sms.counterpartyName}`
            : 'MoMo transaction',
          source: 'momo_sms',
        });
        results.push({ transaction, duplicate });
      }
      return { parsed: parsed.length, imported: results.filter((r) => !r.duplicate).length, results };
    },
  };

  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, handler);
  }

  return { ledger, handlers };
}

module.exports = { initializeBookkeeping };
