# Spider Solitaire Classic (`spider-solitaire`) — 專案規則與例外

本專案為撲克牌類家族第 11 款作品「連環新接龍 (`spider-solitaire`)」，遵守以下階層規範：
1. `C:\projects\AGENTS.md`
2. `C:\projects\webApp\AGENTS.md`
3. `C:\projects\webApp\webapp-kit\AGENTS.md`（含 design / publishing / languages / legal）
4. `C:\projects\webApp\webapp-kit\docs\POKER-GAME-SPEC.md` 與 `KNOWLEDGE-POKER.md`

## 核准之單人紙牌專案例外
- 連環新接龍本質為單人紙牌（無多人對抗），沿用 `solitaire` / `freecell` 核准範式，**免除**「多人 AI 補位、同機防偷窺遮罩、線上 WebRTC P2P 與 Mental Poker SRA 加密」。
- 社交互動與分享核心改以 **「固定種子編號局＋每日挑戰連結與 QR 分享競速（同副牌比步數、分數與時間）＋ 10 題經典殘局分享」** 落實。

## 本機開發與驗收指令
```powershell
node tools/prepare-preview.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs
node tools/test-mutation.mjs
node tools/test-record-share.mjs
node --test tools/verify.mjs
node tools/test-e2e-edge.mjs
node tools/preview.mjs 4173
```
