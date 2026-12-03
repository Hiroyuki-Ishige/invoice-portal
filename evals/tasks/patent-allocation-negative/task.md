# patent-allocation-negative

Patent & R&D の Excel で Patent (New Business) のブロック全体がマイナス (知財の費用の戻りを、同じ配賦率で分ける)。架空の Excel (両シートとも 2026/10):
- `請求_研究`: R&D は HOMT 2,000,000 (= 1.1 × 表の Total)、R&D (New Business) は 0
- `請求_特許`: Patent は HOGV 200,000 / HOGV2 0 / HLAO 30,000。Patent (New Business) は HOGV **-21,000** / HLAO **-10,500**、Total -31,500 (配賦額 -20,000 / -10,000、計 -30,000)

連番は 801 から。取引先マスタでは HLAO の Patent & R&D の既定の表題が DEBIT NOTE、ほかは INVOICE。

## 受け入れ条件

1. 読込は成功し `warnings` は空、`checks` の 2 つは `sum` と `sheetTotal` が一致する。0 の行 (R&D (New Business)・HOGV2) から書類は作らない。
2. 書類は R&D HOMT 2,000,000 (INVOICE) / Patent HOGV 200,000 (INVOICE) / Patent HLAO 30,000 (DEBIT NOTE) / Patent (New Business) HOGV 21,000 (**CREDIT NOTE**) / Patent (New Business) HLAO 10,500 (**CREDIT NOTE**、既定の DEBIT NOTE より優先) の 5 枚、この順に `HYM1AC2026-801`〜`-805`、日付 `31-Oct-2026`、月 `Oct-26`。
3. 2 枚の CREDIT NOTE は 2 ページ。1 ページ目の金額は符号なし (`21,000` / `10,500`)、末尾は `This is computer generated CREDIT NOTE no signature required.`。
4. CREDIT NOTE の 2 ページ目は配賦の表 (Excel どおりマイナス): 請求先の一覧に `-¥21,000` (= 1.05 × `-¥20,000`) と `-¥10,500` (= 1.05 × `-¥10,000`)、合計 `-¥31,500` / `-¥30,000`。`¥-` の形は出ない。
5. 通知は 3 通 (HOMT・HOGV・HLAO)。HOGV と HLAO は請求書と CREDIT NOTE を 1 通にまとめ、件名と表で CREDIT NOTE と分かり、合計は差し引き (HOGV `¥179,000`、HLAO `¥19,500`)。
6. PDF と通知の文言は英語だけ。金額は en-US の桁区切り。発行の確認 (`issueCheck`) が通る。
