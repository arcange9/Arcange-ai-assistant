/**
 * Arcange AI Assistant — Bookkeeping Reports
 *
 * Daily summary, closing report and debt reminders in English, Kinyarwanda and
 * French. Labels are data, so adding a language is a new entry, not new code.
 */

const LABELS = {
  en: {
    daily: 'Daily summary',
    sales: 'Sales',
    debtPayments: 'Debt payments received',
    stock: 'Stock purchases',
    expenses: 'Expenses',
    momoFees: 'MoMo fees',
    net: 'Net',
    transactions: 'Transactions',
    openDebts: 'Open debts',
    topItems: 'Top items',
    lowStock: 'Low stock',
    dueDebts: 'Debts due',
    noActivity: 'No activity recorded for this day.',
    cash: 'Cash',
    momo: 'MoMo',
    credit: 'Credit',
  },
  rw: {
    daily: 'Incamake y\'umunsi',
    sales: 'Ibyagurishijwe',
    debtPayments: 'Amafaranga y\'imikopo yishyuwe',
    stock: 'Ibyaguzwe mu bubiko',
    expenses: 'Ibisohoka',
    momoFees: 'Amafaranga ya MoMo',
    net: 'Inyungu isigaye',
    transactions: 'Ibikorwa',
    openDebts: 'Imikopo itarishyurwa',
    topItems: 'Ibicuruzwa byagurishijwe cyane',
    lowStock: 'Ibiri mu bubiko buke',
    dueDebts: 'Imikopo igiye kwishyurwa',
    noActivity: 'Nta gikorwa cyanditswe kuri uyu munsi.',
    cash: 'Amafaranga y\'amaboko',
    momo: 'MoMo',
    credit: 'Ideni',
  },
  fr: {
    daily: 'Résumé du jour',
    sales: 'Ventes',
    debtPayments: 'Remboursements reçus',
    stock: 'Achats de stock',
    expenses: 'Dépenses',
    momoFees: 'Frais MoMo',
    net: 'Net',
    transactions: 'Transactions',
    openDebts: 'Dettes ouvertes',
    topItems: 'Meilleurs articles',
    lowStock: 'Stock faible',
    dueDebts: 'Dettes échues',
    noActivity: 'Aucune activité enregistrée ce jour.',
    cash: 'Espèces',
    momo: 'MoMo',
    credit: 'Crédit',
  },
};

function labels(lang) {
  return LABELS[lang] || LABELS.en;
}

function formatRwf(n) {
  const v = Math.round(Number(n) || 0);
  return `${v.toLocaleString('en-US')} RWF`;
}

/** Plain-text daily summary, WhatsApp-friendly (works in chat and in the UI). */
function formatDailySummary(summary, lang = 'en') {
  const L = labels(lang);
  if (!summary.transaction_count) {
    return `${L.daily} — ${summary.date}\n\n${L.noActivity}`;
  }
  const lines = [
    `${L.daily} — ${summary.date}`,
    '',
    `${L.sales}: ${formatRwf(summary.sales_rwf)}`,
    `  ${L.cash}: ${formatRwf(summary.sales_by_method.cash)} · ${L.momo}: ${formatRwf(summary.sales_by_method.momo)} · ${L.credit}: ${formatRwf(summary.sales_by_method.credit)}`,
    `${L.debtPayments}: ${formatRwf(summary.debt_payments_rwf)}`,
    `${L.stock}: ${formatRwf(summary.stock_purchases_rwf)}`,
    `${L.expenses}: ${formatRwf(summary.expenses_rwf)}`,
    `${L.momoFees}: ${formatRwf(summary.momo_fees_rwf)}`,
    `${L.net}: ${formatRwf(summary.net_rwf)}`,
    '',
    `${L.transactions}: ${summary.transaction_count}`,
    `${L.openDebts}: ${formatRwf(summary.open_debts_rwf)}`,
  ];

  if (summary.top_items.length) {
    lines.push('', `${L.topItems}:`);
    for (const item of summary.top_items) {
      lines.push(`• ${item.name} — ${item.quantity} × (${formatRwf(item.revenue_rwf)})`);
    }
  }
  if (summary.low_stock.length) {
    lines.push('', `${L.lowStock}:`);
    for (const item of summary.low_stock) {
      lines.push(`• ${item.name} — ${item.quantity_on_hand} left (threshold ${item.low_stock_threshold})`);
    }
  }
  return lines.join('\n');
}

/** Debt reminder text a shopkeeper can forward to a customer. */
function buildDebtReminder(debt, lang = 'en') {
  const remaining = formatRwf(debt.remaining_amount_rwf);
  if (lang === 'rw') {
    return `Muraho ${debt.customer_name}, mufite umukopo wa ${remaining}. Mwabasha kuwishyura? Murakoze.`;
  }
  if (lang === 'fr') {
    return `Bonjour ${debt.customer_name}, vous avez une dette de ${remaining}. Pouvez-vous la régler ? Merci.`;
  }
  return `Hello ${debt.customer_name}, you have an outstanding balance of ${remaining}. Could you settle it? Thank you.`;
}

module.exports = { formatDailySummary, buildDebtReminder, formatRwf, labels, LABELS };
