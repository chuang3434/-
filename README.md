# 紅樓夢

繁體中文靜態閱讀網站，含一百二十回原文、可點選的古語註解與逐回白話導讀。

## 本機啟動

在儲存庫根目錄執行 `python3 -m http.server 8000`，再於瀏覽器開啟 `http://localhost:8000`。網站直接以 HTTP 讀取文字資料，無須安裝套件或設定 API 金鑰。

## 內容

- `data/chapters.json` 依章回順序儲存回目，`data/text/` 按回數儲存原文段落。
- `data/glossary.txt` 每行依「詞語|現代詞義」格式編輯，網站會標註回目和原文中相符的詞語。同一詞語的解釋有時須參照前後文。
- `data/guides.json` 為依章回順序排列的白話情節導讀。`data/translations/` 依回數儲存逐段白話譯文，陣列順序及長度與該回原文相同。現有第一至第五回，完成一回後可把回數加入 `data/translations/index.json`。
- 原文與回目取自程高本電子文字，轉換為繁體並保留原有段落。字形、標點和回目可能與維基文庫版本有異。[程高本來源](https://github.com/EaconTang/gitbook-hongloumeng/blob/master/catalogue_cgb.md) · [維基文庫對照](https://zh.wikisource.org/zh-hant/紅樓夢)
