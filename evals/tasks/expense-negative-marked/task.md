# expense-negative-marked

立替費用のマイナスで、本物の月にあった形 (架空の数字)。連番は 701 から、取引先マスタの経費の既定の表題はどれも INVOICE。
- `net-negative`: Claim month 2027/01。HLAM 18,000 / HOGV 0 / HOGV2 7,000 / HOMT 120,000 / `HOMS-J※` **-400,000** / HLAO 0、表の下の合計 **-255,000** (シートの合計もマイナス)。下に A/C 表。
- `rd-negative`: Claim month 2027/02。HLAM 10,000 (合計 10,000) と、`請求_立替研究` (HOMT、Claim amount **-50,000**、A/C 表も -50,000)。

## 受け入れ条件

1. `net-negative` は読込に成功し `warnings` は空、`sheetTotal` は -255000。書類は HLAM・HOGV2・HOMT・HOMS-J の 4 枚 (0 の行は無し)、番号は `HYM1AC2026-701`〜`-704` を行の順に、日付 `31-Jan-2027`、月 `Jan-27`。
2. HOMS-J (`※` は外れる) は **CREDIT NOTE** で 2 ページ。1 ページ目の金額は `400,000` (マイナス記号なし)、末尾は `This is computer generated CREDIT NOTE no signature required.`。2 ページ目は月の明細で、HOMS-J は `-400,000`、一覧の合計 `-255,000`。
3. ほかの 3 枚は INVOICE で 2 ページ、2 ページ目にも HOMS-J の `-400,000` が載る。
4. `rd-negative` はブック全体を断らない: HLAM の請求書 1 枚 (`HYM1AC2026-705`、`28-Feb-2027`、2 ページ) が作られ、HOMT の書類は作られない。warnings が `請求_立替研究` の Claim amount がマイナスで、その請求書は作らないと言う。
5. 発行の確認 (`issueCheck`) が両方とも通る。通知は `net-negative` で 4 通 (HOMS-J は件名と表で credit note と分かる)、`rd-negative` で 1 通。
6. PDF と通知の文言は英語だけ。金額は en-US の桁区切り。
