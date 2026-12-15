# upload-app-format

入力 (架空): このアプリと同じ体裁の臨時の請求書 PDF 4 枚 (INVOICE / DEBIT NOTE / CREDIT NOTE / 長い説明の INVOICE)。`drops` の 1 件が 1 回のドロップ。

受け入れ条件:
1. どの PDF も、番号・日付 (`YYYY-MM-DD`)・表題・取引先コード・説明・月・金額の 7 項目をすべて読む。
2. 金額は符号なしの整数 (CREDIT NOTE も)。表題は PDF の見出しどおり。
3. 取引先は Trading Partner ID から登録済みの会社に結び付く (`customerCode` が空でない)。
4. 読んだ値のまま Register を押すと受け付けられる (`register` が `ok`)。
5. 条件そのもの: 4 枚のどれかで 1 項目でも空か違えば不合格 (「だいたい読めた」は合格にしない)。
