# market-terminal / 跨資產決策終端

零依賴 Python 標準函式庫核心搭配 TradingView Lightweight Charts，整合多模型 AI 價格預測、K 線結構分析、多市場獨立記帳與全球總經監控的本地金融決策終端。

![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![Zero-Dep Core](https://img.shields.io/badge/Core-Zero%20Dependencies-0F766E)
![4-Model AI Engine](https://img.shields.io/badge/AI%20Engine-4%20Models%20(QuantGlass)-7C3AED)
![TW/US/JP Multi-Market](https://img.shields.io/badge/Markets-TW%20%7C%20TWO%20%7C%20US%20%7C%20JP-1D4ED8)
![MIT License](https://img.shields.io/badge/License-MIT-green)

---

## 核心特色

1. **預測模組 × K 棒同圖整合**
   - **QuantGlass 4 模型 SSE 串流**：透過本地 Gateway (`:8000`) 並行串流 K 棒基礎模型（`kronos-small`、`darts-conformal`）與總經／表格模型（`neuralforecast-nhits`、`autogluon-tabular`），支援 `10D / 20D / 30D / 60D / 90D` 預測天期並直接疊加於日／週／月 K 線右側。
   - **本地蒙地卡羅備援**：AI 引擎未啟動或手動切換 `MC` 時，於瀏覽器端依 `HV20` / `HV60` 波動率執行幾何布朗運動（GBM，`500 / 1000 / 2000` 條路徑）模擬，輸出 `q10–q90` 分位數扇形區間與終值直方圖。
   - **開倉價斐波那契參考**：結合 1 年起漲低點（Fib `0.0`）與分析師目標價／自訂目標價（Fib `1.0`），計算多層級斐波那契回撤與延伸網格並標記於主圖。

2. **多市場獨立記帳與艙位管理**
   - **跨市場計價**：原生支援 `TW`（TWD）、`TWO`（TWD）、`US`（USD）、`JP`（JPY，預設最小交易單位 `100` 股），自動抓取即期匯率與收盤報價並統一換算為 TWD 總資產與未實現損益。
   - **目標權重與再平衡試算**：設定各標的與現金目標權重、偏離警示閾值，依市場最小交易股數計算整股買賣建議與金額缺口。
   - **每日淨值快照**：自動記錄每日總資產與各標的／現金權重變化至 `portfolio_ledger.json`，支援歷史淨值走勢與配置比較。

3. **跨資產與總經監控**
   - **即時總經儀表板**：整合 CNN 恐懼與貪婪指數、Fed 鷹鴿指數（ocmacro）、美國財政部 10Y-2Y 利差、USD/TWD 匯率與 OpenRouter 全球週 Token 用量，支援點擊展開歷史深度檢視。
   - **雙欄 K 線與結構指標**：日K 搭配週K／月K 同步聯動，內建 MA、VMA、Bollinger Bands、VWAP、MACD、RSI，以及 LIQ（流動性掃單）、SR/VP（籌碼分佈與動態支撐壓力）、SMV（異常量能）、PE 估值反推與台／美股融資餘額。

---

## 快速開始（下載即開）

### Mode A：0 依賴即開（純終端 + 本地 MC 模擬）

僅需 **Python 3.10+**，不需安裝任何第三方套件即可啟動完整終端與蒙地卡羅預測：

```bash
git clone https://github.com/ricky5932TW/market-terminal.git
cd market-terminal
```

- **Windows**：雙擊或執行 `start.bat`（內部呼叫 `scripts/start_platform.ps1`）
- **macOS / Linux**：
  ```bash
  chmod +x start.sh
  ./start.sh
  ```
- **跨平台手動啟動**：
  ```bash
  python server.py --port 4173
  ```

啟動後瀏覽器將開啟 `http://localhost:4173`。

### Mode B：可選啟用 4 模型 AI 預測引擎（QuantGlass）

若需啟用 `kronos-small`、`darts-conformal`、`neuralforecast-nhits`、`autogluon-tabular` 串流預測，請先建立 4 組獨立虛擬環境（建議安裝 `uv`，若無 `uv` 將自動回退至 `python -m venv` + `pip`）：

- **Windows (PowerShell)**：
  ```powershell
  .\forecast_engine\scripts\setup_models.ps1
  # 若無 NVIDIA GPU 可加掛 CPU 模式：
  # .\forecast_engine\scripts\setup_models.ps1 -CpuOnly
  ```
  安裝完成後，執行 `start_models.bat`（或 `scripts/start_models.ps1`）同時啟動 4 個模型 Worker（`:8002`、`:8004`、`:8006`）、Gateway（`:8000`）與主終端（`:4173`）。

- **macOS / Linux**：
  ```bash
  chmod +x forecast_engine/scripts/setup_models.sh start_models.sh
  ./forecast_engine/scripts/setup_models.sh
  ./start_models.sh
  ```

---

## 基本用法

1. **查詢標的與自選股**：於頂部搜尋列輸入代碼（例如 `2330`、`NVDA`、`7203.T`、`^TWII`）並按 `GO`，或從左側自選股清單（範例見 `examples/watchlist.example.json`）點擊切換。
2. **切換技術指標與畫線**：於日K／週K／月K 上方工具列開關 `MA`、`BB`、`VWAP`、`開倉價`、`預測`、`MACD`、`RSI`、`LIQ`、`SR/VP`、`SMV`、`PE`、`融資`，並使用左側繪圖列進行趨勢線、水平線、區間框與量測尺標註。
3. **執行價格預測並上圖**：於右下預測面板選擇天期（`10D–90D`），點擊「執行」串流 QuantGlass 4 模型結果（離線時點擊 `MC` 切換本地 GBM 模擬），再開啟「上圖」即可於 K 線右側檢視分位數扇形區間。
4. **管理多市場投資組合**：點擊左側欄「獨立記帳 / 投資組合」切換至記帳工作區（資料結構範例見 `examples/portfolio_ledger.example.json`），新增 `TW / TWO / US / JP` 持股與現金餘額、更新報價並檢視再平衡建議。

---

## 詳細文件

| 文件 | 說明 |
| :--- | :--- |
| [預測引擎與開倉模型](docs/forecast-engine.md) | QuantGlass Gateway / Worker 架構、4 模型規格、SSE 串流協議、本地 GBM 蒙地卡羅與斐波那契開倉邏輯 |
| [多市場獨立記帳與再平衡](docs/portfolio-management.md) | 帳本 Schema、跨市場幣別換算、目標權重偏離度、整股再平衡演算法與每日淨值快照 |
| [圖表系統與技術指標](docs/charting-and-indicators.md) | Lightweight Charts 雙欄聯動、內建指標與 Pine 風格疊加層（LIQ / SR/VP / SMV / PE / 融資）、繪圖工具與配色 |
| [資料來源與 HTTP API 規格](docs/data-sources-and-api.md) | Yahoo Finance / TWSE / TPEX / FinMind / FINRA / 財政部等資料管線、TTL 快取與完整 REST / SSE API 參考 |
| [系統架構與部署指南](docs/architecture.md) | 零依賴後端、子程序生命週期、環境變數優先順序、啟動腳本與目錄結構 |

---

> **免責聲明**：本專案僅供市場研究、技術驗證與個人記帳用途，所有預測模型輸出與指標訊號均不構成任何投資建議。

採用 [MIT License](LICENSE) 授權。
