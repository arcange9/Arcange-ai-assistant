import React, { useEffect, useState } from 'react';
import {
  Wallet, Plus, Smartphone, Users, Package, FileText,
  TrendingUp, TrendingDown, Copy, Check, AlertTriangle, RefreshCw
} from 'lucide-react';
import { useBookkeepingStore } from '../stores/bookkeepingStore';
import { cn } from '../lib/utils';

type Tab = 'overview' | 'ledger' | 'debts' | 'inventory' | 'momo' | 'report';

const TABS: Array<{ id: Tab; label: string; icon: React.ComponentType<any> }> = [
  { id: 'overview', label: 'Overview', icon: TrendingUp },
  { id: 'ledger', label: 'Ledger', icon: Wallet },
  { id: 'debts', label: 'Debts', icon: Users },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'momo', label: 'MoMo Import', icon: Smartphone },
  { id: 'report', label: 'Report', icon: FileText },
];

const fmt = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;

export const BookkeepingPanel: React.FC = () => {
  const {
    loading, error, settings, transactions, debts, inventory, summary, report,
    load, setLanguage, addTransaction, addDebt, payDebt, saveItem, importMoMo, refreshReport, clearError,
  } = useBookkeepingStore();

  const [tab, setTab] = useState<Tab>('overview');
  const [copied, setCopied] = useState(false);

  // Quick sale form
  const [sale, setSale] = useState({ amount: '', description: '', method: 'cash' as 'cash' | 'momo' | 'credit' });
  // Debt form
  const [debtForm, setDebtForm] = useState({ name: '', phone: '', amount: '', due: '' });
  // Inventory form
  const [itemForm, setItemForm] = useState({ name: '', qty: '', price: '', threshold: '' });
  // MoMo paste
  const [momoText, setMomoText] = useState('');
  const [momoResult, setMomoResult] = useState<string | null>(null);

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (tab === 'report') refreshReport();
  }, [tab]);

  const handleSale = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(sale.amount);
    if (!amount || amount <= 0) return;
    const { duplicate } = await addTransaction({
      type: 'sale',
      payment_method: sale.method,
      amount_rwf: amount,
      description: sale.description || 'Sale',
    });
    if (duplicate) clearError();
    setSale({ amount: '', description: '', method: sale.method });
  };

  const handleDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!debtForm.name.trim() || !Number(debtForm.amount)) return;
    await addDebt({
      customer_name: debtForm.name.trim(),
      customer_phone: debtForm.phone || undefined,
      amount_rwf: Number(debtForm.amount),
      due_date_iso: debtForm.due ? new Date(debtForm.due).toISOString() : undefined,
    });
    setDebtForm({ name: '', phone: '', amount: '', due: '' });
  };

  const handleItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm.name.trim()) return;
    await saveItem({
      name: itemForm.name.trim(),
      quantity_on_hand: itemForm.qty ? Number(itemForm.qty) : undefined,
      selling_price_rwf: itemForm.price ? Number(itemForm.price) : undefined,
      low_stock_threshold: itemForm.threshold ? Number(itemForm.threshold) : undefined,
    } as any);
    setItemForm({ name: '', qty: '', price: '', threshold: '' });
  };

  const handleMomo = async () => {
    if (!momoText.trim()) return;
    const result = await importMoMo(momoText);
    setMomoResult(
      result.parsed === 0
        ? 'No MoMo SMS detected in that text. Paste the full SMS notification.'
        : `Parsed ${result.parsed} message(s), imported ${result.imported} new transaction(s).`
    );
    setMomoText('');
  };

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable */ }
  };

  const openDebts = debts.filter((d) => d.status !== 'paid');

  return (
    <div className="h-full flex flex-col p-6 overflow-y-auto">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center">
            <Wallet className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Bookkeeping</h2>
            <p className="text-xs text-gray-400">{settings.shopName} · {settings.currency} · {openDebts.length} open debt(s)</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={settings.language}
            onChange={(e) => setLanguage(e.target.value as any)}
            className="bg-[#0B1120] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-gray-300"
          >
            <option value="en">English</option>
            <option value="rw">Kinyarwanda</option>
            <option value="fr">Français</option>
          </select>
          <button onClick={() => load()} className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300" title="Refresh">
            <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={clearError} className="text-red-300/70 hover:text-red-200">dismiss</button>
        </div>
      )}

      <div className="flex gap-1 mb-5 overflow-x-auto">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs whitespace-nowrap transition-colors',
              tab === id ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'text-gray-400 hover:bg-white/5'
            )}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && summary && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Sales today', value: summary.sales_rwf, tone: 'text-emerald-400' },
              { label: 'Net', value: summary.net_rwf, tone: summary.net_rwf >= 0 ? 'text-emerald-400' : 'text-red-400' },
              { label: 'Open debts', value: summary.open_debts_rwf, tone: 'text-amber-400' },
              { label: 'Transactions', value: summary.transaction_count, tone: 'text-blue-400', raw: true },
            ].map((card) => (
              <div key={card.label} className="rounded-xl border border-white/10 bg-[#0B1120] p-4">
                <p className="text-[11px] uppercase tracking-wide text-gray-500">{card.label}</p>
                <p className={cn('mt-1 text-lg font-bold', card.tone)}>
                  {card.raw ? card.value : fmt(Number(card.value))}
                </p>
              </div>
            ))}
          </div>

          <form onSubmit={handleSale} className="rounded-xl border border-white/10 bg-[#0B1120] p-4">
            <p className="text-xs font-semibold text-gray-300 mb-3">Quick sale</p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                value={sale.amount} onChange={(e) => setSale({ ...sale, amount: e.target.value })}
                placeholder="Amount (RWF)" inputMode="numeric"
                className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600"
              />
              <input
                value={sale.description} onChange={(e) => setSale({ ...sale, description: e.target.value })}
                placeholder="Description"
                className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600"
              />
              <select
                value={sale.method} onChange={(e) => setSale({ ...sale, method: e.target.value as any })}
                className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-gray-300"
              >
                <option value="cash">Cash</option>
                <option value="momo">MoMo</option>
                <option value="credit">Credit</option>
              </select>
              <button type="submit" className="rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium px-3 py-2 flex items-center justify-center gap-1.5">
                <Plus className="w-4 h-4" /> Record
              </button>
            </div>
          </form>

          {summary.low_stock.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
              <p className="text-xs font-semibold text-amber-300 mb-2">Low stock</p>
              <div className="flex flex-wrap gap-2">
                {summary.low_stock.map((i) => (
                  <span key={i.name} className="rounded-full bg-amber-500/20 px-2.5 py-1 text-[11px] text-amber-200">
                    {i.name} — {i.quantity_on_hand} left
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'ledger' && (
        <div className="rounded-xl border border-white/10 bg-[#0B1120] overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500 border-b border-white/10">
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Method</th>
                <th className="px-4 py-2.5">Description</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {transactions.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-500 text-xs">No transactions yet.</td></tr>
              )}
              {transactions.map((t) => (
                <tr key={t.id} className="border-b border-white/5 last:border-0">
                  <td className="px-4 py-2.5 text-gray-400 text-xs whitespace-nowrap">
                    {new Date(t.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] uppercase',
                      t.type === 'sale' && 'bg-emerald-500/15 text-emerald-300',
                      t.type === 'expense' && 'bg-red-500/15 text-red-300',
                      t.type === 'stock_purchase' && 'bg-blue-500/15 text-blue-300',
                      t.type === 'debt_payment' && 'bg-amber-500/15 text-amber-300',
                    )}>{t.type.replace('_', ' ')}</span>
                  </td>
                  <td className="px-4 py-2.5 text-gray-400 text-xs">{t.payment_method}</td>
                  <td className="px-4 py-2.5 text-gray-300 text-xs">{t.description || '—'}</td>
                  <td className="px-4 py-2.5 text-right font-medium text-white">{fmt(t.amount_rwf)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'debts' && (
        <div className="space-y-4">
          <form onSubmit={handleDebt} className="rounded-xl border border-white/10 bg-[#0B1120] p-4">
            <p className="text-xs font-semibold text-gray-300 mb-3">New debt</p>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input value={debtForm.name} onChange={(e) => setDebtForm({ ...debtForm, name: e.target.value })}
                placeholder="Customer name" className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600" />
              <input value={debtForm.phone} onChange={(e) => setDebtForm({ ...debtForm, phone: e.target.value })}
                placeholder="Phone" className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600" />
              <input value={debtForm.amount} onChange={(e) => setDebtForm({ ...debtForm, amount: e.target.value })}
                placeholder="Amount" inputMode="numeric" className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600" />
              <input value={debtForm.due} onChange={(e) => setDebtForm({ ...debtForm, due: e.target.value })}
                type="date" className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-gray-300" />
              <button type="submit" className="rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium px-3 py-2">Add debt</button>
            </div>
          </form>

          <div className="space-y-2">
            {debts.length === 0 && <p className="text-xs text-gray-500">No debts recorded.</p>}
            {debts.map((d) => (
              <div key={d.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#0B1120] p-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-white font-medium truncate">{d.customer_name}</p>
                  <p className="text-[11px] text-gray-500">
                    {d.customer_phone || 'no phone'} · {d.status} · {d.due_date_iso ? `due ${new Date(d.due_date_iso).toLocaleDateString()}` : 'no due date'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-amber-300">{fmt(d.remaining_amount_rwf)}</p>
                  <p className="text-[10px] text-gray-500">of {fmt(d.original_amount_rwf)}</p>
                </div>
                {d.status !== 'paid' && (
                  <button
                    onClick={() => {
                      const raw = window.prompt(`Payment amount for ${d.customer_name} (max ${d.remaining_amount_rwf} RWF)`);
                      const amount = Number(raw);
                      if (amount > 0) payDebt({ debt_id: d.id, amount_rwf: amount, payment_method: 'cash' });
                    }}
                    className="rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 px-3 py-1.5 text-xs text-emerald-300"
                  >
                    Record payment
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="space-y-4">
          <form onSubmit={handleItem} className="rounded-xl border border-white/10 bg-[#0B1120] p-4">
            <p className="text-xs font-semibold text-gray-300 mb-3">Add or update item</p>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                placeholder="Item name" className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600" />
              <input value={itemForm.qty} onChange={(e) => setItemForm({ ...itemForm, qty: e.target.value })}
                placeholder="Qty on hand" inputMode="numeric" className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600" />
              <input value={itemForm.price} onChange={(e) => setItemForm({ ...itemForm, price: e.target.value })}
                placeholder="Selling price" inputMode="numeric" className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600" />
              <input value={itemForm.threshold} onChange={(e) => setItemForm({ ...itemForm, threshold: e.target.value })}
                placeholder="Low-stock alert at" inputMode="numeric" className="bg-[#050816] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600" />
              <button type="submit" className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-3 py-2">Save item</button>
            </div>
          </form>

          <div className="rounded-xl border border-white/10 bg-[#0B1120] overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500 border-b border-white/10">
                  <th className="px-4 py-2.5">Item</th>
                  <th className="px-4 py-2.5 text-right">On hand</th>
                  <th className="px-4 py-2.5 text-right">Price</th>
                  <th className="px-4 py-2.5 text-right">Alert at</th>
                </tr>
              </thead>
              <tbody>
                {inventory.length === 0 && (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-gray-500 text-xs">No items yet.</td></tr>
                )}
                {inventory.map((i) => {
                  const low = i.low_stock_threshold > 0 && i.quantity_on_hand <= i.low_stock_threshold;
                  return (
                    <tr key={i.id} className="border-b border-white/5 last:border-0">
                      <td className="px-4 py-2.5 text-gray-200">{i.name}</td>
                      <td className={cn('px-4 py-2.5 text-right', low ? 'text-amber-300 font-semibold' : 'text-gray-300')}>{i.quantity_on_hand}</td>
                      <td className="px-4 py-2.5 text-right text-gray-300">{i.selling_price_rwf != null ? fmt(i.selling_price_rwf) : '—'}</td>
                      <td className="px-4 py-2.5 text-right text-gray-500">{i.low_stock_threshold || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'momo' && (
        <div className="space-y-3">
          <p className="text-xs text-gray-400">
            Paste one or more MTN MoMo SMS messages (English, Kinyarwanda or French). Duplicate transaction IDs are ignored.
          </p>
          <textarea
            value={momoText}
            onChange={(e) => setMomoText(e.target.value)}
            rows={7}
            placeholder={'You have received 15,000 RWF from MUKAMANA Alice (250788123456). Financial Transaction Id: 1234567890. Your new balance: 45,000 RWF.'}
            className="w-full bg-[#050816] border border-white/10 rounded-xl px-3 py-2.5 text-xs text-white placeholder-gray-600 font-mono"
          />
          <div className="flex items-center gap-2">
            <button onClick={handleMomo} disabled={!momoText.trim()}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-medium px-4 py-2 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4" /> Import MoMo SMS
            </button>
            {momoResult && <p className="text-xs text-gray-300">{momoResult}</p>}
          </div>
        </div>
      )}

      {tab === 'report' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button onClick={() => refreshReport()} className="rounded-lg bg-white/5 hover:bg-white/10 px-3 py-2 text-xs text-gray-300 flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Regenerate
            </button>
            <button onClick={copyReport} className="rounded-lg bg-white/5 hover:bg-white/10 px-3 py-2 text-xs text-gray-300 flex items-center gap-1.5">
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy report'}
            </button>
          </div>
          <pre className="whitespace-pre-wrap rounded-xl border border-white/10 bg-[#050816] p-4 text-xs text-gray-200 font-mono leading-relaxed">
            {report || 'No report generated yet.'}
          </pre>
        </div>
      )}
    </div>
  );
};
