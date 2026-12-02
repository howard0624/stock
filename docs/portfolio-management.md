# 多市場獨立記帳與再平衡

[← 返回首頁](../README.md)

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

## 4. 每日淨值快照 (`history[]`)

每次估值完整（所有持股均有報價且所需匯率齊全）時，前端呼叫 `buildDailySnapshot()` 依台北時間日期（`YYYY-MM-DD`）產生當日快照並透過 `upsertDailySnapshot()` 寫入 `history[]`：

- `date`：ISO 日期字串（同日重複更新採覆寫）
- `totalAssetsTwd`：當日總資產（TWD）
- `allocations[]`：各持股（`kind: "holding"`）與各幣別現金（`kind: "cash"`）的 `valueTwd` 與 `weightPct`

前端同時於 `localStorage` 保留本地備份，並透過 `POST /api/portfolio` 同步持久化至 `portfolio_ledger.json`。
