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
    for (const numField of ['totalStockTwd', 'totalCashTwd', 'totalCostBasisTwd']) {
      if (value[numField] !== undefined && (!validNumber(value[numField]) || value[numField] < 0)) return false;
    }
    if (value.unrealizedPlTwd !== undefined && !validNumber(value.unrealizedPlTwd)) return false;
    if (value.note !== undefined && (typeof value.note !== 'string' || value.note.length > 240)) return false;
    if (value.fxRates !== undefined) {
      if (!isRecord(value.fxRates)) return false;
      for (const cur of Object.keys(value.fxRates)) {
        if (!CURRENCIES.includes(cur) || !positive(value.fxRates[cur])) return false;
      }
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

  function buildDailySnapshot(valuation, date, cash, fxRates, note) {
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

    const snap = { date, totalAssetsTwd: total, allocations };
    if (validNumber(valuation.totalStockTwd) && valuation.totalStockTwd >= 0) {
      snap.totalStockTwd = valuation.totalStockTwd;
    }
    if (validNumber(valuation.totalCashTwd) && valuation.totalCashTwd >= 0) {
      snap.totalCashTwd = valuation.totalCashTwd;
    }
    if (validNumber(valuation.totalCostBasisTwd) && valuation.totalCostBasisTwd >= 0) {
      snap.totalCostBasisTwd = valuation.totalCostBasisTwd;
    }
    if (validNumber(valuation.totalUnrealizedPlTwd)) {
      snap.unrealizedPlTwd = valuation.totalUnrealizedPlTwd;
    }
    if (isRecord(fxRates)) {
      const cleanFx = {};
      for (const cur of CURRENCIES) {
        if (positive(fxRates[cur])) cleanFx[cur] = fxRates[cur];
      }
      if (Object.keys(cleanFx).length) snap.fxRates = cleanFx;
    }
    if (typeof note === 'string' && note.trim()) {
      snap.note = note.trim().slice(0, 240);
    }
    return snap;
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

  function createManualSnapshot(input) {
    if (!isRecord(input) || !isValidIsoDate(input.date)) return null;
    const stock = Number(input.totalStockTwd);
    const cash = Number(input.totalCashTwd);
    if (!validNumber(stock) || stock < 0 || !validNumber(cash) || cash < 0) return null;
    const total = stock + cash;
    const hasCost = input.totalCostBasisTwd !== undefined && input.totalCostBasisTwd !== null && input.totalCostBasisTwd !== '';
    const cost = hasCost ? Number(input.totalCostBasisTwd) : undefined;
    if (cost !== undefined && (!validNumber(cost) || cost < 0)) return null;

    let allocations = Array.isArray(input.allocations) && input.allocations.length ? input.allocations : null;
    if (!allocations) {
      allocations = [];
      if (stock > 0 || cash === 0) {
        allocations.push({
          key: 'holding:manual',
          label: '股票部位（手動）',
          kind: 'holding',
          valueTwd: stock,
          weightPct: total > 0 ? (stock / total) * 100 : 0,
        });
      }
      if (cash > 0) {
        allocations.push({
          key: 'cash:all',
          label: '現金',
          kind: 'cash',
          valueTwd: cash,
          weightPct: total > 0 ? (cash / total) * 100 : 0,
        });
      }
    }

    const snap = {
      date: input.date,
      totalAssetsTwd: total,
      allocations,
      totalStockTwd: stock,
      totalCashTwd: cash,
    };
    if (cost !== undefined) {
      snap.totalCostBasisTwd = cost;
      snap.unrealizedPlTwd = stock - cost;
    }
    if (typeof input.note === 'string' && input.note.trim()) {
      snap.note = input.note.trim().slice(0, 240);
    }
    return isDailySnapshot(snap) ? snap : null;
  }

  function deleteDailySnapshot(history, date) {
    if (!Array.isArray(history)) return [];
    return history
      .filter((row) => isDailySnapshot(row) && row.date !== date)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function filterHistoryByRange(history, rangeKey) {
    const sorted = (Array.isArray(history) ? history : []).slice().sort((a, b) => a.date.localeCompare(b.date));
    if (!sorted.length || !rangeKey || rangeKey === 'ALL') return sorted;
    const latestDate = sorted[sorted.length - 1].date;
    const latestMs = Date.parse(`${latestDate}T00:00:00Z`);
    if (rangeKey === 'YTD') {
      const yearPrefix = `${latestDate.slice(0, 4)}-`;
      return sorted.filter((row) => row.date.startsWith(yearPrefix));
    }
    const daysMap = { '1M': 30, '3M': 90, '6M': 180, '1Y': 365 };
    const days = daysMap[rangeKey];
    if (!days) return sorted;
    const cutoff = latestMs - days * 86400 * 1000;
    return sorted.filter((row) => Date.parse(`${row.date}T00:00:00Z`) >= cutoff);
  }

  function aggregateHistory(history, granularity) {
    const sorted = (Array.isArray(history) ? history : []).slice().sort((a, b) => a.date.localeCompare(b.date));
    if (!sorted.length || !granularity || granularity === '1d') return sorted;
    const buckets = new Map();
    for (const row of sorted) {
      let key = row.date;
      if (granularity === '1mo') {
        key = row.date.slice(0, 7);
      } else if (granularity === '1wk') {
        const dt = new Date(`${row.date}T00:00:00Z`);
        const day = dt.getUTCDay() || 7;
        dt.setUTCDate(dt.getUTCDate() + 4 - day);
        const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
        const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
        key = `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
      }
      buckets.set(key, row);
    }
    return Array.from(buckets.values());
  }

  function snapshotCashTwd(snap) {
    if (!snap) return 0;
    if (validNumber(snap.totalCashTwd)) return snap.totalCashTwd;
    return (snap.allocations || [])
      .filter((a) => a.kind === 'cash')
      .reduce((sum, a) => sum + (a.valueTwd || 0), 0);
  }

  function computeAnnualMatrix(history) {
    const sorted = (Array.isArray(history) ? history : []).slice().sort((a, b) => a.date.localeCompare(b.date));
    if (!sorted.length) return [];
    const monthlyEnds = aggregateHistory(sorted, '1mo');
    const monthIdxMap = new Map(monthlyEnds.map((s, idx) => [s.date.slice(0, 7), idx]));
    const years = Array.from(new Set(sorted.map((s) => s.date.slice(0, 4)))).sort();

    return years.map((year) => {
      const yearRows = sorted.filter((s) => s.date.startsWith(`${year}-`));
      const prevYearEnd = sorted.filter((s) => Number(s.date.slice(0, 4)) === Number(year) - 1).pop();
      const baseSnap = prevYearEnd || yearRows[0];
      const endSnap = yearRows[yearRows.length - 1];
      const netChangeTwd = endSnap.totalAssetsTwd - baseSnap.totalAssetsTwd;
      const netChangePct = baseSnap.totalAssetsTwd > 0 ? (netChangeTwd / baseSnap.totalAssetsTwd) * 100 : 0;
      const endCashPct = endSnap.totalAssetsTwd > 0 ? (snapshotCashTwd(endSnap) / endSnap.totalAssetsTwd) * 100 : 0;

      const months = {};
      for (let m = 1; m <= 12; m++) {
        const ym = `${year}-${String(m).padStart(2, '0')}`;
        const mIdx = monthIdxMap.get(ym);
        if (mIdx === undefined) {
          months[m] = null;
          continue;
        }
        const cellSnap = monthlyEnds[mIdx];
        const prevEnd = mIdx > 0 ? monthlyEnds[mIdx - 1] : sorted[0];
        const pctChange =
          prevEnd && prevEnd.totalAssetsTwd > 0
            ? ((cellSnap.totalAssetsTwd - prevEnd.totalAssetsTwd) / prevEnd.totalAssetsTwd) * 100
            : 0;
        months[m] = {
          date: cellSnap.date,
          totalAssetsTwd: cellSnap.totalAssetsTwd,
          pctChange,
        };
      }

      return {
        year,
        months,
        baseAssetsTwd: baseSnap.totalAssetsTwd,
        endAssetsTwd: endSnap.totalAssetsTwd,
        netChangeTwd,
        netChangePct,
        endCashPct,
      };
    });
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
    const totalDays = 450; // ~15 months spanning prior year + current year
    const startMs = Date.parse(`${today}T00:00:00Z`) - totalDays * 86400 * 1000;
    const endMs = Date.parse(`${today}T00:00:00Z`);

    let step = 0;
    for (let ms = startMs; ms <= endMs; ms += 86400 * 1000) {
      const dt = new Date(ms);
      const day = dt.getUTCDay();
      const ds = dt.toISOString().slice(0, 10);
      if ((day === 0 || day === 6) && ds !== today) continue;

      const progress = (ms - startMs) / Math.max(1, endMs - startMs);
      const wave = Math.sin(step * 0.16) * 0.018 + Math.cos(step * 0.045) * 0.025;
      const stockFactor = ds === today ? 1 : 0.72 + progress * 0.28 + wave;
      const cashFactor = ds === today ? 1 : 0.85 + progress * 0.15 + Math.sin(step * 0.08) * 0.01;
      const costFactor = ds === today ? 1 : 0.78 + progress * 0.22;

      const stockTwd = Math.round((baseEval.totalStockTwd || 0) * stockFactor);
      const cashTwd = Math.round((baseEval.totalCashTwd || 0) * cashFactor);
      const totalAssetsTwd = stockTwd + cashTwd;
      const costBasisTwd = Math.round((baseEval.totalCostBasisTwd || 0) * costFactor);
      const unrealizedPlTwd = stockTwd - costBasisTwd;

      const rawHoldingAllocs = (baseEval.holdings || []).map((row, hIdx) => {
        const hWave = ds === today ? 1 : 1 + Math.sin(step * 0.03 + hIdx * 1.4) * 0.06;
        return {
          key: `holding:${row.instrument.market}:${row.instrument.symbol}`,
          label: row.instrument.name || row.instrument.symbol,
          kind: 'holding',
          rawVal: (row.currentValueTwd || 0) * hWave,
        };
      });
      const rawSum = rawHoldingAllocs.reduce((s, a) => s + a.rawVal, 0) || 1;
      const allocations = rawHoldingAllocs.map((a) => {
        const valueTwd = Math.round((a.rawVal / rawSum) * stockTwd);
        return {
          key: a.key,
          label: a.label,
          kind: 'holding',
          valueTwd,
          weightPct: totalAssetsTwd > 0 ? (valueTwd / totalAssetsTwd) * 100 : 0,
        };
      });
      if (cashTwd > 0) {
        allocations.push({
          key: 'cash:all',
          label: '現金',
          kind: 'cash',
          valueTwd: cashTwd,
          weightPct: totalAssetsTwd > 0 ? (cashTwd / totalAssetsTwd) * 100 : 0,
        });
      }

      const snap = {
        date: ds,
        totalAssetsTwd,
        allocations,
        totalStockTwd: stockTwd,
        totalCashTwd: cashTwd,
        totalCostBasisTwd: costBasisTwd,
        unrealizedPlTwd,
        fxRates: { ...snapshot.fx.rates },
      };
      if (ds === today) snap.note = '示範即時快照';
      history.push(snap);
      step += 1;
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
    createManualSnapshot,
    deleteDailySnapshot,
    filterHistoryByRange,
    aggregateHistory,
    computeAnnualMatrix,
    createDemoData,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.PortfolioEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
