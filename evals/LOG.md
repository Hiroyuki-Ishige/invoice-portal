# eval-loop の記録

## 2026-11-26 r1 - 条件「ダミーのエクセルシートで請求書作成」(初回)

- 読み方: 架空の Excel (本物のシート名・見出し、作り物の金額・住所) を、Excel 読込 → 番号・日付 → 請求書 PDF → 通知メールに通して採点する。
- 課題 4 つ × 1 回: `expense-normal` / `fiscal-boundary` / `patent-negative` / `unregistered-code`。採点役は `Explore` を 4 体。
- 結果: 受け入れ条件 22/22 合格 (6/6・5/5・6/6・5/5)。`checks` の失敗 0。
- 直した失敗の検査: `patent-negative` の `checks` は、マイナス金額の修正 (`patent-sheet.ts`、利用者の報告 2026-11-26) を外すと
  「a negative claim refused the whole workbook again」で失敗し (請求書 0 枚)、戻すと通る (4 枚)。前 → 後: 失敗 1 → 0。
- 層ごとの失敗: なし。記録だけにしたもの: なし。
- ゲート: 1 `tsc`・`build` 通過 / 2 前のラウンド無し (初回) / 3 失敗 1 → 0 / 4 全条件合格 / 5 初回なので基準として記録。
- 時間とトークン (基準): 生成 約 0.6 秒 (4 課題)、採点役 4 体で約 11.5 万トークン・各 12〜22 秒。
- 対象外: PDF の見た目 (配置・はみ出し) はテキストでは判定できない。画面 (`/invoices`) の Saved invoices の再読込の修正もこの評価では測れない。

## 2026-11-26 r2 - 条件「Excel のセル位置とシート名が多少ズレても読める」

- 読み方: 列・行の挿入 (2 列 3 行、1 列 3 行など) と、シート名の揺れ (全角の `＿` `（2）`、前後の空白、`FY2026`、`_` と `-`) で、
  ズレていないときと同じ請求書ができる。候補のシートが 2 つ以上なら推測せずに断る。利用者の選択: 名前は正規化して照合、位置は行と列の両方。
- 課題: 常設 4 (r1 から) + 新規 5 = 9 課題 × 1 回。新規: `expense-layout-shift` / `patent-layout-shift` / `expense-sheet-name` / `patent-sheet-name` / `sheet-name-ambiguous`。
- 直す前 (`r2-before`、`checks` で機械的に数えた): 5 か所の失敗 (シート名 3、位置 2)。層はどれも Excel 読込。
- 直したこと (1 回に 1 つ):
  1. シート名: `xlsx-sheet.ts` の `normalizeSheetName` / `resolveSheetName` (完全一致が優先、正規化して 1 つだけ一致すれば読み、警告に実際の名前、2 つ以上は候補を挙げて断る)。失敗 3 → 0。
  2. 位置: `locateLabels` (決め打ちの列にあればそこ、無ければ上の方の全列から探す。数が合わなければ断る)。値はラベルの右隣、会社名と金額の列の並びは保つ。失敗 2 → 0。
- 結果: 新規 5 課題の受け入れ条件 24/24 合格 (5/5・5/5・5/5・5/5・4/4、採点役 `Explore` 5 体)。`checks` の失敗 0。
- 後退の確かめ: 常設 4 課題の `result.json` は r1 と時間以外が同一 (モデルを呼ばずに比較)。採点は r1 の 22/22 を引き継ぐ。
- ゲート: 1 `tsc`・`build`・lint (変えたファイル) 通過 / 2 後退なし / 3 失敗 5 → 0 / 4 全条件合格 / 5 1 課題あたりの採点は約 3 万トークンで r1 と同程度 (常設分は比較で済ませたので合計は r1 より少ない)。生成は 9 課題で約 0.6 秒。
- 残り: 本物の Excel で、決め打ちの位置どおりに今までと同じく読めるかの確認 (評価では本物を開かない)。シート内に同じラベルが余分にあるとき (例: `Claim amount:` が 3 つ) は断るので、本物にそういう箇所があれば読めなくなる。

## 2026-11-26 r3 - 条件「エクセルを読んで請求書の作成＆発行部分について」

- 読み方: r2 以降に加わった 2 ページ目 (明細)・`請求_立替研究` の行・発行時の検査 (`validateIssueRequest`) まで含めて、Excel → 請求書 PDF → 発行の確認を通す。
  発行は Dataverse を呼ばず、画面が POST する内容を JSON にして `validateIssueRequest` に通す (`issueCheck`)。
- 生成側 (`run.mts`) を今の画面に合わせた: 経費のブックで `請求_立替研究` も読む (不備は警告にして経費は止めない)、各請求書に 2 ページ目を付ける、PDF のページ数と 2 ページ目の種類を記録、`issueCheck` を記録。
- 直す前 (`r3-before`): **常設 9 課題すべてで新しい警告** (「A/C 表が無いので 2 ページ目が付かない」)。`expense-normal`・`patent-layout-shift` は受け入れ条件「warnings は空」に反する。
  層は**課題そのもの** (架空の Excel に、本物のシートに必ずある明細の表が無い)。アプリの警告は正しい動きなので、条件は緩めずに課題を直した。
- 直したこと: `evals/lib/workbook.ts` の作り物のシートに明細の表を足した (経費の A/C 表・`sum` 列、R&D の部署表と印刷用ﾌｨﾙﾀｰ・1.1 倍、特許の 1.05 倍・配賦額・比率・知財の表。`rdReimbursementSheet` を新設、非表示の列)。
  `patent-negative` は手書きのセルを同じ数字のまま `patentSheets` に置き換えた。警告のある課題 9 → 0。
- 検査を足した: 新しい 2 課題の `checks` に「warnings が空」「全部 2 ページ」「`issueCheck` が ok」。表を外すと失敗 2 件で落ち、戻すと 0 件 (確かめ済み)。
- 新しい課題 3 つ (すべて架空): `expense-statements` (2 シート、非表示の空の列、全社 0 の A/C 行、HOMT が最後) / `patent-rd-statements` (1.1 倍、非表示の行、1.05 倍と 1 円未満のずれ) /
  `statement-refusals` (非表示の列に金額 → 断る、`請求_立替研究` の不一致 → 経費だけ発行して警告、表なし → 1 ページと警告)。
- 結果: 新規 3 課題は受け入れ条件 18/18 合格 (採点役 `Explore` 3 体、各課題 6/6 と共通の条件も合格)。`checks` の失敗 0 (12 課題)。
- 後退の確かめ: 常設 9 課題は r2 と、請求書の各項目・1 ページ目のテキスト・warnings・通知の HTML が同一 (機械で比較、採点役なし)。全請求書が 2 ページで `issueCheck` は ok。
- ゲート: 1 `tsc`・`build` 通過、lint は `evals/` に新しい指摘なし / 2 後退なし / 3 警告の出る課題 9 → 0 / 4 新規 3 課題 全条件合格 / 5 採点は 3 体で約 10.4 万トークン (1 課題あたり約 3.5 万、r2 の約 3 万の 1.16 倍)、生成は 12 課題で約 0.9 秒。
- 記録だけ: 2 ページ目の日本語の科目名と `※` は Node の PDF テキストに出ない (ブラウザでは canvas の画像)。評価では判定せず、画面で確認する。
- 見た目は未確認: `build-pdf.ts` の 2 ページ目は、利用者が見本 (Expenses paid by HOYA_202610 / Supplies,Repair,Outsource_2610 / R&D_2610) と見比べるまで「未確認」。Patent は見本が無い。

## 2026-11-26 r4 - 講座 (ハーネスエンジニアリング入門) の要領に合わせて仕組みを直す

- 読み方: 利用者の指摘「講座の要領を踏まえているか」に答えて、欠けていた 3 点を埋める (利用者の選択: A → B → C、自動実行は pre-commit)。課題と受け入れ条件は r3 のまま。
- A. 前のラウンドとの比較を `evals/compare.mts` にした (r3 では作業用の一時ファイルだった)。違えば終了コード 1。金額を 1 つ変えた写しで DIFFERS になることを確かめた。
- B. 受け入れ条件のうち機械で決まるものを毎回判定する: `evals/lib/expect.ts` の `commonChecks` (番号の形と年度、0 円から作らない、PDF の桁区切り、PDF と通知に日本語なし、発行の確認) と、
  12 課題すべての `expect` (請求書の並び・日付・warnings・通知の数・2 ページ目に出る/出ない文字)。採点役は文言の判断と、新しい課題・出力が変わった課題だけに使う。
  確かめた: 番号を 4 桁にすると全課題で、0 円の A/C 行を消す処理を外すと `expense-statements` で失敗する。戻すと 0 件。
- C. `.githooks/pre-commit`: `src/lib/invoice/`・`src/lib/notify/`・`format.ts`・`evals/` に触れたコミットで評価を回し、失敗なら止める (約 1.5 秒)。`npm install` の `prepare` で有効になる。
  確かめた: 番号の書式を壊したコミットは止まり、関係ないコミット (package.json だけ) は評価を回さずに通る。
- 結果 (`r4`): 12 課題、`checks` (共通 + expect + 回帰) の失敗 0。`compare.mts r3 r4` は全課題 same (出力は変わっていないので採点役は呼んでいない)。
- ゲート: 1 `tsc`・`build`・lint (evals) 通過 / 2 後退なし (r3 と同一) / 3 欠けていた 3 点 → 0 / 4 受け入れ条件は r3 の 18/18 + 常設 9 課題の合格を引き継ぎ、機械で決まる分は毎回判定 / 5 採点役 0 体、生成は約 1 秒。
- 残り: 評価は作業中のファイルで回る (コミットに入れない変更があっても、それ込みで判定する)。CI (GitHub Actions) には載せていない。2 ページ目の見た目と、仕様との照合 (コンフォーマンス監査) は人が見る。

## 2026-11-26 r5 - 条件なし (定期の後退確認)

- 読み方: 条件の指定が無いので、常設 12 課題を回して r4 との後退だけを見る。新しい課題は作らない。
- 結果: 12 課題、機械の判定 (共通の規則 + `expect` + 回帰の `checks`) の失敗 0。`compare.mts r4 r5` は全課題 same なので、採点役は呼んでいない (r3 の採点を引き継ぐ)。
- 直したこと: なし (失敗が無い)。記録だけ: なし。
- ゲート: 1 `tsc` 通過 (r4 以降アプリのコードの変更なし) / 2 後退なし / 3 対象なし / 4 r3 の合格を引き継ぎ / 5 採点役 0 体、生成は 12 課題で約 1.3 秒。

## 2026-11-26 r6 - 条件「R&D (New Business) のブロックが消えても読める」(利用者の選択: 案 1)

- 読み方: R&D (New Business) は 2026/11 から分けて請求しない。`請求_研究` から New Business のブロックを消すと、ブック全体が
  「Expected 2 "Claim to:" labels ... Remove the extra ones」で断られていた (逆のことを言うエラー)。ブロックが無ければ New Business の請求は無いと読む。
- 新しい課題: `patent-no-nb-block` (R〜W 列を消した架空の `請求_研究` + 通常の `請求_特許`)。受け入れ条件 6 行と同じ内容の `expect` を先に書いた。
- 直す前 → 後: この課題の機械の判定の失敗 5 → 0 (直す前は読込で断られ、請求書 0 枚)。層は Excel 読込 (`patent-sheet.ts`)。
- 直したこと: 「Claim to:」が 1 つだけなら R&D のブロックだけと読み、warnings に「R&D (New Business) のブロックが無いので、その請求書は作らない」と出す。
  2 つ以上は今までどおり位置で読み、見分けられなければ断る。
- 結果: 新規 1 課題は採点役 `Explore` 1 体で 6/6 + 共通の条件も合格。常設 12 課題は `compare.mts r5 r6` で全課題 same (後退なし)。機械の判定の失敗 0 (13 課題)。
- ゲート: 1 `tsc`・`build`・lint (変えたファイル) 通過 / 2 後退なし / 3 失敗 5 → 0 / 4 新規課題 全条件合格 / 5 採点役 1 体、生成は 13 課題で約 1.5 秒。
- `/cp review` で High の指摘: 残る 1 つが New Business 側だけのとき R&D として読み、誤った請求書になる (直す前は断っていたので後退)。見出しに New Business とある、または R 列以降なら断るように直し、`patent-no-nb-block` に入力 `only-nb-left` (R&D のブロックを消したもの) を足した。warnings に読んだセル (C3 など) を出す。採点役 1 体で 7/7 + 共通 4/4、常設 12 課題は r6 と同一。

## 2026-12-02 r7 - 条件「経理のテストの所見 (2026-12-01) を直す」

- 読み方: 所見は 4 つ。(1) 立替費用で 1 社がマイナスだとブック全体が断られる (2) 特許・研究費用でマイナスの行は請求書を作らない - どちらも経理の回答どおり **CREDIT NOTE** にする
  (見本 HYM1AC2026-162: 1 ページ、金額は符号なし、末尾は `This is computer generated CREDIT NOTE ...`) (3) R&D (HOMT) が通知の一覧に出ない (4) HOMS の宛先が無い。
  (3) は評価の外 (Dataverse): 本番のログで `hi_statement` の長さの上限が **4,000** (コードは 20,000) で、R&D の 2 ページ目 (約 6,000 文字) の保存が 2 回とも断られていた。
  画面の失敗の文は「列が無い」と誤って出ていた。(4) は設定 (Admin > Mail Notifications に HOMS の宛先が無い)。
- 課題: `patent-negative` の受け入れ条件を CREDIT NOTE に書き換え、`expense-negative` を新設 (架空。HOGV がマイナス、A/C 表の HOGV 列もマイナス)。
- 直す前 (`r7-before`): `expense-negative` 5 件 (読込で断られて 0 枚)、`patent-negative` 9 件 (CREDIT NOTE が無く、警告が出る)。層はどちらも Excel 読込 + 表題。
- 直したこと: 表題の規則を 1 か所に (`invoice-record.ts` の `titleForClaim` / `documentAmount` / `signedAmount`、`hi_title` に CREDIT NOTE = 3)。
  `claim-sheet.ts`・`patent-sheet.ts` はマイナスを行に残す (符号付き。シートの合計との照合はそのまま)。CREDIT NOTE は 1 ページ (`statementFor` が null、特許の `withPage` も付けない)。
  発行の確認はどの表題も受け、CREDIT NOTE の 2 ページ目は断る。PDF はマイナスの額や 2 ページ目付きの CREDIT NOTE が来たら止まる。
  通知は件名・見出し・表で CREDIT NOTE と分かり、混ざる通知の合計は差し引き (`Net total`)。請求書だけの通知は今までと 1 バイトも違わない (比較で確かめた)。
  評価の外: 発行 API の失敗の文 (長さ超過・列なし・CREDIT NOTE の選択肢なしを分けて、Top up を案内)、Admin > Setup の Invoice tables が 選択肢の不足と列の短さを見つけて直す (Top up)。
- 結果 (`r7`): 機械の判定の失敗 14 → 0 (14 課題)。採点役 `Explore` 2 体: `expense-negative` 6/6 + 共通 4/4、`patent-negative` 6/6 + 共通 4/4。
  採点役の指摘「these invoice and credit note」(英語の誤り) は直した (`these documents`)。常設 12 課題は `compare.mts r6c r7` で same。
- 記録だけ: 通知の表は CREDIT NOTE を `-¥98,765` と書く (PDF は符号なし) - 差し引きの合計と合わせるため。DEBIT NOTE の通知が「Invoice issued」と書く・2 ページ目の `HOMS-J※` と日本語の科目名が
  Node の PDF テキストに出ない (canvas で描く) のは前から。
- ゲート: 1 `tsc`・`build` 通過、lint は変えたファイルで指摘なし / 2 後退なし / 3 失敗 14 → 0 / 4 全条件合格 / 5 採点は 2 体で約 8.1 万トークン (1 課題あたり約 4 万、r3 の約 3.5 万の 1.16 倍)、生成は 14 課題で約 1.5 秒。
- 見た目は未確認: `build-pdf.ts` は表題の文字が変わるだけだが、CREDIT NOTE の PDF を 1 枚、見本 HYM1AC2026-162 と見比べるまで「未確認」。

## 2026-12-03 r8 - 条件「経理のテストの所見 (2026-12-03): CREDIT NOTE にも 2 ページ目の明細を付ける」

- 読み方: 所見 (橋本さんのメール) は 1 つ。立替費用 FY2025/12 の HOMS と、特許研究費用 FY2026/09 の R&D (New Business) の CREDIT NOTE が 1 ページで、
  ほかの請求書のような 2 ページ目の明細が無い。r7 で見本 HYM1AC2026-162 に合わせて 1 ページにしたのを改め、請求書と同じ 2 ページ目を付ける。
  2 ページ目は Excel どおりの符号 (Claim amount `-¥98,765 = 1.1 × -¥89,786`、明細の行もマイナス)、1 ページ目は今までどおり符号なし。
  FY2025 の「No starting number is set」は所見のとおり想定どおりで、対象外。
- 課題: `expense-negative` と `patent-negative` の受け入れ条件を「CREDIT NOTE は 2 ページ」に書き換えた (`patent-negative` は本物と同じ 1.1 倍の形に)。
  検査を足した: `expect.page1NotContains` (1 ページ目だけにマイナス記号が無いこと)、両課題の `checks` に「CREDIT NOTE が 2 ページ」。
- 直す前 (`r8-before`): 失敗 12 件 (`expense-negative` 5、`patent-negative` 7)。層は Excel 読込 (2 ページ目を付けない) と PDF・発行の確認 (2 ページ目を断る)。
- 直したこと: `statementFor` / `readRdBlock` / `withPage` がマイナスの行にも 2 ページ目を付ける。2 ページ目の Claim amount は符号付きで、
  照合 (`validateIssueRequest`、保存からの読み戻し `mapDataverseToInvoice`、PDF) は `signedAmount(title, amount)` と比べる。
  `claimFromBase` は Excel の ROUND と同じく 0 から遠い方へ丸める。2 ページ目の金額は `-¥1,234` (`yenSigned`)。画面の「Negative - a credit note, 1 page」は 2 pages に。
  評価の外 (使い捨てのスクリプトで確かめて消した): 保存した CREDIT NOTE の 2 ページ目が読み戻せる、同じ 2 ページ目を INVOICE として送ると断られる。
- 結果 (`r8`): 機械の判定の失敗 12 → 0 (14 課題)。`compare.mts r7 r8` は直した 2 課題だけ DIFFERS (`patent-negative` の 201 は 1.1 倍にしたため)、ほか 12 課題は same。
  採点役 `Explore` 2 体: `expense-negative` 6/6 + 共通 4/4、`patent-negative` 6/6 + 共通 4/4。
- 記録だけ (採点役の所見、前からのもの): DEBIT NOTE の通知が「Invoice issued」と書く / CREDIT NOTE の通知に「Invoice date」「invoices of the companies」が残る /
  通知は `-¥45,678`、PDF の 1 ページ目は `¥45,678` / CREDIT NOTE にも Payment Terms が出る (見本どおり) / 2 ページ目の日本語の科目名と `HOMS-J※` は Node の PDF テキストに出ない (canvas)。
- ゲート: 1 `tsc`・`build` 通過、lint は変えたファイルで指摘なし / 2 後退なし / 3 失敗 12 → 0 / 4 全条件合格 / 5 採点は 2 体で約 9.0 万トークン (1 課題あたり約 4.5 万、r7 の約 4 万の 1.11 倍)、生成は 14 課題で約 1.5 秒。
- 見た目は未確認: `build-pdf.ts` の 2 ページ目にマイナスの Claim amount が載る。CREDIT NOTE の PDF を 1 枚、経理の見本 (橋本さんの HOMT の 2 ページの請求書) と見比べるまで「未確認」。

## 2026-12-03 r9 - 条件「請求書作成についてテストして。マイナス金額についてもお願い」

- 読み方: 常設 14 課題で請求書作成の全体を回して後退を見る。マイナスは、まだ課題の無い形を新しい課題で足す (直すのは失敗が出たときだけ)。
- 新しい課題 2 つ (すべて架空):
  `expense-negative-marked` (`※` 付きの会社 `HOMS-J※` がマイナスで、シートの合計 -255,000 もマイナス / `請求_立替研究` の Claim amount がマイナス → その分だけ断って警告、経費は発行) /
  `patent-allocation-negative` (Patent (New Business) のブロック全体がマイナス → 配賦の 2 ページ目付きの CREDIT NOTE 2 枚。HLAO は既定の DEBIT NOTE より CREDIT NOTE が優先)。
  受け入れ条件 6 行と同じ内容の `expect` と `checks` を書いた。
- 検査が空振りしないことを確かめた (改変して戻した): 経費の CREDIT NOTE から 2 ページ目を外す → `expense-negative-marked` 5 件・`expense-negative` 5 件で落ちる。
  2 ページ目の金額を `¥-` の形に戻す → `patent-allocation-negative` 9 件・`patent-negative` 3 件で落ちる。
- 結果 (`r9`): 16 課題、機械の判定の失敗 0。`compare.mts r8 r9` は既存 14 課題すべて same (後退なし)、新しい 2 課題だけ採点。
  採点役 `Explore` 2 体: `expense-negative-marked` 6/6 + 共通 4/4、`patent-allocation-negative` 6/6 + 共通 4/4。
- 直したこと: なし (失敗が無い)。
- 記録だけ (採点役の所見。どれも受け入れ条件の外で、r7・r8 から繰り返し出ているものを含む):
  - 通知の文言: DEBIT NOTE を「invoice」と呼ぶ (r7・r8・r9) / CREDIT NOTE の通知に「Invoice date」「not a real invoice notice」「invoices of the companies」が残る (r8・r9)。
    メールの体裁を変える直しなので、手順どおり利用者に案を示して聞く。
  - 通知は `-¥400,000`、PDF の 1 ページ目は `¥400,000` (r8・r9)。CREDIT NOTE にも Payment Terms が出る (見本どおり)。
  - 2 ページ目の一覧で `HOMS-J※` の名前が Node の PDF テキストに出ない・日本語の科目名が出ない: `※` と日本語は画面ではブラウザの canvas で画像にして描く (評価では描かない)。r3 から既知。画面の Preview で確かめる。
  - `請求_立替研究` のマイナスの警告文「is not made until this is fixed」は、本当にマイナスの月なら「直す」ものではない。CREDIT NOTE にするかは TODO のまま。
- ゲート: 1 `tsc` 通過 (アプリのコードの変更なし) / 2 後退なし / 3 対象なし / 4 新規 2 課題 全条件合格 / 5 採点は 2 体で約 9 万トークン (1 課題あたり約 4.5 万、r8 と同じ)、生成は 16 課題で約 2 秒。

## 2026-12-09 r10 - 条件「エクセル読み取りと Invoice 発行についてレビューして」

- 読み方: 常設 16 課題で Excel 読込〜番号〜PDF〜通知〜発行の確認の全体を回して後退を見る。課題の無かった「`請求_立替研究` のフィルタで隠れた行」(経理の所見 2026-12-09、修繕費が 2 ページ目に出ていた) を新課題で足す。
- 新しい課題 `rd-hidden-row` (架空。連番 801 から): `zero-hidden` (隠れた行が 0 円 → 2 ページ目に出さない) / `amount-hidden` (隠れた行に金額 → HOMT だけ断って警告、経費は発行) /
  `zero-shown` (同じブックで行を隠さない → 0 円の行も出る = 「0 円だから」でなく「隠れているから」省く、の確認)。評価用に `evals/lib/workbook.ts` の `makeWorkbook` が行の非表示 (`hiddenRows`) を作れるようにした。
- 直す前 (`r10-before`、`src/lib/invoice` を戻して実行): 失敗 14 件 (層は Excel 読込: 行の非表示を読んでいない)。直した後 (`r10`): 0 件。
- 直したこと: `xlsx-sheet.ts` に `isRowHidden`、`rd-reimbursement-sheet.ts` が隠れた行を省く (金額ありなら断る)。課題を作った時に自分で月を FY2027 (4 月) にしてしまい落ちたのは課題の誤りで、直した。
- 結果: 17 課題、機械の判定の失敗 0。`compare.mts r9 r10` は既存 16 課題すべて same (後退なし)。採点役 `Explore` 1 体: `rd-hidden-row` 6/6 + 共通 4/4。
- 記録だけ: PDF テキストに 2 ページ目の日本語の科目名が出ない (canvas で描く、前から)。
- ゲート: 1 `tsc`・`build` 通過 / 2 後退なし / 3 失敗 14 → 0 / 4 全条件合格 / 5 採点は 1 体 (新課題のみ)、生成は 17 課題で約 2 秒。
- 見た目は未確認: `build-pdf.ts` は触っていない。ただし修繕費の行が消えた PDF を、経理の HYM1AC2026-291 と見比べるまでは画面・PDF の見た目は未確認。

## 2026-12-10 r11 - 条件「Expense(GA) のエクセルシートからの請求書発行を 5 つ以上のパターンでレビュー」

- 読み方: 一般管理費 (`/invoices/ga`、シート `請求`) の Excel 読込 → 番号・日付 → 2 ページの PDF → 通知 → 発行の検査を、架空の Excel の 6 パターンで確かめる。
- 課題 6 (新規。すべて常設): `ga-normal` / `ga-credit-note` / `ga-layout-shift` / `ga-refusals` / `ga-dates-codes` / `ga-large`。採点役 `Explore` 6 体 + 直した `ga-refusals` の再採点 1 体。
- 結果 (採点役): 5 課題は全条件合格。`ga-dates-codes` は条件 4 が不合格 (2 ページ目の一覧の `HOMS-J※` の名前が PDF テキストに無い)。層は評価の仕組み: `※` を含む文字はブラウザの canvas で画像にするので Node では描かれない。
  `rasterizeText` に `HOMS-J※` が渡ることは確かめた。画面での見た目は未確認。
- 直したこと 1 件: 断るメッセージに直すセル・会社が無かった (`company-twice` ほか)。`ga-sheet.ts` が会社の行とセル番地を言う。検査は `ga-refusals` の `expect` (前 → 後: 5 → 0)。直す途中の `I13` は検査側の誤りで、`I9` に直した。
- 記録だけ: DEBIT NOTE の通知が「Invoice issued」/ CREDIT NOTE の通知は `-¥` で PDF の 1 ページ目は符号なし (どちらも前からの通知の仕様、TODO にある) / 2 ページ目に他社の金額が出る (見本どおり) / 2 ページ目に請求書番号が無い (見本どおり) /
  架空シートの Ratio (A)(B) は本物の配賦率ではなく会社の合計の割合 (課題の作り。0〜1 の外の比率は空欄になる) / `department-renamed` のメッセージは列だけで行を言わない。
- ゲート: 1 `tsc`・`build` 通過 / 2 後退なし (既存 17 課題の機械の判定の失敗 0) / 3 失敗 5 → 0 / 4 **未達** (`ga-dates-codes` の条件 4) / 5 採点は 7 体で約 37 万トークン (1 回あたり約 5.3 万、r10 の約 4.5 万の 1.2 倍)。事前の見込み 20 万の 1.5 倍を超えたが、止めて確認せずに再採点した。
- 見た目: 2 ページ目は見本 `General Administration Fees_202611.pdf` と並べて、部署 12・A/C 45 行でも 2 ページに収まることを Node の描画で確認。日本語の科目名と `※` の行は画面で未確認。

## 2026-12-10 r12 - 条件「Expense(GA) の Excel にあと 5 パターン (表記揺れ含む)」

- 課題 5 (新規): `ga-label-variants` / `ga-company-variants` / `ga-sheet-names` / `ga-text-figures` / `ga-structure-variants`。連番 661〜。採点役 `Explore` 5 体 + `ga-text-figures` の再採点 1 体。
- 直す前 (`g12-before`): 機械の判定の失敗 9 件。うち 8 件は製品 (全角の会社コード `ＨＯＧＶ` が未登録になり発行されない / 全角と半角の同じ会社 2 行を断らない / 全角の `ＴＯＴＡＬ` で読めず、別の行のせいにする)、1 件は検査の期待の誤り (`table-text` はセル `H11`)。
- 直したこと: (1) 利用者の決定「直して読む」で、配賦一覧の会社名と `Total` の全角・半角とダッシュを直して読む (`typedLabel`、`summaryCode` も同じ)。`Total` が無いときは `Claim month` で一覧を打ち切り、直す列を言う。
  (2) 採点役の所見: 文字列のセルに「再計算して保存」と案内していた (3 件 + 2 件)。「holds text」とセルを言うようにした (検査 5 → 0)。
- 結果: 5 課題の受け入れ条件は全合格。常設 28 課題で機械の判定の失敗 0。`compare.mts ga3 g13` は既存の GA 6 課題すべて same。
- 記録だけ: 2 ページ目の `※` の行と `※` 付きの会社名は評価の PDF に出ない (canvas で描くため。r11 と同じ、画面で未確認) / 小文字で打った会社コードは 2 ページ目に打ったとおり出る (`hogv2`) /
  `part-text` のメッセージは「何の金額か」を言わない / 2 ページ目に他社の金額が出る (見本どおり)。
- ゲート: 1 `tsc`・`build`・触ったファイルの lint 通過 / 2 後退なし / 3 失敗 9 → 0、メッセージ 5 → 0 / 4 全条件合格 / 5 採点は 6 体で約 35 万トークン (1 回あたり約 5.9 万、r11 の約 5.3 万の 1.1 倍)。見込み 38 万以内。
- 利用者の決定 (2026-12-10): r12 の 5 課題は常設にする。`CLAUDE.md` の追加の 1 行もそのまま。
