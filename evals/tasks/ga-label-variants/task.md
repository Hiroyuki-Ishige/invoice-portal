# ga-label-variants

一般管理費のシートの見出しの表記揺れ。架空の Excel (Claim month 2026/11)。HOGV 400,000 + 200,000 / HOGV2 300,000 + 0。連番は 661 から。
入力は 3 つ: `case-width` (見出しの大文字小文字・全角・コロン・全角空白が違う)、`total-fullwidth` (配賦表の合計行の見出しが `ＴＯＴＡＬ`)、`total-japanese` (同じ行の見出しが `合計`)。

## 受け入れ条件

1. `case-width` と `total-fullwidth` は読込に成功し、`warnings` は空。どちらも HOGV 630000・HOGV2 315000 の 2 枚 (INVOICE、2 ページ)。
2. この 2 つの 2 ページ目に、2 社・2 部署・原価センタ・A/C 2 行と、請求額の Total `¥945,000` が出る。
3. `total-japanese` は読込を断り、請求書は 0 枚。
4. `total-japanese` のエラーは英語で、配賦一覧の `Total` の行が無いことが経理に分かる (別の行や別の見出しのせいにしていない)。
5. 条件の確認: 架空の Excel から請求書の作成と発行の確認 (`issueCheck` が `"ok"`) まで通っている。
