# Changelog

本檔案記錄 `market-terminal` 各版本的重要更新；完整文件站版本請參閱 [docs/changelog.md](docs/changelog.md)。

---

## [2026-12-03]

### Added
- **價格每 10 分鐘自動整理**：於 `site/public/app.js` 與 `site/public/portfolio-ui.js` 新增 10 分鐘定時刷新，同步更新跨資產報價條、總經指標、自選股、當前標的日／週 K 線（保留縮放視角與畫線）及投資組合持股報價。
- **Read the Docs 文件站與常見問題**：新增 `.readthedocs.yaml`、`mkdocs.yml`、`docs/requirements.txt`、`docs/index.md`、`docs/faq.md`（包含資料來源、更新頻率、4 模型與 MC 輸入／輸出／GitHub Source、以及 `MU` / `SNDK` 價格與拆股說明）與 `docs/changelog.md`。
- **關閉自動啟動選項**：`server.py` 新增 `--no-models` 參數，與 `start_platform.ps1 -NoModels`、`start.sh --no-models` 一致。

### Changed
- **預測引擎自動啟動與自動串流**：`server.py` 啟動與前端開啟頁面時自動喚起 QuantGlass 4 模型服務，就緒後自動對當前標的串流預測；修正虛擬環境路徑解析優先順序（內嵌 `forecast_engine/` 優先，未安裝時自動回退至 `../price_prediction`）。
- **文件同步**：更新 `README.md` 與 `docs/data-sources-and-api.md`。

### Fixed
- **美債 10Y-2Y 利差讀取失敗**：將停用的美國財政部舊 CSV URL（HTTP 404）更換為現行官方 `par-yield-curve-rates-{year}.csv` 與 `current-month.csv` 端點，並保留 `Yahoo ^TNX/2YY=F` 備援。

---

## [2026-12-02]

### Added
- 公開版初始發布（`b15d5cb`、`5fa853e`）：零依賴 `server.py`、Lightweight Charts 雙欄看盤終端、QuantGlass 4 模型 SSE 預測與本地 GBM 蒙地卡羅備援、四市場獨立記帳與再平衡、跨平台一鍵啟動腳本（Windows / macOS / Linux）與實機畫面／導覽影片。
