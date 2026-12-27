# 專案交接｜連環新接龍 (`spider-solitaire`)

## 目標與使用情境
- 撲克牌類家族第 11 款作品「連環新接龍 (`spider-solitaire`)」：完整雙副 104 張牌 10 列規則核心（左 4×6＋右 6×5＝54、5×10＝50 發牌堆）、同花連續降序整疊拖曳與單擊智慧移動、自動收套 K→A（8 套通關）、標準空欄禁發（含 `<10` 張例外）＋寬鬆發牌開關、無限 `↶ 悔棋 │ ↷ 前進`、公平 Lv.1–Lv.6 提示與代打（「◎ 評估」）、1/2/4 花色變體與標準／純步數計分全鏈路同步、每日挑戰與編號局 QR 競速、10 題經典殘局、`SPIDER-RECORD v1` 匯出入。
- 桌機 `1280×800` 單頁雙欄、手機 `390×844` 滿版 10 列（每列 `36px`，`0px` 水平溢出）搭底部 3 輕分頁。

## 使用者已確認的偏好、專案例外及原因
- **單人紙牌專案例外（沿用 `solitaire` / `freecell` 核准範式）**：免除多人 AI 補位、同機防偷窺遮罩、線上 WebRTC P2P 與 Mental Poker SRA 加密；改以固定種子編號局＋每日挑戰連結與 QR 分享競速落實社交互動。
- 使用者授權本次全自動完成實作、6 道驗收、本機 Git 提交，並嘗試一次 `gh repo create peterkuo/spider-solitaire` 推送與開啟 GitHub Pages（若遇 HTTP 403 secondary rate limit 則不重試、留下一鍵補發布指令）。
- 筆名 `by TaiOne`（R042 純文字不可點擊），問號底部外連 `https://peterkuo.github.io/webApps/`，MIT 授權（2026 TaiOne）。

## 檔案分工、資料保存、版本與快取機制
- 核心與介面：`spider-core.js`（104 張雙副牌引擎、10 題庫、`SPIDER-RECORD v1`）、`spider-ai.js`（公平視野隔離 Lv.1–Lv.6 與 `◎ 評估`）、`poker-cards.js`（共用純 SVG 牌面＋選用 `spiderStrip` / `locked`）、`qr.js`（共用純 JS QR 編碼）、`app.js`（UI／Pointer 拖曳／自適應列間距）、`locales.js`（18 語系）、`style.css`（四款護眼桌布＋響應式 10 列）、`index.html`。
- **工具與快取**：`sw.js`、`site.js`（GoatCounter 僅正式站 `/spider-solitaire/` 匿名單次計數）、`download.js`（`Ctrl+S`/`⌘S`）、`versions.js`、`offline.html`（`node tools/offline.mjs`）、`version.js`（`v002`）。
- 本機儲存鍵（`schemaVersion: 1`、`try/catch` 安全包裝）：`spider-solitaire:v1:prefs`、`spider-solitaire:v1:stats`（依 `s1` / `s2` / `s4` 分離）、`spider-solitaire:v1:game`。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/prepare-preview.mjs` 自動重建 `offline.html`；已通過 `tools/verify.mjs` 16/16 與 Headless Edge `file://` 開啟實測（54 張 SVG 牌面完整渲染、保留 R042 `moreAppsLink` 單一白名單外連）。
- 100% 原創／沿用家族共用 MIT 模組，PNG 圖示（180/192/512）由 `tools/gen-icons.mjs` 程式繪製，零外部圖片／字型／CDN。

## 本次更新的通用偏好與範本同步狀態
- 查核日期：2026-12-25。已完整閱讀 `C:\projects\AGENTS.md`、`webApp/AGENTS.md`、`webapp-kit/{AGENTS,START,design,publishing,languages,legal}.md`、`POKER-GAME-SPEC.md` 與 `KNOWLEDGE-POKER.md`。
- 本案為獨立首版實作，完全對齊 R030 / R034 / R037 / R042 / R053 與撲克憲法全部適用條款。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- **Local 測試清單（`webapp-kit/catalog.local`）**：已執行 `node tools/catalog.mjs --add spider-solitaire "Spider Solitaire Classic"`（exit 0）。
- **GitHub 公開目錄（`webApps`）**：**尚未自動同步**（本機連線 `peterkuo.github.io:443` 逾時，待可連線確認正式站 HTTP 200 後再執行 `node tools/publish-app.mjs spider-solitaire --sync` 與 `node tools/catalog.mjs --refresh`）。

## 本機預覽、測試、建置及發布指令
```powershell
cd C:\projects\webApp\spider-solitaire
node tools/prepare-preview.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs
node tools/test-mutation.mjs
node tools/test-record-share.mjs
node tools/state-test.mjs
node --test tools/verify.mjs
node tools/test-e2e-edge.mjs
node tools/preview.mjs 4173
```

## 一鍵補發布指令（若建倉遇 HTTP 403 rate limit 時於冷卻後執行）
```powershell
cd C:\projects\webApp\spider-solitaire
gh repo create peterkuo/spider-solitaire --public --source=. --remote=origin --description "Classic 104-card Spider Solitaire with 1/2/4 suits, same-suit run drag, unlimited undo/forward, fair Lv.1–6 hints, daily QR races, 10 puzzles, 18 languages, and offline HTML."
git push -u origin main
gh api --method POST repos/peterkuo/spider-solitaire/pages -f "source[branch]=main" -f "source[path]=/"
gh repo edit peterkuo/spider-solitaire --homepage "https://peterkuo.github.io/spider-solitaire/"
cd C:\projects\webApp\webapp-kit
node tools/catalog.mjs --add spider-solitaire "Spider Solitaire Classic"
node tools/publish-app.mjs spider-solitaire --sync
node tools/catalog.mjs --refresh
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 儲存庫：`https://github.com/peterkuo/spider-solitaire`（**已建立，公開 Repo**）
- 分支與 Pages 來源：`main` 根目錄 (`/`)，`https_enforced: true`
- 正式網址：`https://peterkuo.github.io/spider-solitaire/`
- 首次發布提交：`ea3ea23e06a0901117bf8bebec5a0d627791e819`（`origin/main` 已比對一致）
- Pages 建置狀態：`gh api repos/peterkuo/spider-solitaire/pages/builds/latest` 回報 **`"status": "built"`**（`2026-12-25T05:59:23Z`）。
- **待確認**：本機網路直連 `peterkuo.github.io:443` 逾時（curl/fetch timeout），尚待手機或可連線環境實測正式站首頁、`version.js`、GoatCounter 與同步公開目錄 `webApps`。

## 統計、搜尋驗證及索引狀態
- GoatCounter 端點 `https://taione.goatcounter.com/count`（路徑 `/spider-solitaire/`，僅正式站單次匿名請求，已於 `verify.mjs` 模擬驗證）。
- Google Search Console：尚未設定。

## 已測項目與結果、實機待測項目
- 詳見 [AUDIT_REPORT.md](../AUDIT_REPORT.md)：
  - Gate 1 差分測試：**PASS**（60 局、13,930 狀態、13,925 步）
  - Gate 2 屬性不變量與 AI 視野隔離：**PASS**（10/10 殘局、200 局 104 張守恆＋悔棋／前進、AI L1–L6 零洩漏）
  - Gate 3 L1–L6 校準：**PASS**（`0.33 → 3.47 → 4.73 → 5.83 → 6.10 → 6.33`，0 非法步，L6 P95=`9.0ms`）
  - Gate 4 定向突變測試：**PASS**（`12/12 = 100% KILLED`）
  - Gate 5 分享／變體／牌譜／QR：**PASS**（12 組規則往返、10 題 QR SVG、336 天每日唯一、6 項竄改拒收）
  - Gate 6 Kit Verify (`16/16`) + Headless Edge CDP 雙視窗 E2E：**PASS**（`1280×800` `0px`、`390×844` `0px` / 10 列 `36px` / 3 分頁、QR `184×184`、`pz07`/`pz10`/離線 `file://` OK、0 error）
- **單檔離線版 (`offline.html`)**：`node tools/offline.mjs` 已隨 2026-12-26 穩定性修復重建；`tools/verify.mjs` 16/16 與 `stability-lint` 0 error / 0 warn 通過。
- **7 點式靜態審查＋1,000 局無頭壓測（2026-12-26）**：
  - 壓測腳本：[tools/state-test.mjs](../tools/state-test.mjs)（`import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs'`），執行 `node tools/state-test.mjs` 輸出 `PASS: [spider-solitaire] 1000 games, 0 errors`（涵蓋 10% 重複 `reqId` 冪等、10% 舊 `seq` 亂序丟棄、5% 重連 `controllerEpoch` 切換、每 5 步 JSON 序列化往返與 `AI.visibleStateOf` 資訊隔離、104 張／花色守恆、Undo/Forward 與 `SPIDER-RECORD v1` 往返、每 100 局記憶體穩定）。
  - 本次最小局部 Diff 修復 8 項問題：`spider-core.js`（`isMovableRun`/`canDropOn` 整數邊界防護、`parseRecord` `moves` 模式殘局分數歸零、`applyMoveInPlace` 空指令 `reason: 'unknownMove'`）、`spider-ai.js`（`visibleStateOf` 優先讀 `stockCount`）、`app.js`（成對 `countedPlay`/`countedWin` 防重玩與匯入使勝率破 100%、`tryLoadFromHash` 與 `tryRestoreSavedGame` 於初始化／重放前同步套用殘局變體規則與分數、`ioImportBtn` 清空舊局暫存與重算評估、集中式 `cancelDrag()`/`cleanup()` 與損毀 `localStorage` 欄位淨化）。
  - 既有套件全數重跑通過：differential 60 局、properties 10 殘局＋200 局、mutation 12/12、record-share 12 組合、`verify.mjs` 16/16、`stability-lint` 0 error / 0 warn。
  - `[KNOWN_BUGS_CANDIDATE]` [殘局／題庫變體規則套用時機錯位] 載入殘局或匯入牌譜後才覆寫 `state.rules`（或讀檔還原題庫忽略 `saved.rules` 變體開關），會導致 `initialSnapshot`、起始分數與存檔脫鉤並在重整時重放失敗 -> 變體開關與對應起始分數必須在 `initRoundFromState`／存檔重放與 `parseRecord` 推演開始前完成套用。
- **依 `docs/REVIEW.md` Top 3 與關鍵 Bug 修繕（2026-12-26，升版 `v002`）**：
  - 手機與桌機工具列重整：桌機（`>= 960px`）隱藏與右側欄重複的 `.table-bottom-bar` 釋放牌列高度；手機（`<= 959px`）底欄改為 `↶ 悔棋`、`提示`、`發 10 張`、`☰ 模式`（44px 觸控熱區），並於 `#modeDialog` 補上「殘局題庫」直達鍵與維持「今日挑戰」入口；頂欄 `.icon-btn` 與 `#language` 手機均達 44px 熱區。
  - 頂欄與設定去重複：將 `#levelSelect`（Lv.1–Lv.6）自 `.topbar` 移入 `.panel-eval` 標題列旁；移除 `#modeDialog` 重複的 `Appearance` 區塊（統一由 `?` 說明設定控制）；`#newRoundBtn` 加入進行中牌局（`moves > 0 && !won`）3.5 秒二次點擊防誤觸（Top Layer Toast 提示）。
  - 實作邊界修復與分享升級：`played` 改為首步移動才計次（零步換牌不扣勝率、重玩同局不重複計勝率）；`#ioImportBtn` 匯入牌譜重設 `elapsedSec = 0` 並重啟計時器；`.scard` 補齊鍵盤 `Enter`/`Space` 智慧移牌與選取；通關後 `openShareDialog` 帶入步數／分數／時間挑戰文案（同步更新 `locales.js` 18 語系）。
  - 驗證結果：`node tools/prepare-preview.mjs` 重建 `v002` + `offline.html`、`verify.mjs` 16/16 PASS、`state-test.mjs` 1,000 games PASS、`test-record-share.mjs` PASS、`stability-lint` 0 error / 0 warn、`test-e2e-edge.mjs` PASS（桌機/手機 0px 溢出、離線 54 張 SVG 正常）、`stability-smoke` 5/5 gates PASS。
- **依最新 `POKER-GAME-SPEC.md` 版面與互動規範對齊（2026-12-27，沿用 `v002`）**：
  - **桌機 `>= 960px` 左側 100% 全滿屏大牌桌**：以 CSS Grid ＋ `.workspace { display: contents }` 將 `.topbar` 收進右側欄（`308px–344px`）最上方，左側牌桌從頂到底滿屏（`1280×800` 實測 `tableTop=10px`、`tableHeight=782px`、`side=344px`、`0px` 溢出），同步適度放大桌機 8 個收套槽與發牌堆尺寸。
  - **玩家家別方位**：單人紙牌略過。
  - **疊牌與空槽零遮擋（Pointer-Events Isolation）**：`.completed-row`、`.c-slot`、`.spider-col` 一律設 `pointer-events: none; z-index: 0`，僅 `.scard` 設 `pointer-events: auto`；`app.js` 新增 `findColAtPoint()` 確保拖曳或點擊空欄放置牌列不受影響。
  - **消滅偽按鈕 ＋ 結算彈窗 `×` 關閉鍵**：`#evalStatusTag` 由 `<span>` 改為可點擊切換 `<button>`（同步 `aria-pressed` 與切換 `toggleEval`）；`#roundResult` 補齊右上低調 `×` 關閉鍵（`#resultDismissBtn`，支援 RTL，關閉後保留通關殘局畫面、悔棋或重玩後自動重置）。
  - **驗證結果**：`node tools/offline.mjs` 重建 `offline.html`、`node --test tools/verify.mjs` **16/16 PASS**、`stability-lint.mjs` **0 error / 0 warn**、`node tools/test-e2e-edge.mjs` **PASS**（桌機 `1280×800` `0px`、`tableTop=10px/782px`、`side=344px`、手機 `390×844` `0px`/`10cols=36px`、`hitTest/isolation=OK`、`evalPillToggle=OK`、`resultDismiss=OK`、`fr=0px`、離線 `file://` 54 張 SVG 正常、`0` error）。
- **待實機驗收**：iOS Safari / Android Chrome 真機觸控拖曳手感、手機 10 列實際可讀性、主畫面安裝與更新隔離。

## 已知限制與下一步
- 本機無歷史發布版，因此 `history/index.json` 為 `[]`（符合 R009 首發規則）。
- `locales.js` 的 15 個非中英文語系已完成核心介面與更新說明本地化，長段落玩法說明採英文清晰備援（日後 `v002` 可逐語系潤飾）。

## Wave 2 撲克規範收官對齊（`v004`｜2026-12-27）
- **註記**：純單人接龍，依指示不加 P2P 連線大廳或多人側欄。
- **對齊項目**：`R163` 綠絨桌校準護眼配色（6 色票＋自訂 `<input type="color">`＋深色 token 化＋`localStorage` 持久化）、`R095`（移除 `t()` 原始 key fallback）、`R100`（語系移入 `#helpDialog`）、`R105`/`R154`/`R168`（`#helpDialog` 置首），重建 `offline.html`。
- **驗證結果**：`verify.mjs` 16/16、`test-differential`、`test-properties`、`test-record-share`、`test-e2e-edge`（含 R115 `setDownloadBehavior: deny`、R100/R163/R168 斷言）、`stability-lint` **0 error / 0 warn**、`stability-smoke` **8/8**（疊牌 `.scard` 預期重疊 warn 60 筆）全數通過。
