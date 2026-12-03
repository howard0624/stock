# 多市場獨立記帳與再平衡

[← 返回文件首頁](index.md)

獨立記帳模組由前端計算引擎（`site/public/portfolio-engine.js`）、工作區介面（`site/public/portfolio-ui.js`）與後端帳本 API（`server.py`）組成，資料獨立儲存於專案根目錄 `portfolio_ledger.json`（格式範例見 `examples/portfolio_ledger.example.json`），不與瀏覽器主圖工作區狀態混用。

---

## 1. 支援市場與計價規則

| 市場代碼 | 交易所 / 範圍 | 計價幣別 | Yahoo 代碼轉換 | 預設最小交易單位 (`marketMinimumShares`) |
| :---: | :--- | :---: | :--- | :---: |
| `TW` | 台灣上市 | `TWD` | `<SYMBOL>.TW` | `1` 股 |
| `TWO` | 台灣上櫃 | `TWD` | `<SYMBOL>.TWO` | `1` 股 |
| `US` | 美國市場 | `USD` | `<SYMBOL>` | `1` 股 |
| `JP` | 日本市場 | `JPY` | `<SYMBOL>.T` | `100` 股 |

- **現金帳戶**：支援 `TWD`、`USD`、`JPY` 三幣別獨立餘額與 `targetCashWeightPct`（現金目標權重）。
- **標的自動識別**：新增持股時透過 `GET /api/portfolio/resolve?symbol=<SYM>&market=<AUTO|TW|TWO|US|JP>` 自動解析市場別、Yahoo 代碼與最新參考價。
- **手動覆寫報價**：每筆持股可選填 `manualPriceOverride`（含 `price` 與 `asOf` ISO 日期），用於停牌或特殊資產估值；超過 1 日未更新的報價將以 `isQuoteStale()` 標記警示（基準時區 `Asia/Taipei`）。

---

## 2. 帳本資料結構 (`portfolio_ledger.json`)

首次啟動若檔案不存在，`server.py` 自動回傳預設空帳本：

```json
{
  "version": 1,
  "updatedAt": null,
  "portfolio": {
    "holdings": [],
    "cash": { "TWD": 0, "USD": 0, "JPY": 0 },
    "targetCashWeightPct": 0
  },
  "history": [],
  "quoteCache": { "quotes": [], "fx": null, "fetchedAt": null },
  "settings": {
    "gapThresholdPct": 5,
    "marketMinimumShares": { "TW": 1, "TWO": 1, "US": 1, "JP": 100 }
  }
}
```

### 持股欄位 (`holdings[]`)

| 欄位 | 型別 | 說明 |
| :--- | :--- | :--- |
| `id` | `string` | 唯一識別碼 |
| `market` | `string` | `TW` / `TWO` / `US` / `JP` |
| `symbol` | `string` | 標的代碼（大寫正規化） |
| `name` | `string` | 顯示名稱 |
| `averageCost` | `number` | 原幣別平均成本 |
| `quantity` | `number` | 持有股數 |
| `targetWeightPct` | `number` | 目標配置權重（%） |
| `targetPrice` | `number \| null` | 選填目標價（用於計算距目標價空間） |
| `manualPriceOverride` | `object \| null` | 手動報價覆寫 `{ price, asOf }` |

---

## 3. 估值、匯率換算與再平衡演算法

### 3.1 TWD 基準估值 (`evaluatePortfolio`)

1. 透過 `POST /api/portfolio/quotes` 批次取得持股最新原幣收盤／即時價格與 `USD/TWD`、`JPY/TWD` 即期匯率，並以 `mergeMarketSnapshot()` 合併保留既有有效報價。
2. 計算各持股現值與損益：
   - $\text{原幣現值} = \text{quantity} \times \text{price}$
   - $\text{TWD 現值} = \text{原幣現值} \times \text{fxRate}$
   - $\text{TWD 未實現損益} = (\text{原幣現值} - \text{quantity} \times \text{averageCost}) \times \text{fxRate}$
3. 彙總 `totalStockTwd`、`totalCashTwd`、`totalAssetsTwd`，並計算每檔持股與現金的實際權重（%）。

### 3.2 偏離度與整股再平衡 (`recommendWholeShareTrade`)

- **相對偏離度**（`relativeAllocationGap`）：
  $$\text{gapPct} = \begin{cases} \frac{\text{currentPct} - \text{targetPct}}{\text{targetPct}} \times 100, & \text{targetPct} > 0 \\ 0 \text{ 或 } \infty, & \text{targetPct} = 0 \end{cases}$$
- **整股交易股數**：依原幣金額差異 `differenceNative` 除以市價 `quotePrice` 後，向下取整至市場最小交易單位 `minimumShares` 的整數倍：
  $$\text{shares} = \left\lfloor \frac{\lfloor |\text{differenceNative}| / \text{quotePrice} \rfloor}{\text{minimumShares}} \right\rfloor \times \text{minimumShares}$$
- **警示分級**（`rebalanceAlertLevel`）：
  - `none`：$|\text{gapPct}| < \text{gapThresholdPct}$（預設 `5%`）
  - `actionable`：超過閾值且建議股數 $\ge \text{minimumShares}$（或為現金項目）
  - `caution`：超過閾值但金額不足以買賣 1 個最小交易單位

---

## 4. 雙分頁決策工作台與每日淨值快照 (`history[]`)

記帳工作區頂部提供 **`總覽 Overview`**（5 格 KPI、現金帳戶、持股明細與配置比較／再平衡雷達）與 **`快照與年度 Snapshots · 時光機`** 雙分頁：

### 4.1 每日快照資料模型

每次估值完整（所有持股均有報價且所需匯率齊全）時，前端呼叫 `buildDailySnapshot()` 依台北時間日期（`YYYY-MM-DD`）產生當日快照並透過 `upsertDailySnapshot()` 寫入 `history[]`：

- `date`：ISO 日期字串（同日重複更新採覆寫）
- `totalAssetsTwd`：當日總資產（TWD）
- `allocations[]`：各持股（`kind: "holding"`）與各幣別現金（`kind: "cash"`）的 `valueTwd` 與 `weightPct`
- 選填擴充欄位（向下相容既有 3 欄位資料，並由 `server.py` `_sanitize_portfolio_history()` 驗證持久化）：`totalStockTwd`、`totalCashTwd`、`totalCostBasisTwd`、`unrealizedPlTwd`、`fxRates`、`note`（上限 240 字元）

### 4.2 快照走勢圖、時光機與跨年度熱力矩陣

- **資產快照歷史走勢圖**：以個股分色堆疊區域呈現資產組成，支援 `日 (1d) / 週 (1wk) / 月 (1mo)` 粒度聚合與 `1M / 3M / 6M / YTD / 1Y / ALL` 區間篩選，並以黃色虛線標示時光機游標。
- **時光機回放與 `A → B` 雙期比較**：透過時間軸滑桿或快速跳轉（`去年底` / `YTD 起點` / `LIVE 最新`）檢視任意歷史快照 KPI 與雙圓餅配置，亦可 **`釘選基準日 A`** 計算兩個時間點的資產、現金與各標的權重差額。
- **跨年度月變化熱力矩陣**：單表彙整各年度 `1月~12月` 月度總資產變化率熱力格及 `期初 / 期末 / 年變化 / 現金比`（採純總資產變化口徑），點擊任一月份格立即定位時光機至該月底快照。
- **手動補登與刪除**：支援透過 **`+ 手動補登快照`** 表單補寫歷史日期的股票／現金／成本／備註（`createManualSnapshot`），並可於下方分頁紀錄表執行定位、設為基準 A 或刪除（`deleteDailySnapshot`）。

前端同時於 `localStorage` 保留本地備份，並透過 `POST /api/portfolio` 同步持久化至 `portfolio_ledger.json`。
