# patent-negative

Patent & R&D の Excel で R&D (New Business) がマイナス。架空の Excel (Claim year/month は両シートとも 2026/09):
- `請求_研究`: R&D は HOMT 1,500,000 (D4)、R&D (New Business) は HOMT **-98,765** (S4)。どちらも Claim amount = 1.1 × 部署別の表の Total (New Business の Total は -89,786)
- `請求_特許`: Patent は HOGV 300,000 / HOGV2 0 / HLAO 45,000、Total 345,000。Patent (New Business) は HOGV 12,000、Total 12,000

連番は 201 から。取引先マスタでは HLAO の Patent & R&D の既定の表題が DEBIT NOTE、ほかは INVOICE。
マイナスの請求は **CREDIT NOTE** にする (経理の依頼 2026-12-01。見本は HYM1AC2026-162: 金額は符号なしで印字)。2026-12-03 の経理のテストの所見で、CREDIT NOTE にも 2 ページ目 (部署別の表) を付ける。

## 受け入れ条件

1. 読込は成功する (`error` が null)。マイナスがあっても、ほかの請求書は作られる。`warnings` は空。
2. 書類は R&D HOMT 1,500,000 (INVOICE) / R&D (New Business) HOMT 98,765 (**CREDIT NOTE**) / Patent HOGV 300,000 / Patent HLAO 45,000 / Patent (New Business) HOGV 12,000 の 5 つで、この順。0 の行は無い。
3. CREDIT NOTE の PDF は **2 ページ**。1 ページ目は表題 `CREDIT NOTE`、金額は `98,765` (マイナス記号なし)、末尾の文は `This is computer generated CREDIT NOTE no signature required.`、Description は `Monthly fee for delegation of technology development (New Business)`。2 ページ目は Excel どおりの符号で `Claim amount: -¥98,765 = 1.1 × -¥89,786` と部署別の表 (`¥-` の形は出ない)。`checks` の 2 つは `sum` と `sheetTotal` が一致する。
4. 番号は `HYM1AC2026-201`〜`-205` を行の順に、日付は `30-Sep-2026`、月は `Sep-26`。HLAO の表題は `DEBIT NOTE`、ほかの請求は `INVOICE` で、PDF のテキストにもその表題が出る。
5. 各 PDF の Description は種類どおり (例: R&D は `Monthly fee for delegation of technology development`、Patent (New Business) は `Monthly fee for patent administration (New Business)`)。
6. 通知は 1 社 1 通: HOMT は INVOICE と CREDIT NOTE を 1 通にまとめ、メールで CREDIT NOTE と分かり (件名・表)、合計は差し引き。HOGV も 2 枚を 1 通、全部で 3 通 (HOMT・HOGV・HLAO)。PDF と通知に日本語の文字が無い。
