# expense-negative

立替費用 (`請求_出向者立替費用`) で 1 社の金額がマイナス (経理の報告 2026-12-01: マイナスの会社が 1 つあると、ブック全体が断られて 1 枚も作れなかった)。
架空の Excel: Claim month 2026/12、行は HLAM 80,000 / HOGV **-45,678** / `HOMS-J※` 0 / HOMT 150,000 / HOGV2 0 / HLAO 22,000、表の下の合計 206,322、
その下に A/C 表 (会社ごとの列、HOGV の列はマイナス)。連番は 301 から。取引先マスタの経費の既定の表題はどの会社も INVOICE。
マイナスの請求は **CREDIT NOTE** にする (見本 HYM1AC2026-162: 1 ページ、金額は符号なしで印字)。

## 受け入れ条件

1. 読込は成功し (`error` が null)、`warnings` は空。行は HLAM・HOGV・HOMT・HLAO の 4 つ (0 の行は無く、`※` は外れている)。`sheetTotal` 206322 は行の和 (マイナス込み) と一致する。
2. 書類は 4 枚、番号は `HYM1AC2026-301`〜`-304` を行の順に、日付は `31-Dec-2026`、月は `Dec-26`。
3. HOGV は **CREDIT NOTE** で 1 ページ、金額 `45,678` (マイナス記号なし)、末尾の文は `This is computer generated CREDIT NOTE no signature required.`。
4. ほかの 3 枚は INVOICE で 2 ページ (2 ページ目の A/C 表と請求先の一覧に、HOGV のマイナスも載る)。
5. 発行の確認 (`validateIssueRequest`) が通る。PDF と通知の文言は英語だけ。
6. 通知は 1 社 1 通で 4 通。HOGV の通知は件名と表で CREDIT NOTE と分かる (請求書として読めない)。
