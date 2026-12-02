/**
 * Portfolio Accounting & Valuation Engine (Independent Ledger)
 * Rebuilt in vanilla JS for the Investment Decision Terminal.
 */
(function (global) {
  'use strict';

  const MARKETS = ['TW', 'TWO', 'US', 'JP'];
  const CURRENCIES = ['TWD', 'USD', 'JPY'];
  const MARKET_CURRENCY_MAP = {
    TW: 'TWD',
    TWO: 'TWD',
    US: 'USD',
    JP: 'JPY',
  };
  const DEFAULT_MARKET_MINIMUM_SHARES = {
    TW: 1,
    TWO: 1,
    US: 1,
    JP: 100,
  };
  const ALLOCATION_PALETTE = [
    '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899',
    '#06b6d4', '#6366f1', '#14b8a6', '#f97316', '#a855f7',
    '#84cc16', '#d946ef', '#0ea5e9', '#f43f5e', '#eab308',
  ];
  const CASH_COLOR = '#64748b';
  const UNALLOCATED_COLOR = '#475569';

  function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function validNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function positive(value) {
    return validNumber(value) && value > 0;
  }

  function quoteKey(market, symbol) {
    return `${String(market || '').trim().toUpperCase()}:${String(symbol || '').trim().toUpperCase()}`;
  }

  function toYahooSymbol(market, symbol) {
    const sym = String(symbol || '').trim().toUpperCase();
    if (!sym) return '';
    if (market === 'TW') return sym.endsWith('.TW') ? sym : `${sym}.TW`;
    if (market === 'TWO') return sym.endsWith('.TWO') ? sym : `${sym}.TWO`;
    if (market === 'JP') return sym.endsWith('.T') ? sym : `${sym}.T`;
    return sym;
  }

  function isValidIsoDate(asOf) {
    if (typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return false;
    const date = new Date(`${asOf}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === asOf;
  }

  function taipeiDate(now) {
    const d = now instanceof Date ? now : new Date();
    return d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  }

  function isQuoteStale(asOf, todayStr) {
    if (!isValidIsoDate(asOf)) return true;
    const ref = isValidIsoDate(todayStr) ? todayStr : taipeiDate();
    const a = Date.parse(`${asOf}T00:00:00Z`);
    const b = Date.parse(`${ref}T00:00:00Z`);
    return b - a > 86400 * 1000;
  }

  function createManualQuote(market, symbol, price, asOf) {
    const m = String(market || '').trim().toUpperCase();
    const sym = String(symbol || '').trim().toUpperCase();
    if (!MARKETS.includes(m) || !sym || !positive(price) || !isValidIsoDate(asOf)) return null;
    return {
      market: m,
      symbol: sym,
      currency: MARKET_CURRENCY_MAP[m],
      price: Number(price),
      asOf,
      source: '手動輸入',
    };
  }

  function mergeMarketSnapshot(prevSnapshot, freshSnapshot) {
    const prevQuotes = Array.isArray(prevSnapshot && prevSnapshot.quotes) ? prevSnapshot.quotes : [];
    const freshQuotes = Array.isArray(freshSnapshot && freshSnapshot.quotes) ? freshSnapshot.quotes : [];
    const quoteMap = new Map();

    for (const q of prevQuotes) {
      if (isRecord(q) && MARKETS.includes(q.market) && typeof q.symbol === 'string' && q.symbol.trim() && positive(q.price)) {
        quoteMap.set(quoteKey(q.market, q.symbol), {
          ...q,
          symbol: q.symbol.trim().toUpperCase(),
          currency: MARKET_CURRENCY_MAP[q.market],
        });
      }
    }
    for (const q of freshQuotes) {
      if (isRecord(q) && MARKETS.includes(q.market) && typeof q.symbol === 'string' && q.symbol.trim() && positive(q.price)) {
        quoteMap.set(quoteKey(q.market, q.symbol), {
          ...q,
          symbol: q.symbol.trim().toUpperCase(),
          currency: MARKET_CURRENCY_MAP[q.market],
        });
      }
    }

    const prevFx = isRecord(prevSnapshot && prevSnapshot.fx) ? prevSnapshot.fx : null;
    const freshFx = isRecord(freshSnapshot && freshSnapshot.fx) ? freshSnapshot.fx : null;
    const mergedRates = { TWD: 1 };
    let fxAsOf = (freshFx && isValidIsoDate(freshFx.asOf) ? freshFx.asOf : null) ||
                 (prevFx && isValidIsoDate(prevFx.asOf) ? prevFx.asOf : '') || '';
    let fxSource = (freshFx && typeof freshFx.source === 'string' && freshFx.source) ||
                   (prevFx && typeof prevFx.source === 'string' && prevFx.source) || '';

    for (const c of ['USD', 'JPY']) {
      const freshRate = freshFx && isRecord(freshFx.rates) ? freshFx.rates[c] : undefined;
      const prevRate = prevFx && isRecord(prevFx.rates) ? prevFx.rates[c] : undefined;
      if (positive(freshRate)) {
        mergedRates[c] = freshRate;
      } else if (positive(prevRate)) {
        mergedRates[c] = prevRate;
      }
    }

    const hasForeignFx = positive(mergedRates.USD) || positive(mergedRates.JPY);
    const fx = hasForeignFx ? { base: 'TWD', rates: mergedRates, asOf: fxAsOf, source: fxSource } : null;
    const errors = Array.isArray(freshSnapshot && freshSnapshot.errors) ? freshSnapshot.errors : [];

    return {
      quotes: Array.from(quoteMap.values()),
      fx,
      errors,
    };
  }

  function validatePortfolioDocument(input) {
    if (!isRecord(input)) return ['投資組合資料格式錯誤'];
    const errors = [];
    if (!Array.isArray(input.holdings)) errors.push('持股資料必須是清單');
    if (!isRecord(input.cash)) errors.push('現金資料格式錯誤');
    if (isRecord(input.cash)) {
      for (const currency of CURRENCIES) {
        const amount = input.cash[currency];
        if (!validNumber(amount) || amount < 0) {
          errors.push(`${currency} 現金必須是大於或等於零的有限數字`);
        }
      }
    }
    if (
      input.targetCashWeightPct !== undefined &&
      (!validNumber(input.targetCashWeightPct) || input.targetCashWeightPct < 0 || input.targetCashWeightPct > 100)
    ) {
      errors.push('現金目標比例必須介於 0% 到 100%');
    }
    if (!Array.isArray(input.holdings)) return errors;

    let targetTotal = 0;
    const seen = new Set();
    input.holdings.forEach((entry, i) => {
      if (!isRecord(entry)) {
        errors.push(`第 ${i + 1} 項持股格式錯誤`);
        return;
      }
      const market = entry.market;
      const symbol = entry.symbol;
      if (typeof market !== 'string' || !MARKETS.includes(market)) {
        errors.push(`第 ${i + 1} 項市場代碼無效`);
      }
      if (typeof symbol !== 'string' || !symbol.trim()) {
        errors.push(`第 ${i + 1} 項股票代碼不可空白`);
      }
      if (entry.name !== undefined && typeof entry.name !== 'string') {
        errors.push(`第 ${i + 1} 項名稱格式錯誤`);
      }
      if (entry.manualPriceOverride !== undefined && entry.manualPriceOverride !== null) {
        const q = entry.manualPriceOverride;
        if (
          !isRecord(q) ||
          q.market !== market ||
          typeof symbol !== 'string' ||
          q.symbol !== symbol.trim().toUpperCase() ||
          !positive(q.price) ||
          !isValidIsoDate(q.asOf) ||
          q.currency !== MARKET_CURRENCY_MAP[market] ||
          q.source !== '手動輸入'
        ) {
          errors.push(`第 ${i + 1} 項手動市價資料無效`);
        }
      }
      for (const field of ['averageCost', 'quantity', 'targetWeightPct']) {
        if (!validNumber(entry[field])) {
          errors.push(`第 ${i + 1} 項 ${field} 必須是有限數字`);
        }
      }
      if (entry.longTermTargetPrice !== undefined && entry.longTermTargetPrice !== null && !positive(entry.longTermTargetPrice)) {
        errors.push(`第 ${i + 1} 項長期目標價必須大於零`);
      }
      if (validNumber(entry.averageCost) && entry.averageCost < 0) {
        errors.push(`第 ${i + 1} 項平均成本不可為負數`);
      }
      if (validNumber(entry.quantity) && entry.quantity < 0) {
        errors.push(`第 ${i + 1} 項股數不可為負數`);
      }
      if (validNumber(entry.targetWeightPct)) {
        if (entry.targetWeightPct < 0 || entry.targetWeightPct > 100) {
          errors.push(`第 ${i + 1} 項目標比例必須介於 0% 到 100%`);
        } else {
          targetTotal += entry.targetWeightPct;
        }
      }
      if (typeof market === 'string' && typeof symbol === 'string' && symbol.trim()) {
        const key = `${market}:${symbol.trim().toUpperCase()}`;
        if (seen.has(key)) errors.push(`標的重複：${key}`);
        seen.add(key);
      }
    });

    targetTotal += validNumber(input.targetCashWeightPct) ? input.targetCashWeightPct : 0;
    if (targetTotal > 100 + 1e-9) {
      errors.push('股票與現金目標比例合計不可超過 100%');
    }
    return errors;
  }

  function evaluatePortfolio(doc, snapshot) {
    const safeDoc = doc || { holdings: [], cash: { TWD: 0, USD: 0, JPY: 0 }, targetCashWeightPct: 0 };
    const safeSnap = snapshot || { quotes: [], fx: null, errors: [] };
    const missing = [];
    const requiredFx = new Set();

    if ((safeDoc.cash && safeDoc.cash.USD) > 0) requiredFx.add('USD');
    if ((safeDoc.cash && safeDoc.cash.JPY) > 0) requiredFx.add('JPY');
    for (const holding of safeDoc.holdings || []) {
      if (holding.quantity > 0) {
        const currency = MARKET_CURRENCY_MAP[holding.market];
        if (currency && currency !== 'TWD') requiredFx.add(currency);
      }
    }

    const fx = { TWD: 1, USD: undefined, JPY: undefined };
    for (const currency of ['USD', 'JPY']) {
      const rate = safeSnap.fx && safeSnap.fx.rates ? safeSnap.fx.rates[currency] : undefined;
      if (positive(rate)) fx[currency] = rate;
    }
    for (const currency of requiredFx) {
      if (!fx[currency]) {
        missing.push({ type: 'fx', key: currency, message: `缺少 ${currency} 兌新台幣匯率` });
      }
    }

    const quoteList = Array.isArray(safeSnap.quotes) ? safeSnap.quotes : [];
    const rows = (safeDoc.holdings || []).map((instrument) => {
      const currency = MARKET_CURRENCY_MAP[instrument.market];
      const normSym = String(instrument.symbol || '').trim().toUpperCase();
      const quote =
        instrument.manualPriceOverride ||
        quoteList.find((q) => q.market === instrument.market && String(q.symbol || '').trim().toUpperCase() === normSym);
      const hasQuote = positive(quote && quote.price);
      const rate = fx[currency];

      if (instrument.quantity > 0 && !hasQuote) {
        missing.push({
          type: 'quote',
          key: `${instrument.market}:${normSym}`,
          message: `缺少 ${normSym} 行情`,
        });
      }

      const currentValueTwd =
        instrument.quantity === 0 ? 0 : hasQuote && rate ? instrument.quantity * quote.price * rate : undefined;
      const unrealizedPlTwd =
        instrument.quantity === 0 ? 0 : hasQuote && rate ? (quote.price - instrument.averageCost) * instrument.quantity * rate : undefined;
      const cost = instrument.quantity * instrument.averageCost;

      return {
        instrument,
        currency,
        fxRateTwd: rate,
        quote: hasQuote ? quote : undefined,
        currentValueTwd,
        unrealizedPlTwd,
        unrealizedPlNative:
          instrument.quantity === 0 ? 0 : hasQuote && rate ? (quote.price - instrument.averageCost) * instrument.quantity : undefined,
        unrealizedPlPct:
          instrument.quantity === 0 ? 0 : hasQuote && cost > 0 ? (((quote.price - instrument.averageCost) * instrument.quantity) / cost) * 100 : undefined,
      };
    });

    let cashTwd = safeDoc.cash && validNumber(safeDoc.cash.TWD) ? safeDoc.cash.TWD : 0;
    for (const currency of ['USD', 'JPY']) {
      const bal = safeDoc.cash ? safeDoc.cash[currency] : 0;
      if (bal > 0) {
        cashTwd = cashTwd !== undefined && fx[currency] ? cashTwd + bal * fx[currency] : undefined;
      }
    }

    const complete = missing.length === 0;
    const cashTargetWeightPct = safeDoc.targetCashWeightPct ?? 0;
    const totalStockTwd = complete ? rows.reduce((sum, row) => sum + (row.currentValueTwd ?? 0), 0) : undefined;
    const totalCashTwd = complete ? cashTwd : undefined;
    const totalAssetsTwd =
      complete && totalStockTwd !== undefined && totalCashTwd !== undefined ? totalStockTwd + totalCashTwd : undefined;

    const costInputsValid = (safeDoc.holdings || []).every((holding) => {
      const currency = MARKET_CURRENCY_MAP[holding.market];
      return (
        currency !== undefined &&
        validNumber(holding.averageCost) &&
        holding.averageCost >= 0 &&
        validNumber(holding.quantity) &&
        holding.quantity >= 0 &&
        (holding.quantity === 0 || (fx[currency] !== undefined && Number.isFinite(fx[currency])))
      );
    });
    const costBasisValue = costInputsValid
      ? (safeDoc.holdings || []).reduce((sum, holding) => {
          const currency = MARKET_CURRENCY_MAP[holding.market];
          const rate = fx[currency] ?? 1;
          return sum + holding.averageCost * holding.quantity * rate;
        }, 0)
      : undefined;
    const totalCostBasisTwd = costBasisValue !== undefined && Number.isFinite(costBasisValue) ? costBasisValue : undefined;
    const totalUnrealizedPlTwd =
      complete && totalStockTwd !== undefined && totalCostBasisTwd !== undefined
        ? totalStockTwd - totalCostBasisTwd
        : undefined;

    if (complete && totalAssetsTwd !== undefined) {
      for (const row of rows) {
        const value = row.currentValueTwd ?? 0;
        row.currentWeightPct = totalAssetsTwd > 0 ? (value / totalAssetsTwd) * 100 : undefined;
        row.targetAmountTwd = (totalAssetsTwd * row.instrument.targetWeightPct) / 100;
        row.differenceTwd = value - row.targetAmountTwd;
        row.differenceNative =
          row.fxRateTwd !== undefined && row.fxRateTwd > 0 ? row.differenceTwd / row.fxRateTwd : undefined;
      }
    }

    return {
      complete,
      missing,
      holdings: rows,
      cashTargetWeightPct,
      totalStockTwd,
      totalCashTwd,
      totalAssetsTwd,
      totalCostBasisTwd,
      totalUnrealizedPlTwd,
      cashTargetAmountTwd:
        complete && totalAssetsTwd !== undefined ? (totalAssetsTwd * cashTargetWeightPct) / 100 : undefined,
      cashDifferenceTwd:
        complete && totalAssetsTwd !== undefined && totalCashTwd !== undefined
          ? totalCashTwd - (totalAssetsTwd * cashTargetWeightPct) / 100
          : undefined,
    };
  }

  function recommendWholeShareTrade(differenceNative, quotePrice, minimumShares) {
    const minSh = minimumShares === undefined ? 1 : minimumShares;
    if (
      differenceNative === undefined ||
      !Number.isFinite(differenceNative) ||
      quotePrice === undefined ||
      !Number.isFinite(quotePrice) ||
      quotePrice <= 0 ||
      !Number.isInteger(minSh) ||
      minSh < 1
    ) {
      return null;
    }
    if (differenceNative === 0) return { side: 'none', shares: 0 };
    const side = differenceNative > 0 ? 'sell' : 'buy';
    const rawShares = Math.floor(Math.abs(differenceNative) / quotePrice);
    const shares = Math.floor(rawShares / minSh) * minSh;
    return { side, shares };
  }

  function relativeAllocationGap(currentPct, targetPct) {
    if (
      currentPct === undefined ||
      targetPct === undefined ||
      !Number.isFinite(currentPct) ||
      !Number.isFinite(targetPct)
    ) {
      return undefined;
    }
    return targetPct === 0 ? (currentPct === 0 ? 0 : Infinity) : ((currentPct - targetPct) / targetPct) * 100;
  }

  function rebalanceAlertLevel(gapPct, thresholdPct, shares, minimumShares, isCash) {
    if (gapPct === undefined || Number.isNaN(gapPct) || Math.abs(gapPct) < thresholdPct) return 'none';
    if (isCash) return 'actionable';
    if (shares === undefined || !Number.isInteger(minimumShares) || minimumShares < 1) return 'caution';
    return shares >= minimumShares ? 'actionable' : 'caution';
  }

  function targetPriceGapPct(currentPrice, targetPrice) {
    if (!positive(currentPrice) || !positive(targetPrice)) return null;
    return (targetPrice / currentPrice - 1) * 100;
  }

  function targetPriceGapFromCostPct(averageCost, targetPrice) {
    if (!positive(averageCost) || !positive(targetPrice)) return null;
    return (targetPrice / averageCost - 1) * 100;
  }

  function scaleAllocationPercent(percent) {
    const value = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
    const cutoff = 15;
    const expandedWidth = 70;
    return value <= cutoff
      ? (value / cutoff) * expandedWidth
      : expandedWidth + ((value - cutoff) / (100 - cutoff)) * (100 - expandedWidth);
  }

  function isDailySnapshot(value) {
    if (!isRecord(value)) return false;
    if (!isValidIsoDate(value.date) || !validNumber(value.totalAssetsTwd) || value.totalAssetsTwd < 0 || !Array.isArray(value.allocations)) {
      return false;
    }
    return value.allocations.every(
      (item) =>
        isRecord(item) &&
        typeof item.key === 'string' &&
        item.key.length <= 180 &&
        typeof item.label === 'string' &&
        item.label.length <= 120 &&
        (item.kind === 'holding' || item.kind === 'cash') &&
        validNumber(item.valueTwd) &&
        item.valueTwd >= 0 &&
        validNumber(item.weightPct) &&
        item.weightPct >= 0
    );
  }

  function buildDailySnapshot(valuation, date, cash, fxRates) {
    const total = valuation && valuation.totalAssetsTwd;
    if (!valuation || !valuation.complete || total === undefined || !Number.isFinite(total) || total < 0 || !isValidIsoDate(date)) {
      return null;
    }
    const allocations = (valuation.holdings || []).map(({ instrument, currentValueTwd }) => ({
      key: `holding:${instrument.market}:${String(instrument.symbol || '').trim().toUpperCase()}`,
      label: instrument.name || instrument.symbol,
      kind: 'holding',
      valueTwd: currentValueTwd ?? 0,
      weightPct: total > 0 ? ((currentValueTwd ?? 0) / total) * 100 : 0,
    }));

    if (cash && valuation.totalCashTwd !== undefined) {
      for (const currency of CURRENCIES) {
        const rate = currency === 'TWD' ? 1 : fxRates && fxRates[currency];
        if (cash[currency] > 0 && (!Number.isFinite(rate) || !rate)) return null;
        if (!cash[currency]) continue;
        const valueTwd = cash[currency] * (rate || 1);
        allocations.push({
          key: `cash:${currency}`,
          label: `${currency} 現金`,
          kind: 'cash',
          valueTwd,
          weightPct: total > 0 ? (valueTwd / total) * 100 : 0,
        });
      }
    } else if (valuation.totalCashTwd !== undefined) {
      allocations.push({
        key: 'cash:all',
        label: '現金',
        kind: 'cash',
        valueTwd: valuation.totalCashTwd,
        weightPct: total > 0 ? (valuation.totalCashTwd / total) * 100 : 0,
      });
    }

    if (allocations.some((item) => !Number.isFinite(item.valueTwd) || item.valueTwd < 0 || !Number.isFinite(item.weightPct))) {
      return null;
    }
    return { date, totalAssetsTwd: total, allocations };
  }

  function upsertDailySnapshot(history, next) {
    const byDate = new Map();
    for (const snapshot of Array.isArray(history) ? history : []) {
      if (isDailySnapshot(snapshot)) byDate.set(snapshot.date, snapshot);
    }
    if (isDailySnapshot(next)) byDate.set(next.date, next);
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }

  function parseDailyHistory(value) {
    if (!Array.isArray(value)) return [];
    return value.filter(isDailySnapshot).reduce((acc, row) => upsertDailySnapshot(acc, row), []);
  }

  function createDemoData() {
    const today = taipeiDate();
    const portfolio = {
      holdings: [
        { market: 'TW', symbol: '2330', name: '台積電', averageCost: 890, quantity: 1000, targetWeightPct: 40, longTermTargetPrice: 1250 },
        { market: 'TWO', symbol: '6488', name: '環球晶', averageCost: 410, quantity: 400, targetWeightPct: 12, longTermTargetPrice: 520 },
        { market: 'US', symbol: 'NVDA', name: 'NVIDIA', averageCost: 112.5, quantity: 80, targetWeightPct: 26, longTermTargetPrice: 175 },
        { market: 'JP', symbol: '7203', name: 'Toyota', averageCost: 2650, quantity: 200, targetWeightPct: 10, longTermTargetPrice: 3200 },
      ],
      cash: { TWD: 165000, USD: 2200, JPY: 180000 },
      targetCashWeightPct: 12,
    };
    const snapshot = {
      quotes: [
        { market: 'TW', symbol: '2330', currency: 'TWD', price: 1035, asOf: today, source: '示範報價' },
        { market: 'TWO', symbol: '6488', currency: 'TWD', price: 388, asOf: today, source: '示範報價' },
        { market: 'US', symbol: 'NVDA', currency: 'USD', price: 138.4, asOf: today, source: '示範報價' },
        { market: 'JP', symbol: '7203', currency: 'JPY', price: 2820, asOf: today, source: '示範報價' },
      ],
      fx: {
        base: 'TWD',
        rates: { TWD: 1, USD: 32.45, JPY: 0.214 },
        asOf: today,
        source: '示範匯率',
      },
      errors: [],
    };
    const baseEval = evaluatePortfolio(portfolio, snapshot);
    const history = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const ds = taipeiDate(d);
      const factor = 1 - i * 0.008 + ((i % 2 === 0 ? 1 : -1) * 0.004);
      const snap = buildDailySnapshot(baseEval, ds, portfolio.cash, snapshot.fx.rates);
      if (snap) {
        snap.totalAssetsTwd = Math.round(snap.totalAssetsTwd * factor);
        snap.allocations = snap.allocations.map((a) => ({
          ...a,
          valueTwd: Math.round(a.valueTwd * factor),
        }));
        history.push(snap);
      }
    }
    return { portfolio, snapshot, history };
  }

  const api = {
    MARKETS,
    CURRENCIES,
    MARKET_CURRENCY_MAP,
    DEFAULT_MARKET_MINIMUM_SHARES,
    ALLOCATION_PALETTE,
    CASH_COLOR,
    UNALLOCATED_COLOR,
    quoteKey,
    toYahooSymbol,
    isValidIsoDate,
    taipeiDate,
    isQuoteStale,
    createManualQuote,
    mergeMarketSnapshot,
    validatePortfolioDocument,
    evaluatePortfolio,
    recommendWholeShareTrade,
    relativeAllocationGap,
    rebalanceAlertLevel,
    targetPriceGapPct,
    targetPriceGapFromCostPct,
    scaleAllocationPercent,
    isDailySnapshot,
    buildDailySnapshot,
    upsertDailySnapshot,
    parseDailyHistory,
    createDemoData,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.PortfolioEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
