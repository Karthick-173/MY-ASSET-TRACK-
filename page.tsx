'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Transaction, DividendRecord, BonusRecord, Goal, PricePoint, CurrencyType,
  KEYS, loadData, saveData, genId, todayStr,
  calcPortfolio, calcRealised, calcGoalProgress, getMeta,
  formatCurrency as cf, formatPct as pct,
  MILESTONES, APP_UPDATES, SECTOR_META, RATES, SYMS,
} from './lib/store';

// ── DYNAMIC IMPORTS for Chart.js & XLSX (client-only) ──────────────────────
import dynamic from 'next/dynamic';
// We lazy-load chart components to avoid SSR issues
const Line = dynamic(() => import('react-chartjs-2').then(m => m.Line), { ssr: false });
const Doughnut = dynamic(() => import('react-chartjs-2').then(m => m.Doughnut), { ssr: false });

// ── CHART.JS REGISTRATION ──────────────────────────────────────────────────
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement,
  LineElement, ArcElement, Tooltip, Filler,
} from 'chart.js';
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, ArcElement, Tooltip, Filler);

// ══════════════════════════════════════════════
// TYPES
// ══════════════════════════════════════════════
type Page   = 'home' | 'portfolio' | 'actions' | 'goals' | 'more';
type ActTab = 'prices' | 'volatility' | 'dividends' | 'bonus' | 'import';
type MoreTab = 'alerts' | 'history' | 'updates' | 'chatbot';
type GoalFilter = 'all' | 'active' | 'achieved' | 'badges';
type VolFilter  = 'all' | '7d' | '30d';

interface ToastItem { id: string; msg: string; type: 'ok' | 'err'; }
interface VictoryState { open: boolean; emoji: string; title: string; msg: string; }
interface ImportRow { sym: string; qty: number; price: number; sector: string; selected: boolean; }

// ══════════════════════════════════════════════
// MAIN APP COMPONENT
// ══════════════════════════════════════════════
export default function App() {
  // ── INIT STATE ────────────────────────────────
  const [loaded, setLoaded]             = useState(false);
  const [loaderPct, setLoaderPct]       = useState(0);
  const [showWelcome, setShowWelcome]   = useState(false);
  const [username, setUsername]         = useState('');
  const [nameInput, setNameInput]       = useState('');
  const [currency, setCurrencyState]    = useState<CurrencyType>('INR');

  // ── DATA STATE ────────────────────────────────
  const [txns, setTxns]                 = useState<Transaction[]>([]);
  const [prices, setPrices]             = useState<Record<string, number>>({});
  const [priceHist, setPriceHist]       = useState<Record<string, PricePoint[]>>({});
  const [dividends, setDividends]       = useState<DividendRecord[]>([]);
  const [bonusShares, setBonusShares]   = useState<BonusRecord[]>([]);
  const [goals, setGoals]               = useState<Goal[]>([]);
  const [alerts, setAlerts]             = useState<Record<string, { range: number }>>({});
  const [milestones, setMilestones]     = useState<Record<string, boolean>>({});

  // ── NAVIGATION ────────────────────────────────
  const [page, setPage]                 = useState<Page>('home');
  const [actTab, setActTab]             = useState<ActTab>('prices');
  const [moreTab, setMoreTab]           = useState<MoreTab>('alerts');
  const [goalFilter, setGoalFilter]     = useState<GoalFilter>('all');
  const [volFilter, setVolFilter]       = useState<VolFilter>('all');
  const [portFilter, setPortFilter]     = useState('ALL');
  const [portSort, setPortSort]         = useState('value');
  const [histType, setHistType]         = useState('ALL');
  const [histSearch, setHistSearch]     = useState('');

  // ── FAB ───────────────────────────────────────
  const [fabOpen, setFabOpen]           = useState(false);

  // ── SHEETS ────────────────────────────────────
  const [txnSheet, setTxnSheet]         = useState(false);
  const [assetSheet, setAssetSheet]     = useState(false);
  const [assetSheetAsset, setAssetSheetAsset] = useState('');
  const [divSheet, setDivSheet]         = useState(false);
  const [bonusSheet, setBonusSheet]     = useState(false);
  const [goalSheet, setGoalSheet]       = useState(false);

  // ── TRANSACTION FORM ──────────────────────────
  const [txnEditId, setTxnEditId]       = useState('');
  const [txnAsset, setTxnAsset]         = useState('');
  const [txnQty, setTxnQty]            = useState('');
  const [txnPrice, setTxnPrice]        = useState('');
  const [txnType, setTxnType]          = useState<'BUY'|'SELL'>('BUY');
  const [txnSector, setTxnSector]      = useState('Stock');

  // ── DIVIDEND FORM ─────────────────────────────
  const [divEditId, setDivEditId]       = useState('');
  const [divStock, setDivStock]        = useState('');
  const [divPerShare, setDivPerShare]  = useState('');
  const [divDate, setDivDate]          = useState(todayStr());

  // ── BONUS FORM ────────────────────────────────
  const [bonusEditId, setBonusEditId]   = useState('');
  const [bonusStock, setBonusStock]    = useState('');
  const [bonusUnits, setBonusUnits]    = useState('');
  const [bonusDate, setBonusDate]      = useState(todayStr());
  const [bonusNote, setBonusNote]      = useState('');

  // ── GOAL FORM ─────────────────────────────────
  const [goalEditId, setGoalEditId]     = useState('');
  const [goalName, setGoalName]        = useState('');
  const [goalTarget, setGoalTarget]    = useState('');
  const [goalDeadline, setGoalDeadline] = useState('');
  const [goalColor, setGoalColor]      = useState('#f0b429');
  const [goalLinked, setGoalLinked]    = useState<string[]>([]);

  // ── IMPORT ────────────────────────────────────
  const [importRows, setImportRows]     = useState<ImportRow[]>([]);
  const [importSector, setImportSector] = useState('Stock');
  const [broker, setBroker]             = useState<'zerodha'|'generic'>('zerodha');

  // ── TOASTS & VICTORY ─────────────────────────
  const [toasts, setToasts]             = useState<ToastItem[]>([]);
  const [victory, setVictory]           = useState<VictoryState>({ open: false, emoji: '🏆', title: '', msg: '' });
  const confettiRef                      = useRef<HTMLCanvasElement>(null);
  const confettiRAF                      = useRef<number | null>(null);

  // ── CHAT ──────────────────────────────────────
  const [chatInput, setChatInput]       = useState('');
  const [chatMsgs, setChatMsgs]         = useState<{ role: 'user'|'bot'; text: string }[]>([
    { role: 'bot', text: '👋 Vanakkam bro! I\'m your AI Finance Advisor.\n\nI can help you with:\n• Portfolio analysis & suggestions\n• How to use this app\n• Investment queries\n\nEnna help veanum? 🙏' }
  ]);
  const [chatTyping, setChatTyping]     = useState(false);
  const chatEndRef                       = useRef<HTMLDivElement>(null);

  // ══════════════════════════════════════════════
  // COMPUTED PORTFOLIO
  // ══════════════════════════════════════════════
  const portfolio  = calcPortfolio(txns, bonusShares, prices);
  const realisedMap = calcRealised(txns, prices);
  const assets     = Object.keys(portfolio).filter(a => portfolio[a].units > 0.0001);
  const totalInvested = assets.reduce((s, a) => s + portfolio[a].cost, 0);
  const totalCurrent  = assets.reduce((s, a) => s + portfolio[a].value, 0);
  const totalPnl      = totalCurrent - totalInvested;
  const totalPnlPct   = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;
  const totalDividend = dividends.reduce((s, d) => s + d.total, 0);
  const totalRealised = Object.values(realisedMap).reduce((s, v) => s + v, 0);

  // ══════════════════════════════════════════════
  // LOAD FROM STORAGE
  // ══════════════════════════════════════════════
  useEffect(() => {
    // Loader animation
    let pct = 0;
    const iv = setInterval(() => {
      pct += Math.random() * 18;
      if (pct > 100) pct = 100;
      setLoaderPct(Math.round(pct));
      if (pct >= 100) {
        clearInterval(iv);
        setTimeout(() => {
          const user = loadData<string>(KEYS.user, '');
          setUsername(user);
          setTxns(loadData(KEYS.txns, []));
          setPrices(loadData(KEYS.prices, {}));
          setPriceHist(loadData(KEYS.priceHist, {}));
          setDividends(loadData(KEYS.dividends, []));
          setBonusShares(loadData(KEYS.bonus, []));
          setGoals(loadData(KEYS.goals, []));
          setAlerts(loadData(KEYS.alerts, {}));
          setMilestones(loadData(KEYS.milestones, {}));
          const cur = loadData<CurrencyType>(KEYS.currency, 'INR');
          setCurrencyState(cur);
          setLoaded(true);
          if (!user) setShowWelcome(true);
        }, 400);
      }
    }, 100);
    return () => clearInterval(iv);
  }, []);

  // scroll chat to bottom
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chatMsgs, chatTyping]);

  // check goal milestones whenever goals/portfolio change
  useEffect(() => {
    if (!loaded) return;
    const newMs = { ...milestones };
    let changed = false;
    goals.forEach(g => {
      const { pct: p } = calcGoalProgress(g, portfolio);
      MILESTONES.forEach(ms => {
        const key = `${g.id}_${ms.pct}`;
        if (p >= ms.pct && !newMs[key]) {
          newMs[key] = true;
          changed = true;
          setTimeout(() => showVictory(ms.emoji, `${g.name} — ${ms.badge}`, ms.msg), 600);
          // award badge
          setGoals(prev => prev.map(x => x.id === g.id
            ? { ...x, badges: [...new Set([...(x.badges || []), ms.badge])] }
            : x
          ));
        }
      });
    });
    if (changed) { setMilestones(newMs); saveData(KEYS.milestones, newMs); }
  }, [goals, portfolio, loaded]);

  // ══════════════════════════════════════════════
  // SAVE HELPERS
  // ══════════════════════════════════════════════
  const saveTxns      = (v: Transaction[])                   => { setTxns(v);       saveData(KEYS.txns, v); };
  const savePrices    = (v: Record<string, number>)           => { setPrices(v);     saveData(KEYS.prices, v); };
  const savePriceHist = (v: Record<string, PricePoint[]>)    => { setPriceHist(v);  saveData(KEYS.priceHist, v); };
  const saveDividends = (v: DividendRecord[])                 => { setDividends(v);  saveData(KEYS.dividends, v); };
  const saveBonuses   = (v: BonusRecord[])                    => { setBonusShares(v); saveData(KEYS.bonus, v); };
  const saveGoals_    = (v: Goal[])                           => { setGoals(v);      saveData(KEYS.goals, v); };
  const saveAlerts    = (v: Record<string, { range: number }>)=> { setAlerts(v);    saveData(KEYS.alerts, v); };
  const setCurrency   = (c: CurrencyType)                     => { setCurrencyState(c); saveData(KEYS.currency, c); };

  // ══════════════════════════════════════════════
  // TOAST
  // ══════════════════════════════════════════════
  const toast = useCallback((msg: string, type: 'ok'|'err' = 'ok') => {
    const id = genId();
    setToasts(p => [...p, { id, msg, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3000);
  }, []);

  // ══════════════════════════════════════════════
  // VICTORY
  // ══════════════════════════════════════════════
  const showVictory = (emoji: string, title: string, msg: string) => {
    setVictory({ open: true, emoji, title, msg });
    startConfetti();
  };
  const closeVictory = () => { setVictory(v => ({ ...v, open: false })); stopConfetti(); };

  function startConfetti() {
    const canvas = confettiRef.current; if (!canvas) return;
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    const ctx = canvas.getContext('2d')!;
    const cols = ['#f0b429','#3b82f6','#22c55e','#ef4444','#8b5cf6','#f97316','#14b8a6','#ec4899'];
    const particles = Array.from({ length: 180 }, () => ({
      x: Math.random() * canvas.width, y: Math.random() * canvas.height - canvas.height,
      w: Math.random() * 10 + 4, h: Math.random() * 5 + 3,
      col: cols[Math.floor(Math.random() * cols.length)],
      rot: Math.random() * 360, rv: Math.random() * 6 - 3,
      vx: Math.random() * 3 - 1.5, vy: Math.random() * 4 + 2, alpha: 1,
    }));
    function draw() {
      ctx.clearRect(0, 0, canvas!.width, canvas!.height);
      let alive = false;
      particles.forEach(p => {
        p.x += p.vx; p.y += p.vy; p.rot += p.rv;
        if (p.y > canvas!.height * 0.7) p.alpha = Math.max(0, p.alpha - 0.015);
        if (p.y < canvas!.height + 10) alive = true;
        ctx.save(); ctx.globalAlpha = p.alpha; ctx.translate(p.x, p.y);
        ctx.rotate(p.rot * Math.PI / 180); ctx.fillStyle = p.col;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      });
      if (alive) confettiRAF.current = requestAnimationFrame(draw); else stopConfetti();
    }
    stopConfetti(); confettiRAF.current = requestAnimationFrame(draw);
  }
  function stopConfetti() {
    if (confettiRAF.current) { cancelAnimationFrame(confettiRAF.current); confettiRAF.current = null; }
    const canvas = confettiRef.current;
    if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }

  // ══════════════════════════════════════════════
  // WELCOME
  // ══════════════════════════════════════════════
  const startApp = () => {
    const n = nameInput.trim();
    if (!n) { toast('Enter your name bro!', 'err'); return; }
    setUsername(n); saveData(KEYS.user, n);
    setShowWelcome(false); toast('Welcome bro! 🚀');
  };

  // ══════════════════════════════════════════════
  // TRANSACTION CRUD
  // ══════════════════════════════════════════════
  const openAddTxn = (prefill = '') => {
    setTxnEditId(''); setTxnAsset(prefill.toUpperCase()); setTxnQty('');
    setTxnPrice(''); setTxnType('BUY'); setTxnSector('Stock');
    setTxnSheet(true); setFabOpen(false);
  };

  const openEditTxn = (t: Transaction) => {
    setTxnEditId(t.id); setTxnAsset(t.asset); setTxnQty(String(t.qty));
    setTxnPrice(String(t.price)); setTxnType(t.type); setTxnSector(t.sector);
    setTxnSheet(true); setAssetSheet(false);
  };

  const saveTxn = () => {
    const asset = txnAsset.trim().toUpperCase();
    const qty = +txnQty, price = +txnPrice;
    if (!asset || !qty || !price) { toast('Fill all fields', 'err'); return; }
    if (txnEditId) {
      saveTxns(txns.map(t => t.id === txnEditId
        ? { ...t, asset, qty, price, type: txnType, sector: txnSector as any }
        : t
      ));
      toast('Transaction updated!');
    } else {
      saveTxns([...txns, { id: genId(), asset, qty, price, type: txnType, sector: txnSector as any, date: new Date().toISOString() }]);
      toast(`${txnType} ${asset} added!`);
    }
    setTxnSheet(false);
  };

  const deleteTxn = (id: string) => {
    if (!confirm('Delete this transaction?')) return;
    saveTxns(txns.filter(t => t.id !== id));
    setAssetSheet(false); toast('Deleted');
  };

  // ══════════════════════════════════════════════
  // MARKET PRICE UPDATE
  // ══════════════════════════════════════════════
  const updatePrice = (asset: string, val: string) => {
    const price = +val; if (!price) return;
    const newPrices = { ...prices, [asset]: price };
    savePrices(newPrices);
    const dt = new Date().toISOString();
    const newHist = {
      ...priceHist,
      [asset]: [...(priceHist[asset] ?? []), { date: dt.slice(0,10), time: dt.slice(11,16), price, ts: Date.now() }]
    };
    savePriceHist(newHist);
    // Check alerts
    const hist = newHist[asset] ?? [];
    const pp = hist.map(h => h.price);
    const hi = Math.max(...pp), lo = Math.min(...pp);
    const al = alerts[asset];
    if (al?.range && pp.length > 1) {
      if (price >= hi) toast(`🚀 It's your time bro! ${asset} hit all-time HIGH: ${cf(price, currency)}`);
      else if (price <= lo) toast(`⚠ ${asset} hit all-time LOW: ${cf(price, currency)}`);
    }
  };

  // ══════════════════════════════════════════════
  // DIVIDENDS CRUD
  // ══════════════════════════════════════════════
  const openDivModal = (editId = '') => {
    const stocks = assets.filter(a => portfolio[a].sector === 'Stock');
    const firstStock = stocks[0] ?? '';
    if (editId) {
      const d = dividends.find(x => x.id === editId)!;
      setDivEditId(d.id); setDivStock(d.stock); setDivPerShare(String(d.perShare)); setDivDate(d.date);
    } else {
      setDivEditId(''); setDivStock(firstStock); setDivPerShare(''); setDivDate(todayStr());
    }
    setDivSheet(true);
  };

  const saveDividend = () => {
    const units = portfolio[divStock]?.units ?? 0;
    const perShare = +divPerShare;
    if (!divStock || !perShare || !divDate) { toast('Fill all fields', 'err'); return; }
    const total = units * perShare;
    const entry: DividendRecord = { id: divEditId || genId(), stock: divStock, units, perShare, total, date: divDate };
    saveDividends(divEditId ? dividends.map(d => d.id === divEditId ? entry : d) : [...dividends, entry]);
    setDivSheet(false); toast(`Dividend ₹${total.toFixed(2)} recorded!`);
  };

  const deleteDividend = (id: string) => {
    if (!confirm('Delete?')) return;
    saveDividends(dividends.filter(d => d.id !== id)); toast('Deleted');
  };

  // ══════════════════════════════════════════════
  // BONUS SHARES CRUD
  // ══════════════════════════════════════════════
  const openBonusModal = (editId = '') => {
    const stocks = assets.filter(a => portfolio[a].sector === 'Stock');
    if (editId) {
      const b = bonusShares.find(x => x.id === editId)!;
      setBonusEditId(b.id); setBonusStock(b.stock); setBonusUnits(String(b.units));
      setBonusDate(b.date); setBonusNote(b.note);
    } else {
      setBonusEditId(''); setBonusStock(stocks[0] ?? ''); setBonusUnits('');
      setBonusDate(todayStr()); setBonusNote('');
    }
    setBonusSheet(true);
  };

  const saveBonus = () => {
    const units = +bonusUnits;
    if (!bonusStock || !units || !bonusDate) { toast('Fill all fields', 'err'); return; }
    const entry: BonusRecord = { id: bonusEditId || genId(), stock: bonusStock, units, date: bonusDate, note: bonusNote };
    saveBonuses(bonusEditId ? bonusShares.map(b => b.id === bonusEditId ? entry : b) : [...bonusShares, entry]);
    setBonusSheet(false); toast(`+${units} bonus shares in ${bonusStock}!`);
  };

  const deleteBonus = (id: string) => {
    if (!confirm('Delete?')) return;
    saveBonuses(bonusShares.filter(b => b.id !== id)); toast('Deleted');
  };

  // ══════════════════════════════════════════════
  // GOALS CRUD
  // ══════════════════════════════════════════════
  const openGoalModal = (editId = '') => {
    if (editId) {
      const g = goals.find(x => x.id === editId)!;
      setGoalEditId(g.id); setGoalName(g.name); setGoalTarget(String(g.target));
      setGoalDeadline(g.deadline); setGoalColor(g.color); setGoalLinked(g.linkedAssets ?? []);
    } else {
      setGoalEditId(''); setGoalName(''); setGoalTarget(''); setGoalDeadline('');
      setGoalColor('#f0b429'); setGoalLinked([]);
    }
    setGoalSheet(true);
  };

  const saveGoal = () => {
    const target = +goalTarget;
    if (!goalName || !target || !goalDeadline) { toast('Fill all fields', 'err'); return; }
    const existing = goalEditId ? goals.find(g => g.id === goalEditId) : null;
    const entry: Goal = {
      id: goalEditId || genId(), name: goalName, target, deadline: goalDeadline,
      color: goalColor, linkedAssets: goalLinked,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      badges: existing?.badges ?? [],
    };
    saveGoals_(goalEditId ? goals.map(g => g.id === goalEditId ? entry : g) : [...goals, entry]);
    setGoalSheet(false); toast('Goal saved!');
  };

  const deleteGoal = (id: string) => {
    if (!confirm('Delete this goal?')) return;
    saveGoals_(goals.filter(g => g.id !== id)); toast('Goal deleted');
  };

  const toggleGoalAsset = (asset: string) => {
    setGoalLinked(prev => prev.includes(asset) ? prev.filter(a => a !== asset) : [...prev, asset]);
  };

  // ══════════════════════════════════════════════
  // IMPORT
  // ══════════════════════════════════════════════
  const handleFileDrop = (e: React.DragEvent) => {
    e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) processFile(f);
  };
  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (f) processFile(f); e.target.value = '';
  };

  const processFile = (file: File) => {
    import('xlsx').then(XLSX => {
      const reader = new FileReader();
      reader.onload = e => {
        try {
          const wb = XLSX.read(e.target?.result, { type: 'binary' });
          const rows: ImportRow[] = [];
          if (broker === 'zerodha') {
            const ws = wb.Sheets['Combined'] ?? wb.Sheets[wb.SheetNames[0]];
            const raw = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: '' }) as string[][];
            let hdrRow = -1;
            for (let i = 0; i < raw.length; i++) {
              if (raw[i].some(c => String(c).toLowerCase().trim() === 'symbol')) { hdrRow = i; break; }
            }
            if (hdrRow < 0) { toast('Symbol column not found', 'err'); return; }
            const hdr = raw[hdrRow];
            const fi = (name: string) => hdr.findIndex(c => String(c).toLowerCase().trim() === name);
            const symIdx   = fi('symbol');
            const qtyIdx   = fi('quantity available');
            const priceIdx = fi('average price');
            const instrIdx = fi('instrument type');
            for (let j = hdrRow + 1; j < raw.length; j++) {
              const row = raw[j];
              const sym   = String(row[symIdx] ?? '').trim().toUpperCase();
              const qty   = parseFloat(String(row[qtyIdx]).replace(/,/g, ''));
              const price = parseFloat(String(row[priceIdx]).replace(/[₹,\s]/g, ''));
              if (!sym || isNaN(qty) || isNaN(price) || qty <= 0 || price <= 0) continue;
              const instr = String(row[instrIdx] ?? '').toLowerCase();
              const sec   = instr.includes('fund') || instr.includes('fof') ? 'Mutual Fund' : 'Stock';
              rows.push({ sym, qty, price, sector: sec, selected: true });
            }
          } else {
            const ws = wb.Sheets[wb.SheetNames[0]];
            const raw = XLSX.utils.sheet_to_json<Record<string, string>>(ws, { defval: '' });
            if (!raw.length) { toast('No data found', 'err'); return; }
            const hdrs = Object.keys(raw[0]);
            const fc = (...names: string[]) => names.reduce<string|null>((found, n) =>
              found ?? (hdrs.find(h => h.toLowerCase().includes(n.toLowerCase())) ?? null), null);
            const symCol   = fc('symbol','name','stock','scrip','asset');
            const qtyCol   = fc('quantity','qty','units','shares');
            const priceCol = fc('avg','average','price','cost','nav','rate');
            if (!symCol || !qtyCol || !priceCol) { toast('Columns not detected. Check file format.', 'err'); return; }
            raw.forEach(r => {
              const sym   = String(r[symCol]).trim().toUpperCase();
              const qty   = parseFloat(String(r[qtyCol]).replace(/,/g, ''));
              const price = parseFloat(String(r[priceCol]).replace(/[₹$,\s]/g, ''));
              if (!sym || isNaN(qty) || isNaN(price) || qty <= 0 || price <= 0) return;
              rows.push({ sym, qty, price, sector: 'Stock', selected: true });
            });
          }
          if (!rows.length) { toast('No valid rows found', 'err'); return; }
          setImportRows(rows);
          // Auto-set INR
          setCurrency('INR');
          toast(`${rows.length} holdings detected!`);
        } catch (err: any) { toast('Error: ' + err.message, 'err'); }
      };
      reader.readAsBinaryString(file);
    });
  };

  const confirmImport = () => {
    const toAdd = importRows.filter(r => r.selected);
    if (!toAdd.length) { toast('No rows selected', 'err'); return; }
    const newTxns = toAdd.map(r => ({
      id: genId(), asset: r.sym, qty: r.qty, price: r.price,
      type: 'BUY' as const, sector: r.sector as any, date: new Date().toISOString(),
    }));
    saveTxns([...txns, ...newTxns]);
    setImportRows([]);
    toast(`${toAdd.length} holdings imported!`);
    setPage('home');
  };

  // ══════════════════════════════════════════════
  // CHATBOT
  // ══════════════════════════════════════════════
  const sendChat = () => {
    const msg = chatInput.trim(); if (!msg) return;
    setChatInput('');
    setChatMsgs(p => [...p, { role: 'user', text: msg }]);
    setChatTyping(true);
    setTimeout(() => {
      const resp = getBotResponse(msg);
      setChatTyping(false);
      setChatMsgs(p => [...p, { role: 'bot', text: resp }]);
    }, 800 + Math.random() * 500);
  };

  const getBotResponse = (msg: string): string => {
    const m = msg.toLowerCase();
    const best = assets.length ? assets.reduce((a, b) => portfolio[a].pnlPct > portfolio[b].pnlPct ? a : b) : null;
    const worst = assets.length ? assets.reduce((a, b) => portfolio[a].pnlPct < portfolio[b].pnlPct ? a : b) : null;

    if (m.match(/vanakkam|hello|hi|hey|enna|sollu/))
      return 'Vanakkam bro! 🙏\n\nEpdi irukinga? Portfolio analyze pannattuma, or app features explain pannattuma? Kelu!';
    if (m.match(/analyz|portfolio|summary|review|holdings/)) {
      if (!assets.length) return 'Portfolio empty bro! Munnaadi transaction add pannunga.';
      return `📊 Portfolio Analysis\n\n💰 Invested: ${cf(totalInvested, currency)}\n📈 Current: ${cf(totalCurrent, currency)}\n${totalPnl >= 0 ? '✅' : '❌'} P&L: ${cf(totalPnl, currency)} (${pct(totalPnlPct)})\n💵 Dividends: ${cf(totalDividend, currency)}\n\n🏆 Best: ${best} (${pct(portfolio[best!]?.pnlPct ?? 0)})\n⚠ Weak: ${worst} (${pct(portfolio[worst!]?.pnlPct ?? 0)})\n\n${totalPnl >= 0 ? '👍 Portfolio is in profit! Hold strong bro.' : '💡 Down phase — dont panic. Stay invested!'}`;
    }
    if (m.match(/best|top|winner/))
      return best ? `🏆 Best: ${best}\nP&L: ${cf(portfolio[best].pnl, currency)} (${pct(portfolio[best].pnlPct)})\nValue: ${cf(portfolio[best].value, currency)}\n\nSooperaa bro! 🔥` : 'No assets yet!';
    if (m.match(/worst|loss|red|down/))
      return worst ? `⚠ Needs attention: ${worst}\nP&L: ${cf(portfolio[worst].pnl, currency)} (${pct(portfolio[worst].pnlPct)})\n\nDont panic — market cycles aagum. Fundamentals check pannunga!` : 'No assets!';
    if (m.match(/dividend/))
      return `💰 Total dividends: ${cf(totalDividend, currency)}\n${dividends.length} records\n\nActions → Dividends la add pannunga!`;
    if (m.match(/goal/))
      return `🎯 ${goals.length} goals set\nAchieved: ${goals.filter(g => calcGoalProgress(g, portfolio).pct >= 100).length}\n\nGoals tab la create pannunga. 25/50/80/100% la badges and celebration!`;
    if (m.match(/add stock|how to add|transaction/))
      return '📈 Stock add panna:\n\n1. Bottom-right "+" button click\n2. "Add Transaction" select\n3. Sector choose (Stock, Gold, etc)\n4. Asset name + qty + price\n5. BUY → Save!\n\nOr Actions → Import → Zerodha file upload! 🚀';
    if (m.match(/pnl|p&l|profit.*loss|explain.*profit/))
      return '💡 P&L:\n\n📌 Unrealised = Holdings-la iruka paper profit/loss\n= (Current - Avg) × Units\n\n📌 Realised = Already sell panni pocket-la vandurucha actual profit\n\n📌 Dividends = Company kudukura bonus — sell pannama varum!';
    if (m.match(/import|zerodha|excel|upload/))
      return '📂 Import:\n\nActions → Import → Zerodha select → File upload\n\nYour file format:\n• Sheet: Combined\n• Header: Row 23\n• Symbol: Col B\n• Qty: Col F (Quantity Available)\n• Price: Col K (Average Price)\n\nAuto-detect aagum! Currency auto INR set aagum. 👍';
    if (m.match(/suggest|advice|tip/))
      return '💼 Pro Tips:\n\n1. Diversify — Stocks+Gold+MF mix pannunga\n2. SIP — Monthly fixed amount invest pannunga\n3. Track dividends — Passive income build pannunga\n4. Set goals — Every investment ku target vachirungal\n5. Price alerts — High/low break panna notification varum\n\nPatience + Consistency = Long-term wealth! 💪';
    return 'Bro, konjam specific-a kelu!\n\nNaan help panna mudiyum:\n• Portfolio analysis\n• Best/worst performers\n• App feature guide\n• Investment tips\n• P&L explanation\n\nEnna kelunga! 🙏';
  };

  // ══════════════════════════════════════════════
  // NAV HELPER
  // ══════════════════════════════════════════════
  const goPage = (p: Page) => { setPage(p); setFabOpen(false); };

  // ══════════════════════════════════════════════
  // RENDER HELPERS
  // ══════════════════════════════════════════════
  const F = (v: number) => cf(v, currency);

  const stockAssets = assets.filter(a => portfolio[a].sector === 'Stock');

  // Sectors
  const sectorMap: Record<string, { invested: number; value: number; pnl: number; count: number }> = {};
  assets.forEach(a => {
    const s = portfolio[a].sector;
    if (!sectorMap[s]) sectorMap[s] = { invested: 0, value: 0, pnl: 0, count: 0 };
    sectorMap[s].invested += portfolio[a].cost;
    sectorMap[s].value    += portfolio[a].value;
    sectorMap[s].pnl      += portfolio[a].pnl;
    sectorMap[s].count++;
  });

  // Portfolio filter
  const sectorSet = ['ALL', ...new Set(assets.map(a => portfolio[a].sector))];
  let filteredAssets = portFilter === 'ALL' ? assets : assets.filter(a => portfolio[a].sector === portFilter);
  filteredAssets = [...filteredAssets].sort((a, b) => {
    if (portSort === 'pnl')    return portfolio[b].pnl - portfolio[a].pnl;
    if (portSort === 'name')   return a.localeCompare(b);
    if (portSort === 'pnlpct') return portfolio[b].pnlPct - portfolio[a].pnlPct;
    return portfolio[b].value - portfolio[a].value;
  });

  // Growth chart data
  const growthDates = [...new Set([
    ...Object.values(priceHist).flat().map(h => h.date),
    ...txns.map(t => t.date.slice(0, 10)),
  ])].sort();
  if (!growthDates.length) growthDates.push(todayStr());
  const growthVals = growthDates.map(d => {
    let tot = 0;
    assets.forEach(a => {
      const hist = priceHist[a] ?? [];
      let p = prices[a] ?? portfolio[a].avg;
      for (let i = hist.length - 1; i >= 0; i--) { if (hist[i].date <= d) { p = hist[i].price; break; } }
      tot += p * portfolio[a].units;
    });
    return +tot.toFixed(2);
  });

  // Alloc pie
  const allocLabels = assets;
  const allocData   = assets.map(a => +portfolio[a].value.toFixed(2));
  const allocColors = assets.map(a => getMeta(portfolio[a].sector).col);
  const allocTotal  = allocData.reduce((s, v) => s + v, 0);

  // Dividend pie
  const divByStock: Record<string, number> = {};
  dividends.forEach(d => { divByStock[d.stock] = (divByStock[d.stock] ?? 0) + d.total; });
  const divStocks = Object.keys(divByStock);
  const PIE_COLS  = ['#3b82f6','#f0b429','#22c55e','#ef4444','#8b5cf6','#14b8a6','#f97316','#ec4899'];

  // Filtered goals
  const goalsList = goals.filter(g => {
    const { pct: p } = calcGoalProgress(g, portfolio);
    if (goalFilter === 'active')   return p < 100;
    if (goalFilter === 'achieved') return p >= 100;
    return true;
  });

  // All badges
  const allBadges = goals.flatMap(g => (g.badges ?? []).map(b => ({ badge: b, goal: g.name })));

  // Volatility
  const volCutoff = volFilter === '7d'
    ? new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)
    : volFilter === '30d'
    ? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)
    : null;

  const volAssets = assets.filter(a => ['Stock','Mutual Fund','Bitcoin'].includes(portfolio[a].sector));

  // History filter
  const histTxns = [...txns].reverse().filter(t => {
    const typeOk   = histType === 'ALL' || t.type === histType;
    const searchOk = !histSearch || t.asset.toLowerCase().includes(histSearch.toLowerCase());
    return typeOk && searchOk;
  });

  // ══════════════════════════════════════════════
  // LOADER
  // ══════════════════════════════════════════════
  if (!loaded) return (
    <div className="loader-wrap">
      <div className="earth-wrap">
        <div className="orbit-ring" />
        <div className="earth" />
        <div className="walker">🚶</div>
      </div>
      <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--gold)', marginBottom: 4 }}>My Asset Tracker</div>
      <div style={{ fontSize: 9, color: 'var(--txt3)', letterSpacing: '1.5px', textTransform: 'uppercase', marginBottom: 24 }}>Make a own Move</div>
      <div className="loader-bar">
        <div className="loader-fill" style={{ width: `${loaderPct}%` }} />
      </div>
      <div style={{ fontSize: 11, color: 'var(--txt3)', marginTop: 6 }}>{loaderPct}%</div>
    </div>
  );

  // ══════════════════════════════════════════════
  // WELCOME
  // ══════════════════════════════════════════════
  if (showWelcome) return (
    <div className="welcome-overlay">
      <div className="welcome-card">
        <div style={{ fontSize: 44, marginBottom: 14 }}>📊</div>
        <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--gold)', marginBottom: 6 }}>My Asset Tracker</div>
        <div style={{ fontSize: 13, color: 'var(--txt2)', marginBottom: 22, lineHeight: 1.6 }}>Your premium portfolio tracker.<br />Track stocks, gold, MF, land & more.</div>
        <div className="frow">
          <label>Your name</label>
          <input value={nameInput} onChange={e => setNameInput(e.target.value)}
            placeholder="Enter your name" onKeyDown={e => e.key === 'Enter' && startApp()} />
        </div>
        <button className="btn btn-gold btn-full" onClick={startApp}>Get Started →</button>
      </div>
    </div>
  );

  // ══════════════════════════════════════════════
  // MAIN APP RENDER
  // ══════════════════════════════════════════════
  return (
    <div className="app-shell">

      {/* ── HEADER ── */}
      <div className="app-header">
        <div>
          <div className="app-logo">My Asset Tracker</div>
          <div className="app-tag">Make a own Move</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <select value={currency} onChange={e => setCurrency(e.target.value as CurrencyType)}
            style={{ width: 'auto', fontSize: 11, padding: '4px 8px', fontWeight: 600 }}>
            <option value="INR">INR ₹</option>
            <option value="USD">USD $</option>
            <option value="SAR">SAR ﷼</option>
          </select>
          <div style={{ fontSize: 11, color: 'var(--txt2)' }}>Hi, <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{username}</span></div>
        </div>
      </div>

      {/* ── PAGES ── */}
      <div className="pages-wrap">

        {/* ════ HOME ════ */}
        <div className={`page${page === 'home' ? ' active' : ''}`}>
          <div className="nw-hero card-gold">
            <div className="nw-label">Total Net Worth</div>
            <div className="nw-val">{F(totalCurrent)}</div>
            <div className={`nw-change ${totalPnl >= 0 ? 'pos' : 'neg'}`}>
              {totalPnl >= 0 ? '▲ +' : '▼ '}{F(Math.abs(totalPnl))} ({pct(totalPnlPct)}) Overall
            </div>
          </div>

          <div className="met-grid">
            <div className="met"><div className="met-label">Invested</div><div className="met-val">{F(totalInvested)}</div></div>
            <div className="met"><div className="met-label">Current Value</div><div className="met-val">{F(totalCurrent)}</div></div>
            <div className="met"><div className="met-label">Unrealised P&L</div>
              <div className={`met-val ${totalPnl >= 0 ? 'pos' : 'neg'}`}>{totalPnl >= 0 ? '+' : ''}{F(totalPnl)}<div className="met-sub">{pct(totalPnlPct)}</div></div></div>
            <div className="met"><div className="met-label">Realised P&L</div>
              <div className={`met-val ${totalRealised >= 0 ? 'pos' : 'neg'}`}>{totalRealised >= 0 ? '+' : ''}{F(totalRealised)}</div></div>
            <div className="met"><div className="met-label">Dividends</div><div className="met-val gold">{F(totalDividend)}</div></div>
            <div className="met"><div className="met-label">Holdings</div><div className="met-val">{assets.length}</div></div>
          </div>

          <div className="card">
            <div className="sec-title">Portfolio Growth</div>
            <div className="chart-wrap" style={{ height: 180 }}>
              <Line data={{
                labels: growthDates,
                datasets: [{ label: 'Net Worth', data: growthVals, borderColor: '#f0b429', backgroundColor: 'rgba(240,180,41,0.08)', borderWidth: 2, pointRadius: 2, tension: 0.4, fill: true }]
              }} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { font: { size: 9 }, color: '#4a6080', maxTicksLimit: 6 }, grid: { color: 'rgba(255,255,255,.04)' } }, y: { ticks: { font: { size: 9 }, color: '#4a6080', callback: (v: any) => F(v) }, grid: { color: 'rgba(255,255,255,.04)' } } } }} />
            </div>
          </div>

          <div className="card">
            <div className="sec-title">Allocation</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'center' }}>
              <div className="chart-wrap" style={{ height: 160 }}>
                {assets.length > 0 && <Doughnut data={{ labels: allocLabels, datasets: [{ data: allocData, backgroundColor: allocColors, borderWidth: 2, borderColor: '#0a1628' }] }} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }} />}
              </div>
              <div style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 5 }}>
                {assets.map((a, i) => (
                  <div key={a} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: allocColors[i], flexShrink: 0 }} />
                    <span style={{ color: 'var(--txt2)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a}</span>
                    <span style={{ color: 'var(--txt3)' }}>{allocTotal > 0 ? ((allocData[i] / allocTotal) * 100).toFixed(1) + '%' : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="sec-title">Sector Holdings</div>
            {Object.keys(sectorMap).length === 0
              ? <div className="empty-state"><div className="ei">📊</div><p>No holdings yet</p></div>
              : Object.entries(sectorMap).map(([s, d]) => (
                <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--bdr)' }}>
                  <div style={{ width: 4, height: 36, borderRadius: 2, background: getMeta(s).col, flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{s}</div>
                    <div style={{ fontSize: 10, color: 'var(--txt3)' }}>{d.count} assets</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{F(d.value)}</div>
                    <div style={{ fontSize: 10, fontWeight: 600, color: d.pnl >= 0 ? 'var(--pos)' : 'var(--neg)' }}>{pct(d.invested > 0 ? (d.pnl / d.invested) * 100 : 0)}</div>
                  </div>
                </div>
              ))
            }
          </div>
        </div>

        {/* ════ PORTFOLIO ════ */}
        <div className={`page${page === 'portfolio' ? ' active' : ''}`}>
          <div className="filter-bar">
            {sectorSet.map(s => (
              <div key={s} className={`fchip${portFilter === s ? ' on' : ''}`} onClick={() => setPortFilter(s)}>{s}</div>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--txt3)' }}>{filteredAssets.length} assets</div>
            <select value={portSort} onChange={e => setPortSort(e.target.value)} style={{ width: 'auto', fontSize: 11, padding: '5px 8px' }}>
              <option value="value">Sort: Value</option>
              <option value="pnl">Sort: P&L</option>
              <option value="name">Sort: Name</option>
              <option value="pnlpct">Sort: P&L %</option>
            </select>
          </div>
          {filteredAssets.length === 0
            ? <div className="empty-state"><div className="ei">📊</div><p>No holdings. Add a transaction!</p></div>
            : filteredAssets.map(a => {
              const d = portfolio[a]; const m = getMeta(d.sector);
              return (
                <div key={a} className="holding-item" onClick={() => { setAssetSheetAsset(a); setAssetSheet(true); }}>
                  <div className="holding-icon" style={{ background: m.col + '22', color: m.col }}>{a.slice(0, 2)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="holding-name">{a}</div>
                    <div className="holding-meta">{d.units.toFixed(3)} {m.unit} · Avg {F(d.avg)}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="holding-val">{F(d.value)}</div>
                    <div className="holding-pnl" style={{ color: d.pnl >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
                      {d.pnl >= 0 ? '▲ +' : '▼ '}{F(Math.abs(d.pnl))} ({pct(d.pnlPct)})
                    </div>
                  </div>
                </div>
              );
            })
          }
        </div>

        {/* ════ ACTIONS ════ */}
        <div className={`page${page === 'actions' ? ' active' : ''}`}>
          <div className="sub-tabs">
            {(['prices','volatility','dividends','bonus','import'] as ActTab[]).map(t => (
              <div key={t} className={`sub-tab${actTab === t ? ' active' : ''}`} onClick={() => setActTab(t)}>
                {t === 'prices' ? 'Market Prices' : t === 'volatility' ? 'Volatility' : t === 'dividends' ? 'Dividends' : t === 'bonus' ? 'Bonus Shares' : 'Import'}
              </div>
            ))}
          </div>

          {/* Market Prices */}
          {actTab === 'prices' && (
            <div className="card">
              <div className="sec-title">Update market prices</div>
              {assets.length === 0
                ? <div className="empty-state"><div className="ei">📈</div><p>No assets yet</p></div>
                : assets.map(a => {
                  const d = portfolio[a]; const m = getMeta(d.sector);
                  const hist = priceHist[a] ?? [];
                  const lastDate = hist.length ? hist[hist.length - 1].date : 'Never';
                  return (
                    <div key={a} style={{ background: 'var(--sur2)', border: '1px solid var(--bdr)', borderRadius: 10, padding: 10, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 12, fontWeight: 700 }}>{a} <span style={{ fontSize: 9, color: m.col }}>{m.unit}</span></div>
                        <div style={{ fontSize: 10, color: 'var(--txt3)' }}>Last: {lastDate} · {F(d.value)}</div>
                      </div>
                      <input type="number" defaultValue={prices[a] || ''} placeholder={d.avg.toFixed(2)}
                        style={{ width: 100, fontSize: 13, fontWeight: 700, textAlign: 'right', padding: '6px 8px' }}
                        onBlur={e => updatePrice(a, e.target.value)} />
                    </div>
                  );
                })
              }
            </div>
          )}

          {/* Volatility */}
          {actTab === 'volatility' && (
            <>
              <div className="filter-bar">
                {(['all','30d','7d'] as VolFilter[]).map(f => (
                  <div key={f} className={`fchip${volFilter === f ? ' on' : ''}`} onClick={() => setVolFilter(f)}>
                    {f === 'all' ? 'All Time' : f === '30d' ? '30 Days' : '7 Days'}
                  </div>
                ))}
              </div>
              {volAssets.length === 0
                ? <div className="empty-state"><div className="ei">📉</div><p>Update market prices to track volatility.</p></div>
                : volAssets.map(a => {
                  const d = portfolio[a];
                  const hist = (priceHist[a] ?? []).filter(h => !volCutoff || h.date >= volCutoff);
                  const pp = hist.map(h => h.price);
                  if (!pp.length) pp.push(d.current);
                  const hi = Math.max(...pp), lo = Math.min(...pp), avg = pp.reduce((s,v) => s+v, 0) / pp.length;
                  const range = lo > 0 ? ((hi - lo) / lo) * 100 : 0;
                  const badge = range < 5 ? 'b-stable' : range < 15 ? 'b-moderate' : 'b-volatile';
                  const badgeLabel = range < 5 ? '🟢 Stable' : range < 15 ? '🟡 Moderate' : '🔴 Volatile';
                  return (
                    <div key={a} className="card" style={{ marginBottom: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                        <div><div style={{ fontSize: 13, fontWeight: 700 }}>{a}</div><div style={{ fontSize: 10, color: 'var(--txt3)' }}>{hist.length} price updates</div></div>
                        <span className={badge}>{badgeLabel}</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6 }}>
                        {[['CURRENT', F(d.current), 'var(--txt)'], ['HIGH', F(hi), 'var(--pos)'], ['LOW', F(lo), 'var(--neg)'], ['RANGE', range.toFixed(1)+'%', 'var(--warn)']].map(([l, v, c]) => (
                          <div key={l} style={{ background: 'var(--sur2)', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                            <div style={{ fontSize: 9, color: c as string, fontWeight: 700 }}>{l}</div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: c as string }}>{v}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              }
            </>
          )}

          {/* Dividends */}
          {actTab === 'dividends' && (
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div className="sec-title" style={{ margin: 0 }}>Dividend Records</div>
                <button className="btn btn-gold btn-sm" onClick={() => openDivModal()}>+ Add</button>
              </div>
              {divStocks.length > 0 && (
                <>
                  <div className="chart-wrap" style={{ height: 160, marginBottom: 12 }}>
                    <Doughnut data={{ labels: divStocks, datasets: [{ data: divStocks.map(s => +divByStock[s].toFixed(2)), backgroundColor: divStocks.map((_, i) => PIE_COLS[i % PIE_COLS.length]), borderWidth: 2, borderColor: '#0a1628' }] }} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }} />
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12, fontSize: 11 }}>
                    {divStocks.map((s, i) => (
                      <span key={s} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ width: 8, height: 8, borderRadius: 2, background: PIE_COLS[i % PIE_COLS.length] }} />
                        {s} {F(divByStock[s])}
                      </span>
                    ))}
                  </div>
                </>
              )}
              <div className="tw">
                <table>
                  <thead><tr><th>Stock</th><th>Units</th><th>Div/Share</th><th>Total</th><th>Date</th><th></th></tr></thead>
                  <tbody>
                    {dividends.length === 0
                      ? <tr><td colSpan={6} style={{ textAlign: 'center', padding: 16, color: 'var(--txt3)' }}>No dividends yet</td></tr>
                      : [...dividends].reverse().map(d => (
                        <tr key={d.id}>
                          <td><b>{d.stock}</b></td><td>{d.units.toFixed(3)}</td>
                          <td>{F(d.perShare)}</td><td className="pos">{F(d.total)}</td>
                          <td style={{ color: 'var(--txt3)' }}>{d.date}</td>
                          <td style={{ display: 'flex', gap: 4 }}>
                            <button className="btn btn-sm" onClick={() => openDivModal(d.id)}>✏</button>
                            <button className="btn btn-sm btn-danger" onClick={() => deleteDividend(d.id)}>✕</button>
                          </td>
                        </tr>
                      ))
                    }
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Bonus Shares */}
          {actTab === 'bonus' && (
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div className="sec-title" style={{ margin: 0 }}>Bonus Share Records</div>
                <button className="btn btn-gold btn-sm" onClick={() => openBonusModal()}>+ Add</button>
              </div>
              <div className="tw">
                <table>
                  <thead><tr><th>Stock</th><th>Bonus Units</th><th>Date</th><th>Note</th><th></th></tr></thead>
                  <tbody>
                    {bonusShares.length === 0
                      ? <tr><td colSpan={5} style={{ textAlign: 'center', padding: 16, color: 'var(--txt3)' }}>No bonus shares yet</td></tr>
                      : [...bonusShares].reverse().map(b => (
                        <tr key={b.id}>
                          <td><b>{b.stock}</b></td><td className="pos">+{b.units}</td>
                          <td style={{ color: 'var(--txt3)' }}>{b.date}</td>
                          <td style={{ color: 'var(--txt2)' }}>{b.note}</td>
                          <td style={{ display: 'flex', gap: 4 }}>
                            <button className="btn btn-sm" onClick={() => openBonusModal(b.id)}>✏</button>
                            <button className="btn btn-sm btn-danger" onClick={() => deleteBonus(b.id)}>✕</button>
                          </td>
                        </tr>
                      ))
                    }
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Import */}
          {actTab === 'import' && (
            <>
              <div className="privacy-warn">
                ⚠ <b>Before uploading:</b> Your broker sheet may have personal info (demat account no, name, PAN). Please delete those rows and upload only holdings data. Thank you!
              </div>
              <div className="card">
                <div className="sec-title">Select broker format</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
                  {[{ id: 'zerodha' as const, label: 'Zerodha', sub: 'Combined Holdings', col: '#387ed1' },
                    { id: 'generic' as const, label: 'Generic', sub: 'Any CSV/Excel', col: '#64748b' }].map(b => (
                    <div key={b.id} onClick={() => setBroker(b.id)}
                      style={{ background: 'var(--sur2)', border: broker === b.id ? `2px solid ${b.col}` : '1px solid var(--bdr)', borderRadius: 10, padding: 12, textAlign: 'center', cursor: 'pointer', transition: '.15s' }}>
                      <div style={{ fontSize: 15, fontWeight: 800, color: b.col }}>{b.label[0]}</div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--txt)' }}>{b.label}</div>
                      <div style={{ fontSize: 10, color: 'var(--txt3)' }}>{b.sub}</div>
                    </div>
                  ))}
                </div>
                <div style={{ background: 'var(--sur2)', borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 11, color: 'var(--txt2)', lineHeight: 1.8 }}>
                  {broker === 'zerodha'
                    ? <><b style={{ color: 'var(--gold)' }}>Zerodha:</b> Console → Portfolio → Holdings → Download ⬇ CSV<br /><b style={{ color: 'var(--txt3)', fontSize: 10 }}>Reads: Sheet "Combined", Header row 23, Symbol(B), Qty Available(F), Avg Price(K)</b></>
                    : <><b style={{ color: 'var(--gold)' }}>Generic:</b> Any CSV/Excel with Symbol, Quantity, Average Price columns</>
                  }
                </div>
                <div onDragOver={e => e.preventDefault()} onDrop={handleFileDrop}
                  style={{ border: '2px dashed var(--bdr2)', borderRadius: 12, padding: 28, textAlign: 'center', cursor: 'pointer' }}
                  onClick={() => document.getElementById('importFileInput')?.click()}>
                  <div style={{ fontSize: 28, marginBottom: 8 }}>📂</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--txt)', marginBottom: 4 }}>Click or drag & drop</div>
                  <div style={{ fontSize: 11, color: 'var(--txt3)' }}>.xlsx .xls .csv supported</div>
                  <input id="importFileInput" type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={handleFileInput} />
                </div>
              </div>

              {importRows.length > 0 && (
                <div className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                    <div className="sec-title" style={{ margin: 0 }}>Preview — {importRows.length} holdings</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-sm" onClick={() => setImportRows([])}>Clear</button>
                      <button className="btn btn-gold btn-sm" onClick={confirmImport}>Import →</button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, color: 'var(--txt2)' }}>Sector for all:</span>
                    <select value={importSector} onChange={e => setImportSector(e.target.value)} style={{ width: 'auto', fontSize: 11, padding: '4px 8px' }}>
                      {Object.keys(SECTOR_META).map(s => <option key={s}>{s}</option>)}
                    </select>
                    <button className="btn btn-sm" onClick={() => setImportRows(importRows.map(r => ({ ...r, sector: importSector })))}>Apply</button>
                  </div>
                  <div className="tw">
                    <table>
                      <thead><tr>
                        <th><input type="checkbox" checked={importRows.every(r => r.selected)} onChange={e => setImportRows(importRows.map(r => ({ ...r, selected: e.target.checked })))} style={{ width: 'auto', padding: 0 }} /></th>
                        <th>Symbol</th><th>Qty</th><th>Avg Price</th><th>Sector</th>
                      </tr></thead>
                      <tbody>
                        {importRows.map((r, i) => (
                          <tr key={i} style={{ opacity: r.selected ? 1 : 0.4 }}>
                            <td><input type="checkbox" checked={r.selected} onChange={e => setImportRows(importRows.map((x, j) => j === i ? { ...x, selected: e.target.checked } : x))} style={{ width: 'auto', padding: 0 }} /></td>
                            <td><b>{r.sym}</b></td><td>{r.qty.toFixed(3)}</td><td>{F(r.price)}</td>
                            <td>
                              <select value={r.sector} onChange={e => setImportRows(importRows.map((x, j) => j === i ? { ...x, sector: e.target.value } : x))} style={{ width: 110, fontSize: 10, padding: '3px 5px' }}>
                                {Object.keys(SECTOR_META).map(s => <option key={s}>{s}</option>)}
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* ════ GOALS ════ */}
        <div className={`page${page === 'goals' ? ' active' : ''}`}>
          <div className="met-grid met-grid-3" style={{ marginBottom: 12 }}>
            <div className="met"><div className="met-label">Total</div><div className="met-val">{goals.length}</div></div>
            <div className="met"><div className="met-label">Achieved</div><div className="met-val pos">{goals.filter(g => calcGoalProgress(g, portfolio).pct >= 100).length}</div></div>
            <div className="met"><div className="met-label">Active</div><div className="met-val gold">{goals.filter(g => calcGoalProgress(g, portfolio).pct < 100).length}</div></div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div className="filter-bar" style={{ margin: 0, flex: 1 }}>
              {(['all','active','achieved','badges'] as GoalFilter[]).map(f => (
                <div key={f} className={`fchip${goalFilter === f ? ' on' : ''}`} onClick={() => setGoalFilter(f)}>
                  {f === 'all' ? 'All' : f === 'active' ? 'Active' : f === 'achieved' ? 'Achieved' : '🎖 Badges'}
                </div>
              ))}
            </div>
            <button className="btn btn-gold btn-sm" style={{ marginLeft: 8, flexShrink: 0 }} onClick={() => openGoalModal()}>+ Add</button>
          </div>

          {/* Badges tab */}
          {goalFilter === 'badges' && (
            <div className="card">
              <div className="sec-title">Badges Collected</div>
              {allBadges.length === 0
                ? <div className="empty-state"><div className="ei">🎖</div><p>Complete goals to earn badges!</p></div>
                : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {allBadges.map((b, i) => {
                    const ms = MILESTONES.find(m => m.badge === b.badge);
                    return (
                      <div key={i} style={{ background: 'var(--sur2)', border: '1px solid var(--bdr2)', borderRadius: 10, padding: 10, textAlign: 'center', minWidth: 80 }}>
                        <div style={{ fontSize: 24 }}>{ms?.emoji ?? '🎖'}</div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--gold)', marginTop: 4 }}>{b.badge}</div>
                        <div style={{ fontSize: 9, color: 'var(--txt3)' }}>{b.goal}</div>
                      </div>
                    );
                  })}
                </div>
              }
            </div>
          )}

          {/* Goals list — each goal is its own separate card */}
          {goalFilter !== 'badges' && (
            goalsList.length === 0
              ? <div className="empty-state"><div className="ei">🎯</div><p>No goals. Create your first goal!</p></div>
              : goalsList.map(g => {
                const { saved, pct: gPct } = calcGoalProgress(g, portfolio);
                const col = g.color || '#f0b429';
                const today_ = new Date(), end = new Date(g.deadline);
                const daysLeft = Math.round((end.getTime() - today_.getTime()) / 864e5);
                const isAchieved = gPct >= 100;
                const isLate     = daysLeft < 0 && !isAchieved;
                const badgeLabel = isAchieved ? '🏆 Achieved' : isLate ? '⚠ Overdue' : gPct >= 80 ? '🔥 Almost' : gPct >= 50 ? '💪 Halfway' : gPct >= 25 ? '🚀 Started' : '⏳ Beginning';

                return (
                  // KEY on the outer div ensures each goal renders as a fully separate DOM node
                  <div key={g.id} className={`goal-card${isAchieved ? ' achieved' : ''}`} style={{ borderTopColor: col }}>
                    {/* Header row */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--txt)', wordBreak: 'break-word' }}>{g.name}</div>
                        <div style={{ fontSize: 10, color: 'var(--txt3)', marginTop: 2 }}>
                          {daysLeft > 0 ? `${daysLeft} days left` : isAchieved ? 'Completed 🎉' : 'Overdue'}
                          {' · '}{new Date(g.deadline).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexShrink: 0, marginLeft: 8 }}>
                        <span style={{ fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 20, background: col + '22', color: col }}>{badgeLabel}</span>
                        <button className="btn btn-sm" onClick={() => openGoalModal(g.id)}>✏</button>
                        <button className="btn btn-sm btn-danger" onClick={() => deleteGoal(g.id)}>✕</button>
                      </div>
                    </div>

                    {/* Stats */}
                    <div className="gstat-grid">
                      <div className="gstat"><div className="gstat-l">Saved so far</div><div className="gstat-v pos">{F(saved)}</div></div>
                      <div className="gstat"><div className="gstat-l">Target</div><div className="gstat-v">{F(g.target)}</div></div>
                      <div className="gstat">
                        <div className="gstat-l">{isAchieved ? 'Surplus' : 'Still needed'}</div>
                        <div className={`gstat-v ${isAchieved ? 'pos' : 'neg'}`}>{F(Math.abs(g.target - saved))}</div>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="ptrak">
                      <div className="pfill" style={{ width: `${gPct.toFixed(1)}%`, background: col }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginTop: 4, marginBottom: 8 }}>
                      <span style={{ color: col, fontWeight: 700 }}>{gPct.toFixed(1)}% complete</span>
                      {isAchieved
                        ? <span style={{ color: 'var(--gold)', fontWeight: 700 }}>🏆 Goal Achieved!</span>
                        : <span style={{ color: 'var(--txt3)' }}>Target: {new Date(g.deadline).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</span>
                      }
                    </div>

                    {/* Linked assets */}
                    <div style={{ fontSize: 11, color: 'var(--txt3)', fontWeight: 600, marginBottom: 4 }}>Linked assets</div>
                    {g.linkedAssets?.length
                      ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {g.linkedAssets.map(a => {
                          const m = getMeta(portfolio[a]?.sector ?? 'Stock');
                          return <span key={a} className="linked-tag" style={{ color: m.col, borderColor: m.col + '44', background: m.col + '11' }}>{a}</span>;
                        })}
                      </div>
                      : <div style={{ fontSize: 11, color: 'var(--txt3)' }}>Using total portfolio value</div>
                    }

                    {/* Badges earned */}
                    {(g.badges ?? []).length > 0 && (
                      <div style={{ marginTop: 8, fontSize: 11, color: 'var(--txt3)' }}>
                        Badges: <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{g.badges!.join(' · ')}</span>
                      </div>
                    )}
                  </div>
                );
              })
          )}
        </div>

        {/* ════ MORE ════ */}
        <div className={`page${page === 'more' ? ' active' : ''}`}>
          <div className="sub-tabs">
            {(['alerts','history','updates','chatbot'] as MoreTab[]).map(t => (
              <div key={t} className={`sub-tab${moreTab === t ? ' active' : ''}`} onClick={() => setMoreTab(t)}>
                {t === 'alerts' ? 'Alerts' : t === 'history' ? 'History' : t === 'updates' ? 'Updates' : 'AI Advisor'}
              </div>
            ))}
          </div>

          {/* Auto Alerts */}
          {moreTab === 'alerts' && (
            <>
              <div className="card" style={{ marginBottom: 10, background: 'var(--sur2)', borderColor: 'var(--bdr2)' }}>
                <div style={{ fontSize: 11, color: 'var(--txt2)', lineHeight: 1.6 }}>
                  🤖 <b style={{ color: 'var(--gold)' }}>Auto Alerts</b> — Based on your price history, we auto-detect all-time high/low. Set your comfort range %. Alert fires on price breakout.
                </div>
              </div>
              {stockAssets.length === 0
                ? <div className="empty-state"><div className="ei">🔔</div><p>Add stocks to set alerts</p></div>
                : stockAssets.map(a => {
                  const d = portfolio[a];
                  const hist = priceHist[a] ?? [];
                  const pp = hist.map(h => h.price);
                  const hi  = pp.length ? Math.max(...pp) : d.current;
                  const lo  = pp.length ? Math.min(...pp) : d.current;
                  const avg = pp.length ? pp.reduce((s,v) => s+v, 0) / pp.length : d.current;
                  const al  = alerts[a] ?? { range: 5 };
                  return (
                    <div key={a} className="card" style={{ marginBottom: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>{a}</div>
                        <div style={{ fontSize: 11, color: 'var(--txt3)' }}>Current: {F(d.current)}</div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, marginBottom: 10 }}>
                        {[['ALL TIME HIGH', F(hi), 'var(--pos)'], ['AVG PRICE', F(avg), 'var(--warn)'], ['ALL TIME LOW', F(lo), 'var(--neg)']].map(([l, v, c]) => (
                          <div key={l} style={{ background: 'var(--sur2)', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                            <div style={{ fontSize: 9, color: c as string, fontWeight: 700 }}>{l}</div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: c as string }}>{v}</div>
                          </div>
                        ))}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: 11, color: 'var(--txt2)' }}>Alert range:</span>
                        <input type="number" defaultValue={al.range} min={1} max={50}
                          style={{ width: 60, fontSize: 12, padding: '4px 6px' }}
                          onBlur={e => { const newAl = { ...alerts, [a]: { range: +e.target.value } }; saveAlerts(newAl); toast(`Alert set for ${a}`); }} />
                        <span style={{ fontSize: 11, color: 'var(--txt3)' }}>% → "It's your time bro!"</span>
                      </div>
                    </div>
                  );
                })
              }
            </>
          )}

          {/* History */}
          {moreTab === 'history' && (
            <>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <select value={histType} onChange={e => setHistType(e.target.value)} style={{ width: 'auto', fontSize: 11, padding: '5px 8px' }}>
                  <option value="ALL">All Types</option><option value="BUY">Buy</option><option value="SELL">Sell</option>
                </select>
                <input value={histSearch} onChange={e => setHistSearch(e.target.value)} placeholder="Search asset..." style={{ flex: 1, minWidth: 120, fontSize: 11, padding: '5px 8px' }} />
              </div>
              <div className="tw">
                <table>
                  <thead><tr><th>Date</th><th>Type</th><th>Asset</th><th>Qty</th><th>Price</th><th>Value</th><th></th></tr></thead>
                  <tbody>
                    {histTxns.length === 0
                      ? <tr><td colSpan={7} style={{ textAlign: 'center', padding: 16, color: 'var(--txt3)' }}>No transactions</td></tr>
                      : histTxns.map(t => (
                        <tr key={t.id}>
                          <td style={{ color: 'var(--txt3)' }}>{t.date.slice(0,10)}</td>
                          <td><span className={`badge badge-${t.type.toLowerCase()}`}>{t.type}</span></td>
                          <td><b>{t.asset}</b></td><td>{t.qty}</td>
                          <td>{F(t.price)}</td><td>{F(t.price * t.qty)}</td>
                          <td style={{ display: 'flex', gap: 4 }}>
                            <button className="btn btn-sm" onClick={() => openEditTxn(t)}>✏</button>
                            <button className="btn btn-sm btn-danger" onClick={() => deleteTxn(t.id)}>✕</button>
                          </td>
                        </tr>
                      ))
                    }
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* App Updates */}
          {moreTab === 'updates' && (
            <div className="card">
              <div className="sec-title">App Version History</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {APP_UPDATES.map(u => (
                  <div key={u.version} style={{ borderLeft: '3px solid var(--gold)', paddingLeft: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                      <span style={{ background: 'var(--gold)', color: '#050d1a', fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 20 }}>{u.version}</span>
                      <span style={{ fontSize: 12, fontWeight: 700 }}>{u.title}</span>
                      <span style={{ fontSize: 10, color: 'var(--txt3)', marginLeft: 'auto' }}>{u.date}</span>
                    </div>
                    {u.notes.map(n => <div key={n} style={{ fontSize: 11, color: 'var(--txt2)', padding: '2px 0' }}>• {n}</div>)}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Chatbot */}
          {moreTab === 'chatbot' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 260px)', minHeight: 300 }}>
              <div style={{ flex: 1, overflowY: 'auto', paddingBottom: 8 }}>
                {chatMsgs.map((m, i) => (
                  <div key={i} className={`chat-bubble chat-${m.role}`} style={{ whiteSpace: 'pre-line' }}>{m.text}</div>
                ))}
                {chatTyping && <div className="chat-bubble chat-bot" style={{ display: 'flex', gap: 4, padding: '12px 14px' }}><div className="dot" /><div className="dot" /><div className="dot" /></div>}
                <div ref={chatEndRef} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, margin: '8px 0' }}>
                {['Analyze my portfolio','How to add a stock?','Best performer','Explain P&L'].map(q => (
                  <button key={q} className="btn btn-sm" onClick={() => { setChatInput(q); setTimeout(sendChat, 0); }}>{q}</button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder="Ask me anything... (English or Tamil)" style={{ flex: 1, fontSize: 12 }} onKeyDown={e => e.key === 'Enter' && sendChat()} />
                <button className="btn btn-gold" onClick={sendChat} style={{ padding: '8px 14px' }}>Send</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── BOTTOM NAV ── */}
      <div className="bot-nav">
        {([['home','🏠','Home'],['portfolio','📊','Portfolio'],['actions','⚡','Actions'],['goals','🎯','Goals'],['more','☰','More']] as [Page, string, string][]).map(([p, icon, label]) => (
          <div key={p} className={`nav-item${page === p ? ' active' : ''}`} onClick={() => goPage(p)}>
            <div className="nav-icon">{icon}</div>
            <div className="nav-label">{label}</div>
          </div>
        ))}
      </div>

      {/* ── FAB BUTTON — Fixed: separate open/close states ── */}
      <button className={`fab-btn${fabOpen ? ' open' : ''}`} onClick={() => setFabOpen(o => !o)}>+</button>

      {/* FAB overlay — closes menu when tapping outside */}
      <div className={`fab-overlay${fabOpen ? ' visible' : ''}`} onClick={() => setFabOpen(false)} />

      {/* FAB menu — uses CSS class for show/hide, NO inline display:flex conflict */}
      <div className={`fab-menu${fabOpen ? ' visible' : ''}`}>
        <div className="fab-option" onClick={() => { openAddTxn(); setFabOpen(false); }}>
          <div className="fab-label">Add Transaction</div>
          <div className="fab-circle">📈</div>
        </div>
        <div className="fab-option" onClick={() => { setPage('actions'); setActTab('import'); setFabOpen(false); }}>
          <div className="fab-label">Import Excel</div>
          <div className="fab-circle">📂</div>
        </div>
      </div>

      {/* ── TOASTS ── */}
      <div className="toast-area">
        {toasts.map(t => <div key={t.id} className={`toast ${t.type}`}>{t.msg}</div>)}
      </div>

      {/* ── VICTORY ── */}
      <div className={`victory-overlay${victory.open ? ' open' : ''}`} onClick={closeVictory}>
        <canvas ref={confettiRef} id="confettiCanvas" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        <div className="victory-card" onClick={e => e.stopPropagation()}>
          <span className="victory-emoji">{victory.emoji}</span>
          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--gold)', marginBottom: 6 }}>{victory.title}</div>
          <div style={{ fontSize: 13, color: 'var(--txt2)', marginBottom: 18, lineHeight: 1.5, whiteSpace: 'pre-line' }}>{victory.msg}</div>
          <button className="btn btn-gold btn-full" onClick={closeVictory}>Let's go! 🚀</button>
        </div>
      </div>

      {/* ══ SHEETS ══ */}

      {/* Add/Edit Transaction Sheet */}
      <div className={`sheet-overlay${txnSheet ? ' open' : ''}`} onClick={e => { if (e.target === e.currentTarget) setTxnSheet(false); }}>
        <div className="sheet">
          <div className="sheet-handle" />
          <div className="sheet-body">
            <div className="sheet-title">📈 {txnEditId ? 'Edit Transaction' : 'Add Transaction'}</div>
            <div className="frow"><label>Sector</label>
              <select value={txnSector} onChange={e => setTxnSector(e.target.value)}>
                {Object.keys(SECTOR_META).map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="frow"><label>Asset name</label>
              <input value={txnAsset} onChange={e => setTxnAsset(e.target.value.toUpperCase())} placeholder="e.g. ITC, GOLDBEES, BTC" />
            </div>
            <div className="frow"><label>Type</label>
              <select value={txnType} onChange={e => setTxnType(e.target.value as 'BUY'|'SELL')}>
                <option>BUY</option><option>SELL</option>
              </select>
            </div>
            <div className="frow">
              <label>Quantity <span className="ub">{getMeta(txnSector).unit}</span></label>
              <input type="number" value={txnQty} onChange={e => setTxnQty(e.target.value)} placeholder="0" />
            </div>
            <div className="frow">
              <label>Price per {getMeta(txnSector).pp}</label>
              <input type="number" value={txnPrice} onChange={e => setTxnPrice(e.target.value)} placeholder="0.00" />
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => setTxnSheet(false)}>Cancel</button>
              <button className="btn btn-gold" style={{ flex: 2 }} onClick={saveTxn}>Save</button>
            </div>
          </div>
        </div>
      </div>

      {/* Asset Detail Sheet */}
      {assetSheetAsset && (() => {
        const a = assetSheetAsset, d = portfolio[a];
        if (!d) return null;
        const m = getMeta(d.sector);
        const myTxns = txns.filter(t => t.asset === a).reverse();
        const myDiv  = dividends.filter(dv => dv.stock === a);
        const myBonus = bonusShares.filter(b => b.stock === a);
        const hist    = priceHist[a] ?? [];
        const pp      = hist.map(h => h.price);
        const hi      = pp.length ? Math.max(...pp) : d.current;
        const lo      = pp.length ? Math.min(...pp) : d.current;
        return (
          <div className={`sheet-overlay${assetSheet ? ' open' : ''}`} onClick={e => { if (e.target === e.currentTarget) setAssetSheet(false); }}>
            <div className="sheet">
              <div className="sheet-handle" />
              <div className="sheet-body">
                <div className="sheet-title" style={{ color: m.col }}>{a} <span style={{ fontSize: 12, color: 'var(--txt3)', fontWeight: 400 }}>{d.sector}</span></div>
                <div className="gstat-grid">
                  {[['Current', F(d.current), 'var(--txt)'], ['Value', F(d.value), 'var(--txt)'], ['P&L', F(d.pnl), d.pnl >= 0 ? 'var(--pos)' : 'var(--neg)'], ['Units', d.units.toFixed(3), 'var(--txt)'], ['Avg Price', F(d.avg), 'var(--txt)'], ['P&L %', pct(d.pnlPct), d.pnlPct >= 0 ? 'var(--pos)' : 'var(--neg)']].map(([l,v,c]) => (
                    <div key={l} className="gstat"><div className="gstat-l">{l}</div><div className="gstat-v" style={{ color: c as string }}>{v}</div></div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                  <div style={{ background: 'var(--sur2)', borderRadius: 8, padding: 8, flex: 1, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: 'var(--pos)', fontWeight: 700 }}>ALL TIME HIGH</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos)' }}>{F(hi)}</div>
                  </div>
                  <div style={{ background: 'var(--sur2)', borderRadius: 8, padding: 8, flex: 1, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: 'var(--neg)', fontWeight: 700 }}>ALL TIME LOW</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--neg)' }}>{F(lo)}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <div className="sec-title" style={{ margin: 0 }}>Transactions</div>
                  <button className="btn btn-gold btn-sm" onClick={() => { openAddTxn(a); setAssetSheet(false); }}>+ Add</button>
                </div>
                {myTxns.length === 0
                  ? <div style={{ fontSize: 11, color: 'var(--txt3)', marginBottom: 12 }}>No transactions yet</div>
                  : <div className="tw" style={{ marginBottom: 12 }}>
                    <table>
                      <thead><tr><th>Date</th><th>Type</th><th>Qty</th><th>Price</th><th>P&L</th><th></th></tr></thead>
                      <tbody>
                        {myTxns.map(t => {
                          const txnPnl = (d.current - t.price) * t.qty;
                          return (
                            <tr key={t.id}>
                              <td style={{ color: 'var(--txt3)' }}>{t.date.slice(0,10)}</td>
                              <td><span className={`badge badge-${t.type.toLowerCase()}`}>{t.type}</span></td>
                              <td>{t.qty}</td><td>{F(t.price)}</td>
                              <td style={{ color: txnPnl >= 0 ? 'var(--pos)' : 'var(--neg)' }}>{F(txnPnl)}</td>
                              <td style={{ display: 'flex', gap: 4 }}>
                                <button className="btn btn-sm" onClick={() => openEditTxn(t)}>✏</button>
                                <button className="btn btn-sm btn-danger" onClick={() => deleteTxn(t.id)}>✕</button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                }
                {myDiv.length > 0 && (
                  <>
                    <div className="sec-title">Dividends</div>
                    <div className="tw" style={{ marginBottom: 12 }}>
                      <table>
                        <thead><tr><th>Date</th><th>Per Share</th><th>Total</th></tr></thead>
                        <tbody>{myDiv.map(dv => <tr key={dv.id}><td style={{ color: 'var(--txt3)' }}>{dv.date}</td><td>{F(dv.perShare)}</td><td className="pos">{F(dv.total)}</td></tr>)}</tbody>
                      </table>
                    </div>
                  </>
                )}
                {myBonus.length > 0 && (
                  <>
                    <div className="sec-title">Bonus Shares</div>
                    {myBonus.map(b => <div key={b.id} style={{ background: 'var(--sur2)', borderRadius: 8, padding: '8px 10px', marginBottom: 6, fontSize: 12, display: 'flex', justifyContent: 'space-between' }}><span>🎁 <b>+{b.units}</b> units on {b.date}</span><span style={{ color: 'var(--txt3)' }}>{b.note}</span></div>)}
                  </>
                )}
                <div style={{ height: 20 }} />
              </div>
            </div>
          </div>
        );
      })()}

      {/* Dividend Sheet */}
      <div className={`sheet-overlay${divSheet ? ' open' : ''}`} onClick={e => { if (e.target === e.currentTarget) setDivSheet(false); }}>
        <div className="sheet">
          <div className="sheet-handle" />
          <div className="sheet-body">
            <div className="sheet-title">💰 Dividend Entry</div>
            <div className="frow"><label>Stock</label>
              <select value={divStock} onChange={e => setDivStock(e.target.value)}>
                {assets.filter(a => portfolio[a].sector === 'Stock').map(a => <option key={a}>{a}</option>)}
              </select>
            </div>
            <div className="frow"><label>Units held (auto)</label>
              <input readOnly value={(portfolio[divStock]?.units ?? 0).toFixed(3)} style={{ opacity: .6 }} />
            </div>
            <div className="frow"><label>Dividend per share</label>
              <input type="number" value={divPerShare} onChange={e => setDivPerShare(e.target.value)} placeholder="e.g. 8.50" />
            </div>
            <div className="frow"><label>Total (auto)</label>
              <input readOnly value={cf((portfolio[divStock]?.units ?? 0) * (+divPerShare || 0), currency)} style={{ opacity: .6, color: 'var(--pos)' }} />
            </div>
            <div className="frow"><label>Date</label>
              <input type="date" value={divDate} onChange={e => setDivDate(e.target.value)} />
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => setDivSheet(false)}>Cancel</button>
              <button className="btn btn-gold" style={{ flex: 2 }} onClick={saveDividend}>Save</button>
            </div>
          </div>
        </div>
      </div>

      {/* Bonus Sheet */}
      <div className={`sheet-overlay${bonusSheet ? ' open' : ''}`} onClick={e => { if (e.target === e.currentTarget) setBonusSheet(false); }}>
        <div className="sheet">
          <div className="sheet-handle" />
          <div className="sheet-body">
            <div className="sheet-title">🎁 Bonus Shares</div>
            <div className="frow"><label>Stock</label>
              <select value={bonusStock} onChange={e => setBonusStock(e.target.value)}>
                {assets.filter(a => portfolio[a].sector === 'Stock').map(a => <option key={a}>{a}</option>)}
              </select>
            </div>
            <div className="frow"><label>Bonus units received</label>
              <input type="number" value={bonusUnits} onChange={e => setBonusUnits(e.target.value)} placeholder="e.g. 10" />
            </div>
            <div className="frow"><label>Date</label>
              <input type="date" value={bonusDate} onChange={e => setBonusDate(e.target.value)} />
            </div>
            <div className="frow"><label>Note (optional)</label>
              <input value={bonusNote} onChange={e => setBonusNote(e.target.value)} placeholder="e.g. 1:2 bonus issue" />
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => setBonusSheet(false)}>Cancel</button>
              <button className="btn btn-gold" style={{ flex: 2 }} onClick={saveBonus}>Save</button>
            </div>
          </div>
        </div>
      </div>

      {/* Goal Sheet */}
      <div className={`sheet-overlay${goalSheet ? ' open' : ''}`} onClick={e => { if (e.target === e.currentTarget) setGoalSheet(false); }}>
        <div className="sheet">
          <div className="sheet-handle" />
          <div className="sheet-body">
            <div className="sheet-title">🎯 {goalEditId ? 'Edit Goal' : 'Add Goal'}</div>
            <div className="frow"><label>Goal name</label>
              <input value={goalName} onChange={e => setGoalName(e.target.value)} placeholder="e.g. Buy a Car, Dream House" />
            </div>
            <div className="frow"><label>Target amount ({SYMS[currency]})</label>
              <input type="number" value={goalTarget} onChange={e => setGoalTarget(e.target.value)} placeholder="0.00" />
            </div>
            <div className="frow"><label>Target date</label>
              <input type="date" value={goalDeadline} onChange={e => setGoalDeadline(e.target.value)} />
            </div>
            <div className="frow">
              <label>Color</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                {['#f0b429','#3b82f6','#22c55e','#ef4444','#8b5cf6','#14b8a6'].map(c => (
                  <div key={c} className={`gcol-dot${goalColor === c ? ' active' : ''}`} style={{ background: c }} onClick={() => setGoalColor(c)} />
                ))}
              </div>
            </div>
            <div className="frow">
              <label>Link assets <span style={{ fontSize: 9, color: 'var(--txt3)' }}>(their value counts toward goal)</span></label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {assets.map(a => {
                  const linked = goalLinked.includes(a); const m = getMeta(portfolio[a].sector);
                  return (
                    <label key={a} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 20, border: `1.5px solid ${linked ? m.col : 'var(--bdr)'}`, background: linked ? m.col + '18' : 'transparent', cursor: 'pointer', fontSize: 11, fontWeight: 600, color: linked ? m.col : 'var(--txt2)', transition: '.15s' }}>
                      <input type="checkbox" checked={linked} onChange={() => toggleGoalAsset(a)} style={{ display: 'none' }} />{a}
                    </label>
                  );
                })}
                {assets.length === 0 && <div style={{ fontSize: 11, color: 'var(--txt3)' }}>No assets yet</div>}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => setGoalSheet(false)}>Cancel</button>
              <button className="btn btn-gold" style={{ flex: 2 }} onClick={saveGoal}>Save Goal</button>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
