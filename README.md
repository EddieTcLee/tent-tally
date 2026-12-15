# 先算帳 TentTally

出發前先算帳：選一個台灣營區的營位，擺上帳篷、天幕和車，在 3D 畫面裡看放不放得下，再把配置用連結傳給同行的人。

**線上使用：** https://eddietclee.github.io/tent-tally/

## 功能

- 搜尋營區並選區域，自動帶入營位尺寸、地面與雨棚淨高；也可以自訂尺寸
- 加入帳篷（通用帳型或品牌型號）、天幕、車輛、桌椅，直接在 3D 畫面拖曳與旋轉
- 即時檢查：超出營位、互相重疊、營繩預留範圍、超過雨棚淨高
- 分享連結、存成圖片、自動儲存、復原／重做

## 資料來源與免責

- 營位尺寸整理自[露營樂 Easycamp](https://www.easycamp.com.tw/) 的公開營區頁面，每週自動更新一次。本站只保存尺寸等事實資料並連回原頁面，不轉存營區配置圖或照片。
- 品牌帳篷與天幕尺寸取自各原廠公開的產品頁，來源連結記錄在 `public/data/tents.json`。3D 外型是依帳型產生的通用造型，不是該型號的複刻。
- 所有資料僅供參考，實際請以營區公告、原廠規格與現場狀況為準。資料有誤或希望移除，請開 issue。

本專案與露營樂及各帳篷品牌無任何隸屬或合作關係。

## 開發

```bash
npm install
npm run dev            # 本機預覽
npm test               # 單元測試
npm run build          # 型別檢查 + 打包到 dist/
npm run crawl          # 重新抓取營區資料（每頁間隔 1.5 秒，約 4 分鐘）
npm run crawl:offline  # 只用本機快取重建資料檔
```

- `src/core/`：配置狀態、放不放得下的判斷、分享連結
- `src/scene/`：three.js 3D 場景與拖曳互動
- `src/ui/`：介面面板
- `crawler/`：營區資料爬蟲與尺寸文字解析

### 部署與排程

- 推送到 `main` 會由 `.github/workflows/deploy.yml` 測試、打包並部署到 GitHub Pages（Pages 來源需設為 GitHub Actions）。
- `.github/workflows/crawl.yml` 每週一凌晨（台北時間）重新抓取資料；資料有變動時會開一個 PR，檢查差異後合併才會上線。需要在 repo 設定開啟「Allow GitHub Actions to create and approve pull requests」。
