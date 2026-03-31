// ── TYPES ─────────────────────────────────────────────────────────────────
export type SectorType = 'Stock' | 'Mutual Fund' | 'Gold' | 'Silver' | 'Bitcoin' | 'Land' | 'Others';
export type CurrencyType = 'INR' | 'USD' | 'SAR';

export interface Transaction {
  id: string;
  asset: string;
  qty: number;
  price: number;
  type: 'BUY' | 'SELL';
  sector: SectorType;
  date: string;
}

export interface PricePoint {
  date: string;
  time: string;
  price: number;
  ts: number;
}

export interface DividendRecord {
  id: string;
  stock: string;
  units: number;
  perShare: number;
  total: number;
  date: string;
}

export interface BonusRecord {
  id: string;
  stock: string;
  units: number;
  date: string;
  note: string;
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  deadline: string;
  color: string;
  linkedAssets: string[];
  createdAt: string;
  badges: string[];
}

export interface AlertConfig {
  range: number;
}

export interface HoldingData {
  units: number;
  cost: number;
  sector: SectorType;
  avg: number;
  current: number;
  value: number;
  pnl: number;
  pnlPct: number;
}

// ── SECTOR META ────────────────────────────────────────────────────────────
export const SECTOR_META: Record<SectorType, { unit: string; pp: string; col: string }> = {
  'Stock':       { unit: 'Units',  pp: 'share',  col: '#3b82f6' },
  'Mutual Fund': { unit: 'Units',  pp: 'unit',   col: '#8b5cf6' },
  'Gold':        { unit: 'Grams',  pp: 'gram',   col: '#f0b429' },
  'Silver':      { unit: 'Grams',  pp: 'gram',   col: '#94a3b8' },
  'Bitcoin':     { unit: 'BTC',    pp: 'BTC',    col: '#f97316' },
  'Land':        { unit: 'Sq ft',  pp: 'sq ft',  col: '#22c55e' },
  'Others':      { unit: 'Units',  pp: 'unit',   col: '#14b8a6' },
};

export const getMeta = (s: string) => SECTOR_META[s as SectorType] ?? SECTOR_META['Others'];

// ── CURRENCY ───────────────────────────────────────────────────────────────
export const RATES: Record<CurrencyType, number> = { INR: 1, USD: 0.012, SAR: 0.045 };
export const SYMS: Record<CurrencyType, string>  = { INR: '₹', USD: '$', SAR: '﷼' };

export function formatCurrency(v: number, currency: CurrencyType): string {
  const rate = RATES[currency] ?? 1;
  const val  = v * rate;
  const abs  = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  const sym  = SYMS[currency];
  if (currency === 'INR') {
    if (abs >= 1e7) return sign + sym + (abs / 1e7).toFixed(2) + 'Cr';
    if (abs >= 1e5) return sign + sym + (abs / 1e5).toFixed(2) + 'L';
    if (abs >= 1e3) return sign + sym + (abs / 1e3).toFixed(1) + 'K';
    return sign + sym + abs.toFixed(2);
  }
  if (abs >= 1e6) return sign + sym + (abs / 1e6).toFixed(2) + 'M';
  if (abs >= 1e3) return sign + sym + (abs / 1e3).toFixed(1) + 'K';
  return sign + sym + abs.toFixed(2);
}

export function formatPct(v: number): string {
  return (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
}

export function genId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

export function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

// ── STORAGE KEYS ───────────────────────────────────────────────────────────
export const KEYS = {
  txns:       'mat_txns',
  prices:     'mat_prices',
  priceHist:  'mat_priceHist',
  realised:   'mat_realised',
  dividends:  'mat_dividends',
  bonus:      'mat_bonus',
  goals:      'mat_goals',
  alerts:     'mat_alerts',
  milestones: 'mat_milestones',
  user:       'mat_user',
  currency:   'mat_currency',
};

export function loadData<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

export function saveData(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(key, JSON.stringify(value));
}

// ── PORTFOLIO CALCULATION ──────────────────────────────────────────────────
export function calcPortfolio(
  txns: Transaction[],
  bonusShares: BonusRecord[],
  prices: Record<string, number>
): Record<string, HoldingData> {
  const p: Record<string, { units: number; cost: number; sector: SectorType }> = {};

  // Bonus shares add units at 0 cost
  bonusShares.forEach(b => {
    if (!p[b.stock]) p[b.stock] = { units: 0, cost: 0, sector: 'Stock' };
    p[b.stock].units += b.units;
  });

  const tmpR: Record<string, number> = {};

  txns.forEach(t => {
    if (!p[t.asset]) p[t.asset] = { units: 0, cost: 0, sector: t.sector };
    else if (t.sector) p[t.asset].sector = t.sector;

    if (t.type === 'BUY') {
      p[t.asset].units += t.qty;
      p[t.asset].cost  += t.price * t.qty;
    } else {
      const avg = p[t.asset].units > 0 ? p[t.asset].cost / p[t.asset].units : 0;
      tmpR[t.asset] = (tmpR[t.asset] ?? 0) + (t.price - avg) * t.qty;
      p[t.asset].units -= t.qty;
      p[t.asset].cost  -= avg * t.qty;
    }
  });

  const result: Record<string, HoldingData> = {};
  Object.keys(p).forEach(a => {
    const d = p[a];
    const avg     = d.units > 0 ? d.cost / d.units : 0;
    const current = prices[a] ?? avg;
    const value   = current * d.units;
    const pnl     = (current - avg) * d.units;
    const pnlPct  = avg > 0 ? ((current - avg) / avg) * 100 : 0;
    result[a] = { units: d.units, cost: d.cost, sector: d.sector, avg, current, value, pnl, pnlPct };
  });

  return result;
}

export function calcRealised(txns: Transaction[], prices: Record<string, number>): Record<string, number> {
  const p: Record<string, { units: number; cost: number }> = {};
  const r: Record<string, number> = {};
  txns.forEach(t => {
    if (!p[t.asset]) p[t.asset] = { units: 0, cost: 0 };
    if (t.type === 'BUY') {
      p[t.asset].units += t.qty;
      p[t.asset].cost  += t.price * t.qty;
    } else {
      const avg = p[t.asset].units > 0 ? p[t.asset].cost / p[t.asset].units : 0;
      r[t.asset] = (r[t.asset] ?? 0) + (t.price - avg) * t.qty;
      p[t.asset].units -= t.qty;
      p[t.asset].cost  -= avg * t.qty;
    }
  });
  return r;
}

// ── GOAL PROGRESS ─────────────────────────────────────────────────────────
export function calcGoalProgress(
  goal: Goal,
  portfolio: Record<string, HoldingData>
): { saved: number; pct: number } {
  let saved = 0;
  if (goal.linkedAssets?.length) {
    goal.linkedAssets.forEach(a => { if (portfolio[a]) saved += portfolio[a].value; });
  } else {
    Object.values(portfolio).forEach(d => { if (d.units > 0.0001) saved += d.value; });
  }
  const pct = goal.target > 0 ? Math.min((saved / goal.target) * 100, 100) : 0;
  return { saved, pct };
}

// ── MILESTONES ────────────────────────────────────────────────────────────
export const MILESTONES = [
  { pct: 25,  msg: "You're on the track bro! 💪",        emoji: '🎖', badge: '25% Hustler'  },
  { pct: 50,  msg: "Let's be strong! You're halfway 🔥",  emoji: '🏅', badge: '50% Grinder'  },
  { pct: 80,  msg: "Brooo You nailed it! Almost there 🎯", emoji: '🥇', badge: '80% Beast'    },
  { pct: 100, msg: "You got your wings brooo! 🦅",         emoji: '🏆', badge: '100% Legend'  },
];

// ── APP UPDATES ────────────────────────────────────────────────────────────
export const APP_UPDATES = [
  {
    version: 'v2.0', date: '2026-03-31', title: 'Full PRO Next.js Release',
    notes: [
      'Migrated to Next.js 14 (App Router)',
      'Premium dark navy + gold theme',
      'Earth loading animation with walking person',
      'Fixed FAB + button — Add Transaction & Import Excel',
      'Fixed Goals page — each goal shows as separate clean card',
      'Dividend tracker with pie chart + edit',
      'Bonus shares tracking + auto-add to holdings',
      'Price history auto-capture on every update',
      'Volatility dashboard (All time / 7d / 30d)',
      'Auto alerts from price history',
      'Goal milestones 25/50/80/100% with badges + confetti',
      'Zerodha Combined import (Row 23, Col B/F/K)',
      'Currency fix — INR stays INR (no wrong multiplication)',
      'Edit transactions with pre-fill',
      'AI Finance Advisor chatbot (Tamil + English)',
      'Asset detail slide-up with full history',
    ]
  },
  {
    version: 'v1.5', date: '2026-03-15', title: 'Goals & Import',
    notes: ['Goals page', 'Excel import', 'Sector filters', 'Export Excel']
  },
  {
    version: 'v1.0', date: '2026-03-01', title: 'Initial Release',
    notes: ['Portfolio tracking', 'Buy/Sell transactions', 'P&L calculation', 'Multi-currency']
  },
];
