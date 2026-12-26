# 產品評審團審查意見：`spider-solitaire`

> 修繕進度：已於 v002 完成 Top 3 與關鍵 Bug 修繕
> 審閱日期：2026-12-26｜審閱模式：多觀點產品評審團（唯讀審閱，未修改任何程式碼）
> 綜合評分：**78 / 100**（🟡 75-89 堪用待打磨）｜美學 84 · 介面合理性 72 · 極簡 70 · 傳播 78 · 護城河 85
> 一句總評：核心 104 張引擎與 `spiderStrip` 窄列牌面達精品水準，但手機主頁把換花色與殘局藏進分頁、`↺ New` 一觸毀局及重複控件讓體驗卡在最後一哩。

---

## 1. 一句總評與五維短評

- **總評：78 / 100（🟡 堪用待打磨）** — 雙副 104 張規則核心、`spiderStrip` 窄列牌面與零偷窺 Lv.1–Lv.6 引擎展現出精品級工程底氣，但手機主牌桌把「換花色／殘局／每日挑戰／評估」全藏進分頁背後，加上桌面重複按鈕與幾個計時／勝率小漏洞，讓「打開即爽玩」的體驗卡在最後一哩。

| 評審維度 | 分數 | 一句短評 |
| --- | --- | --- |
| 🎨 美學質感 | **84** | 無印紙感配色、純 SVG 牌面與 `spiderStrip` 鎖牌微灰區隔極佳，但手機頂部雙排工具列＋桌面重複按鈕拖累了牌桌呼吸感。 |
| 🖐️ 介面合理性 | **72** | 同花整疊拖曳與智慧單擊手感順暢，但手機主頁找不到 `☰ Mode` 與 `Puzzles`、`↺ New` 誤觸無防呆、鍵盤 Focus 按 Enter 無反應。 |
| ✂️ 極簡克制 | **70** | HTML 堆了 45 顆按鈕與 6 個下拉選單；桌面版同時出現兩組 `Undo` / `New` / `Deal 10`，且頂欄塞了單人紙牌不直覺的 `Lv.6` 下拉。 |
| 🚀 傳播潛力 | **78** | 具備 `#daily` / `#deal` / `#puzzle` 深連結、純 JS 184×184 QR 與 `SPIDER-RECORD v1`，可惜缺少「個人戰績帶入挑戰文案」的社交推力。 |
| 🛡️ 差異化護城河 | **85** | 嚴格 `uid` 守恆引擎、`<10` 張例外發牌、10 題守恆殘局與絕不偷看暗牌的 Beam Search 提示引擎，遠超一般免洗接龍網頁。 |

---

## 2. 七問直擊

### 2.1 賣點是什麼？
- **核心賣點**：為「受夠廣告與假洗牌、想在手機或電腦純粹打一場正統 104 張連環新接龍」的玩家，提供**零上傳、零劇透 AI 復盤（「◎ 評估」）、同副牌 QR 競速與 10 題精選殘局**的無印風純淨單人紙牌工具。
- **模糊或被稀釋處**：頂部放了 `Lv.1`–`Lv.6`（`#levelSelect`）卻沒有明確標示這是「提示 AI 等級」，初見者極易誤以為這是「牌局難度（1/2/4 花色）」；而真正的花色切換卻躲在深處，讓核心賣點「1/2/4 花色＋殘局練習」在首屏反而看不見。

### 2.2 功能有達到宣稱嗎？（功能核實）
核心棋規與演算法**高度達成宣稱**，但 UI 邊界與統計邏輯實際核對出 **4 個實作缺口**：
1. **勝率可突破 100%（`app.js` `replaySameDeal` / `initRoundFromState`）**：`replaySameDeal()` 傳入 `{ skipCount: true }` 跳過 `b.played += 1`，卻把 `countedWin` 重設為 `false`。實測只要重玩同一副已贏過或快贏的牌局並過關，`b.wins` 就會重複 `+1` 而 `b.played` 紋風不動，導致介面出現 `Win Rate: 200%` 的荒謬數字；此外開局尚未下任何一步（`moves === 0`）就已把 `b.played` 加 1，隨手換牌也會誤傷勝率。
2. **匯入牌譜時鐘未歸零（`app.js` `#ioImportBtn`）**：從 `#ioDialog` 貼上 `SPIDER-RECORD v1` 載入牌局後，重新賦值了 `state` 與 `histIndex`，卻**漏掉重設 `elapsedSec = 0` 與重啟計時器**，導致匯入後時間繼續沿用上一局的殘留秒數。
3. **重整頁面遺失殘局的規則變體（`app.js` `tryRestoreSavedGame`）**：Hash 載入（`tryLoadFromHash`）與牌譜匯入都會把 `allowEmptyDeal` 與 `scoring` 覆寫回 `puzzle` 狀態，但 `tryRestoreSavedGame()` 讀回 `saved.puzzleId` 時直接 `Core.loadPuzzle(saved.puzzleId)` 而沒有還原 `saved.rules.allowEmptyDeal` 與 `scoring`，重新整理瀏覽器後變體設定會默默跳回預設值。
4. **鍵盤 `Tab` 選牌無法移動（`app.js` `renderTableau` / `setupTableauPointerEvents`）**：每張可移動的 `.scard` 都是 `<button>` 且設了 `tabIndex = 0`，但所有走牌邏輯全部綁在 `pointerdown` / `pointerup`，沒有綁定 `click` 或 `keydown`（`Enter`/`Space`），桌面鍵盤流選到牌按 Enter 完全沒反應。

*(正面核實：`spider-core.js` 的 104 張雙副 `uid` 守恆、`canDeal` 空欄禁發與 `<10` 張例外、`undoDeltaInPlace` 翻牌與收套原子還原，以及 `spider-ai.js` `visibleStateOf` 完全剝除暗牌與未發牌堆的隔離邏輯，均紮實無作弊。)*

### 2.3 操作方式、任務流程與介面配置合理且最佳化了嗎？
- **端到端流程斷鏈（手機致命傷）**：
  - 手機（`<= 959px`）開啟首屏預設為 `Table` 分頁（`workspace[data-tab="table"]`），此時 `.pane-side` 被完全 `display: none`。這導致 **`☰ Mode`（切換 1/2/4 花色與輸入局號）、`◎ Eval` 開關、`↷ Forward`、`Daily`、`Puzzles`、`Save / Load` 在主牌桌全面消失**！
  - 想從預設 1 花色改玩 4 花色？手機玩家在牌桌找不到任何入口，必須先點底部 `Record` 分頁，才會看見躲在 `.side-toolbar` 裡的 `☰ Mode`。流程嚴重違反直覺。
- **桌面配置雙重打架**：
  - 桌機 `1280×800` 同時存在 `#tableUndoBtn` 與 `#undoBtn`（兩個 `↶ Undo`）、`#stockBtn` 與 `#tableDealBtn`（兩個 `Deal 10`）、`#tableNewBtn` 與 `#newRoundBtn`（兩個 `↺ New`）。視覺焦點分散，右側工具列與牌桌底欄功能高度重疊。
- **危險動作零防護 vs 低風險動作雙擊確認**：
  - `#resetStatsBtn`（清除統計）有 3.5 秒二次點擊防呆；反而是**會瞬間摧毀整副進行中牌局、清空所有悔棋歷史並扣除勝率的 `↺ New`（`#tableNewBtn`）**，緊貼在手機底欄高頻區 `Deal 10` 右側，**按一下就直接洗掉整局**，完全沒有確認或「需先點兩次／已走步才確認」防護。
- **觸控熱區與垂直密度**：
  - `.icon-btn`（`36×36px`）、`.felt-btn` 手機版（`38px`）、`.side-tab-btn`（`34px`）、`.mini-btn`（`28px`）皆未達 `44×44px` 拇指安全標準。
  - 手機頂部 `.topbar` 在 `< 959px` 會折成兩行，加上 `table-meta-bar`、`spider-top`、`table-bottom-bar`、`mobile-tabs`，整支手機上下擠了 **6 條橫向控制／資訊列**；當連環新接龍牌列疊到 16 張以上時，`computeColOffsets` 把每張明牌壓縮到只剩 `11px` 露邊，裁切掉原本精心設計的 `32.5%` 頂端大字條。

### 2.4 KISS 了嗎？最簡了嗎？
- **尚未達到 80/20 克制**（HTML 按鈕數高達 **45 顆**、`<select>` **6 個**）：
  1. **不該在頂欄的控件**：`#levelSelect`（`Lv.1`–`Lv.6`）是提示 AI 思考深度，僅在使用 `Hint` / `◎ Eval` 時有意義，放進 `.topbar` 不但浪費手機寶貴頂部空間，還讓玩家誤解難度設定；應移入 `Eval` 面板標題旁。
  2. **重複的按鈕組**：牌桌已有右上角實體疊牌 `#stockBtn`，底欄 `#tableDealBtn` 只是同義詞重複；桌機右側 `.side-toolbar` 的 `↶ Undo` / `↺ New` 與牌桌 `.table-bottom-bar` 完全重複。
  3. **雙重外觀設定與矛盾的「套用」邏輯**：`feltSelect` 與 `fourColorToggle` 同時存在於 `#modeDialog` 與 `#helpDialog`；而且在 `#modeDialog` 裡改桌布會即時生效、點 `Cancel` 卻不會還原，但改花色卻要按 `Apply & Deal` 才會重開牌局，心智模型不一致。
  4. **語言標籤**：首屏常見「`1-Suit · Standard`」「`Sets 0/8`」還算俐落，但 `#modeBadge`（`Deal #1`）與 `#ruleTag` 分別占了頂欄與牌桌左上角兩處空間，其實可合併為單一情境膠囊。

### 2.5 有更好的做法嗎？
1. **明確切分「桌機右側主控＋手機底欄直達」**：
   - 桌機版拿掉牌桌底部多餘的 `.table-bottom-bar`（因為右側 `.side-toolbar` 與牌桌右上 `#stockBtn` 早已涵蓋所有動作，且桌面牌列獲得更多垂直空間！）；
   - 手機版保留牌桌底欄並精簡為真正的高頻四鍵：`↶ 悔棋`、`💡 提示`、`☰ 模式`（把「1/2/4 花色＋每日＋殘局」合一入口）與右側高醒目度 `#stockBtn` 發牌，將危險的 `↺ 新局` 收進模式或要求「兩秒內再點一次確認」；這樣手機不用切去 `Record` 分頁就能一指換花色、開殘局、玩每日挑戰！
2. **頂欄瘦身成單行**：將 `#levelSelect` 移入 `Eval` 面板頂端；手機頂欄把「標題＋版號」與「語系＋分享＋？」整併，把多出來的 40px+ 高度還給 10 列牌桌。
3. **分享連結附上戰績挑戰**：在 `#shareDesc` 與已通關 `#roundResult` 分享時，於說明文字帶入「我在編號 #123 用 92 步、3:15 通關，來試同一副牌」，讓單人紙牌的固定種子分享從「純傳網址」升級為「非同步競速挑戰」。

---

## 3. 六大評審犀利點評

- **🎨 美學與視覺總監**：`poker-cards.js` 的 `spiderStrip` 左右並排角標加上 `locked` 淡灰底色是神來一筆，36px 寬的手機十列依然清晰；但手機頂欄折成兩行又在牌桌上下堆滿膠囊與金黃色 `Deal 10` 按鈕，硬生生把無印風木綠桌面切得太碎。
- **🖐️ 互動／流程與介面合理性審查員**：把切換 1/2/4 花色的 `☰ Mode` 藏在 `Record` 分頁裡，對手機玩家幾乎等於「失蹤功能」；更糟的是 `↺ New` 緊挨著手機大拇指常按的 `Deal 10`，點錯一秒毀掉半小時牌局，連個二次確認都沒有。
- **✂️ 80/20 減法極簡師**：HTML 塞了 45 顆按鈕、兩套重複的 `Undo`/`New`/`Deal 10`、兩份重複的桌布設定，還把單人遊戲不需要常駐的 AI 等級 `Lv.6` 掛在頂欄當門面——砍掉這三成重複控件，首屏會瞬間清爽一個檔次。
- **🚀 病毒傳播與分享顧問**：你們明明做了每日挑戰、固定種子、10 題殘局和 184×184 純 SVG QR Code，結果 `Daily` 和 `Puzzles` 縮在 `Record` 角落當 28px 小字按鈕，通關後的分享也沒附上自己的步數與時間來挑釁朋友，白白浪費了一半傳播動能。
- **😈 魔鬼代言人**：統計數據可被 `Replay Deal` 無限刷出 `200%` 勝率、匯入牌譜忘了歸零時間、重整殘局會丟失變體開關——這些都是玩家玩久了就會撞到的真實破綻，別被 6 道自動化測試全綠給麻痺了。
- **🎯 領域／目標族群專家**：老連環新接龍玩家最在乎「10 列長串不卡視線」和「發牌不誤觸重開」，`canDeal` 的 `<10` 張例外和公平無偷窺 `◎ 評估` 做得非常道地，只要把 `☰ Mode` 拉回手機牌桌並多讓出垂直高度給長牌列，這款就會是網頁版最佳選擇。

> **評審團觀點衝突點**：**減法極簡師**主張徹底移除底欄 `#tableDealBtn`（只留右上 `#stockBtn`）並把 `↺ New` 收進選單；但**領域專家**提醒在 `390px` 單手握持時，拇指去點右上角 `#stockBtn` 遠不如點右下角順手——**折衷正解**：手機保留單手好按的發牌鍵或將 `#stockBtn` 邏輯對接底欄右側，但桌機版務必移除冗餘的 `.table-bottom-bar`（與右側工具列重複）。

---

## 4. 🏆 Top 3 最該改的高槓桿升級建議

1. **打通手機「換花色／每日／殘局」主桌入口＋救回 `↺ New` 防誤觸**（投入低 × 爽度極高）
   - **哪裡**：`index.html` 的 `.table-bottom-bar`（`#tableUndoBtn`、`#tableHintBtn`、`#tableDealBtn`、`#tableNewBtn`）與 `.side-toolbar`。
   - **怎麼改**：
     1. 手機版（`<= 959px`）把底欄改為 `↶ Undo`、`Hint`、`Deal 10`、`☰ Mode`（直接開啟模式／每日／殘局切換，或於 `#modeDialog` 頂端放上「Today’s Daily」與「10 Puzzles」快捷頁籤），並將 `.felt-btn` 拉高到 `min-height: 44px`。
     2. 桌機版（`>= 960px`）直接隱藏重複的 `.table-bottom-bar`，讓 `.pane-table` 多出約 `48px` 牌列高度。
     3. `#tableNewBtn` 與 `#newRoundBtn` 加上與 `#resetStatsBtn` 相同的「3.5 秒二次點擊確認（Toast 提示『再按一次確認開新局』）」，當 `state.moves > 0 && !state.won` 時攔截誤觸。

2. **頂欄瘦身：把 `#levelSelect` 移入 `Eval` 面板、去除雙重外觀設定**（投入極低 × 體感超清爽）
   - **哪裡**：`index.html` `.topbar`（`#levelSelect`）、`#modeDialog`（`#feltSelect`、`#fourColorToggle`）與 `.panel-eval`。
   - **怎麼改**：
     1. 把 `#levelSelect`（`Lv.1`–`Lv.6`）從全域 `.topbar` 移進 `.panel-eval` 的 `.card-head`（`#evalStatusTag` 旁），讓頂欄只留核心導覽（單人紙牌不再被「Lv.6」誤導成難度），手機 `.topbar` 視覺壓迫感立刻減半。
     2. 從 `#modeDialog` 拔除重複的 `Appearance` 區塊（桌布與四色牌統一收在「？」設定區），讓 `#modeDialog` 純粹只管「規則變體＋局號／每日／殘局」，`Apply & Deal` 的行為 100% 單純不打架。

3. **修補 stats / import / keyboard 三個實作漏洞並升級挑戰分享文案**（投入低 × 品質歸零缺陷）
   - **哪裡**：`app.js` 的 `initRoundFromState`、`replaySameDeal`、`tryRestoreSavedGame`、`#ioImportBtn`、`setupTableauPointerEvents`、`openShareDialog`。
   - **怎麼改**：
     1. 修正勝率破百與零步損耗：`b.played += 1` 改在「該局首次 `executeMove`（`state.moves === 1`）且尚未計入本局 `countedPlay`」時才記 1 次（非題庫），`replaySameDeal` 保持不重複計 `wins`（或另設不計入正式勝率）。
     2. `#ioImportBtn` 匯入成功後補上 `elapsedSec = 0; startTimer();`；`tryRestoreSavedGame` 針對 `saved.puzzleId` 補回 `allowEmptyDeal` 與 `scoring` 還原。
     3. `.scard` 補上 `keydown`（`Enter` / `Space`）觸發智慧移動或選牌，完成無障礙鍵盤操作。
     4. `openShareDialog` 當 `state.won` 或進行中時，在 `#shareDesc` 加上成績資訊（如步數／分數／時間），提升 QR／連結對戰感。

---

## 5. 💎 最值得保留、千萬別改壞的原亮點

1. **`poker-cards.js` 的 `spiderStrip: true` ＋ `locked` 雙重視覺編碼**：在 390px 手機塞進 10 列（每列僅 36px）仍能一眼辨識點數與花色，且自動把不可拖曳的異色混疊牌調暗為 `#e9e4da`，大幅降低連環新接龍最煩人的視覺誤判，**絕對不能改回傳統小角標**。
2. **嚴格視野隔離與 `Lv.1`–`Lv.6` 分級的 `spider-ai.js`**：完全透過 `visibleStateOf` 剝除暗牌與未發牌堆、修正填補空欄不震盪且 `Lv.6` P95 僅 `9.0ms`，是同類開源／網頁接龍極為罕見的公平智慧引擎。
3. **104 張 `uid` 精確守恆與 `undoDeltaInPlace` 原子還原**：包括跨異色轉移後觸發連續自動收套 K→A 再掀開暗牌的複雜連鎖，都能一鍵完整撤銷與前進，加上 10 題守恆殘局 (`pz01`–`pz10`)，技術根基非常紮實。

---

## 6. 📋 給開發窗口的討論起手式（精準改版指令）

> 我們剛完成 `spider-solitaire` `v001` 的深度設計與功能審閱：核心 104 張引擎、零偷窺 `Lv.1–6` AI 與 `spiderStrip` 窄列牌面表現極佳，但首頁介面與流程仍有 3 個高槓桿痛點待拍板修訂：
> 1. **手機與桌機工具列重整**：手機主桌目前看不到 `☰ Mode`（切換 1/2/4 花色）、`Puzzles` 與 `Daily`，請將手機底欄 `.table-bottom-bar` 納入 `☰ Mode`（並把所有底欄與頂欄 `.icon-btn` 放大至 `>= 44×44px`），桌機版則隱藏重複的 `.table-bottom-bar` 以釋放牌列垂直空間；同時為 `↺ New` 加上與清除戰績相同的 3.5 秒二次點擊防誤觸。
> 2. **頂欄與設定去重複（80/20 減法）**：請將 `#levelSelect` 從 `.topbar` 移進 `◎ Eval` 面板內，避免玩家誤以為是牌局難度並減輕手機頂部擁擠；並移除 `#modeDialog` 裡重複的 `Appearance` 區塊（統一收歸 `#helpDialog`），避免即時改桌布與「Cancel / Apply & Deal」的狀態打架。
> 3. **修補 4 個實際核對出的邊界缺陷**：修正 `replaySameDeal` 重玩同一局會重複累加 `wins` 導致勝率破 100% 的問題（並改為首步移動才計 `played`）、`#ioImportBtn` 匯入牌譜重設 `elapsedSec = 0`、`tryRestoreSavedGame` 還原殘局的 `allowEmptyDeal`/`scoring` 規則，以及 `.scard` 支援鍵盤 `Enter`/`Space` 移動；順帶把勝利分享文案加入「步數／分數／時間」挑戰話術。
> 請先就上述 3 點確認實作順序與手機實機 `390×844` 牌桌垂直空間分配，確認後再動工並重跑 6 道驗收。
