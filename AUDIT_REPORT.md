# 品質驗收報告｜連環新接龍 (`spider-solitaire` `v001`)

> 驗收日期：2026-12-25
> 執行環境：Windows · Node.js `v24.20.0` · Headless Microsoft Edge (CDP)
> 專案模式：單人紙牌專案例外（沿用 `solitaire` / `freecell` 核准範式：免除多人 AI 補位、同機防偷窺遮罩、WebRTC P2P 與 Mental Poker SRA 加密；改採固定種子編號局＋每日挑戰連結與 QR 分享競速）

## 總結（6 道品質驗收全過）

| Gate | 驗收項目 | 結果 | 關鍵量化數據 |
| --- | --- | --- | --- |
| **Gate 1** | 獨立 Reference Model 差分測試 (`tools/test-differential.mjs`) | **PASS** | 60 局（1/2/4 花色輪換）、`13,930` 狀態、`13,925` 步移動；發牌（左 4×6＋右 6×5＝54、5×10＝50）、空欄禁發（含 `<10` 張例外與寬鬆開關）、K→A 收套、計分與終局鎖定 100% 一致 |
| **Gate 2** | 屬性不變量與 AI 視野隔離 (`tools/test-properties.mjs`) | **PASS** | 10/10 殘局守恆通關＋完整悔棋前進；200 隨機局 104 張唯一 `uid` 守恆與悔棋／前進精確對稱；AI Lv.1–Lv.6 竄改全部暗牌與未發牌堆後決策與評分 **0 洩漏**（15 局×6 級）；混色整疊拖曳阻擋；零 `-0` |
| **Gate 3** | 公平 AI Lv.1–Lv.6 分級校準 (`tools/calibrate-levels.mjs`) | **PASS** | 30 局固定種子單調遞增（詳見下表），1/2/4 花色 **0 非法移動**，P95 延遲遠低於上限（L1–L5 ≤ 400ms、L6 ≤ 1000ms） |
| **Gate 4** | 隔離環境定向 Mutation Testing (`tools/test-mutation.mjs`) | **PASS** | **`12/12`（100% KILLED）**，涵蓋發牌張數、同花移動、點數檢查、空欄禁發／`<10` 例外、成套長度、加減分、勝利門檻、翻牌還原、雙花色配比與 AI 暗牌遮罩 |
| **Gate 5** | 變體同步、牌譜、每日挑戰與 QR (`tools/test-record-share.mjs`) | **PASS** | 12 組規則組合編解碼往返、10 題殘局 `SPIDER-RECORD v1` 匯出入＋QR `<svg>`、336 天每日種子 **336/336 唯一**、發牌 `D` 記錄重放、6 項竄改／格式錯誤全擋 |
| **Gate 6A** | `webapp-kit` 靜態驗證 (`node --test tools/verify.mjs`) | **PASS** | **`16/16` 全過**（18 語系、中文 `hant`/`hans` 優先偵測、無重複 `id`、禁 `重做`/`讓子`/`location.reload`/`WebSocket`/`data-text="browserUpdates"`/外部 CDN、`offline.html` 單檔與 MIT 授權、R042 署名與連結、GoatCounter 隔離、`directory-names.json`、QR 呼叫規範、JS 語法） |
| **Gate 6B** | Headless Edge CDP 雙視窗 E2E (`tools/test-e2e-edge.mjs`) | **PASS** | 桌機 `1280×800` 雙欄 **`0px`** 溢出；手機 `390×844` **10 列各 `36px` 寬、`0px`** 水平溢出、3 輕分頁切換保留 54 張牌；發牌／悔棋／前進／◎評估／`pz07` 空欄警示／`pz10` 四花色 8/8 通關／`#ioDialog` 貼上還原／深連結 `#daily=...&r=s2.e1.m0`／QR `<svg>` `184×184`／`offline.html` `file://` 開啟 54 張牌；**`0` Console / Page Error** |

## Gate 3：AI Lv.1–Lv.6 校準明細（30 局固定種子，1 花色標準規則）

| 難度 | 平均完成套數 | 勝局 / 勝率 | P95 思考耗時 |
| --- | --- | --- | --- |
| Lv.1 | `0.33 / 8` | `0 / 30 (0.0%)` | `0.1 ms` |
| Lv.2 | `3.47 / 8` | `8 / 30 (26.7%)` | `0.1 ms` |
| Lv.3 | `4.73 / 8` | `9 / 30 (30.0%)` | `0.1 ms` |
| Lv.4 | `5.83 / 8` | `9 / 30 (30.0%)` | `1.3 ms` |
| Lv.5 | `6.10 / 8` | `12 / 30 (40.0%)` | `3.9 ms` |
| Lv.6 | `6.33 / 8` | `13 / 30 (43.3%)` | `9.0 ms` |

## Mutation Testing 明細（12/12 KILLED）
- `M01` 左 4 列 6 張改左 5 列 6 張 → KILLED
- `M02` 移除整疊同花檢查 → KILLED
- `M03` 放鬆疊牌點數必須 +1 → KILLED
- `M04` 移除總牌數 `<10` 例外 → KILLED
- `M05` 移除標準空欄禁發檢查 → KILLED
- `M06` 成套長度 13 改 12 → KILLED
- `M07` 成套加分 `+100` 改 `+50` → KILLED
- `M08` 每步扣分 `-1` 改 `-2` → KILLED
- `M09` 勝利門檻 8 套改 7 套 → KILLED
- `M10` 悔棋不還原翻開的暗牌 → KILLED
- `M11b` 2 花色配比 4+4 改 2+6 → KILLED
- `M12` AI 偷窺未翻開暗牌 → KILLED

## 待實機驗收項目
- iOS Safari / Android Chrome 真機觸控拖曳整疊同花序列手感、手機 `390px` 10 列頂端條碼可讀性體感、主畫面獨立安裝與更新隔離。
- GitHub Pages 正式站上線後之 HTTPS 實際瀏覽、GoatCounter 入帳核對與公開目錄 `webApps` 同步狀態（詳見 `docs/HANDOFF.md`）。
