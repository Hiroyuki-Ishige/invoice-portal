# TODO / 開発計画

最終更新: 2026-11-26

現状: 立替費用と Patent & R&D の Excel から請求書を発行・保存・取消し、完了通知メールを送るところまで動く。
本番は `https://invoice-portal-app.vercel.app` (GitHub 連携、`main` への push で自動デプロイ)。

## 1. あなたの操作・判断を待っているもの

実機でしか確かめられないもの
- [ ] **(2026-12-02) Admin > Setup > Invoice tables の Update を押す**: `hi_title` に CREDIT NOTE を足し、`hi_statement` の上限を 4,000 → 20,000 にする。押すまで CREDIT NOTE と R&D の 2 ページ付きは保存できない
- [ ] **(同) 9 月の HOMT の R&D と R&D (New Business) の CREDIT NOTE を発行し直す**: Excel を読み直すと 7 枚すべてを発行し直してしまう (一部だけ発行する仕組みが無い)。テスト中なら取消して全部やり直すか、どうするか決める。失敗した分の番号 (221 と思われる) は欠番
- [ ] **(同) HOMS の宛先を Admin > Mail Notifications で設定** (橋本さんの所見の「HOMS にメールできない」は設定の不足)
- [ ] **(同) CREDIT NOTE の PDF を見本 HYM1AC2026-162 と見比べる**
- [ ] **パスワード付き Excel** (開くパスワード) を Expenses と Patent & R&D の両方で読み込む。ダイアログが出て開けるか
- [ ] **堅牢化した Excel 読み取り** を、実際の立替費用・特許研究費用の Excel で確かめる (いつもと同じ会社・金額・合計か)。2026-11-26 にシート名の揺れと列・行のズレも受け付けるようにしたので、その分も (シート名を少し変えた・列を挿入したコピーでも同じ結果か)
- [ ] **発行後の Saved invoices** (2026-11-26 修正): 本番で Issue invoices を押したあと、ページを再読込しなくても一覧に出るか
- [ ] **特許・研究費用のマイナスの行** (同): 9 月分のような Excel で、マイナスの行だけ警告になり、残りの請求書が発行できるか
- [ ] **完了通知メール** を、宛先を自分にして 1 通送る。体裁、添付 PDF、Outlook での見え方、Invoice Portal へのボタン
- [ ] User ロールで、割り当てた会社の請求書だけが見えること (割り当てていない会社は見えないこと)
- [ ] `/guide/mfa` を、サインアウトした状態で開けること。IT 部門に、手順が会社の設定と合っているか見てもらう

決めてほしいもの
- [ ] **通知メールの `[TEST]` を外す時期** (`src/lib/notify/invoice-notice.ts` の `NOTICE_TEST_MODE` を `false` にする)
- [ ] **IIR-Admin (値 4) のユーザー** が残っていないか。いれば User に移すか (今はどの画面も開けない)
- [ ] **既存の User に会社を割り当てる** (User Management の Companies)。割り当てがない User は請求書が見えない
- [ ] `hi_entityaccess` に **CAPEX 時代の拠点コード** (V1、HLAO など) が残っていないか。同じ文字列の会社コードがあると、閲覧権として効く
- [ ] **年度付きのシート名の扱い** (2026-11-26 のレビューの提案): 正式名のシートが無く `請求_出向者立替費用 FY2025` だけがあると、警告を出して読む (前年度の金額で発行する余地)。「名前の年度と請求月の年度が合わなければ断る」に絞るか
- [ ] **マージ済みの作業ブランチの削除** (ローカルとリモート)。許可があれば消す

承認待ち
- [ ] **Dataverse CLI (MCP) の管理者承認** (2026-11-16 依頼済み)。承認後 `/mcp` で dataverse を Reconnect
- [ ] PDF の保存先を決める (Dataverse のファイル列 / OneDrive / SharePoint)。OneDrive / SharePoint なら `Files.ReadWrite` / `Sites.Selected` の追加依頼が要る

## 2. 次にやる候補 (開発)

請求書まわり
- [x] **立替研究費の請求書** (2026-11-26 済み): `請求_立替研究` を /invoices で読み、HOMT の行と 2 ページ目を付ける
- [ ] **HOMS の取引先登録**: 既知の会社に足した (2026-11-26)。Admin > Customers の「Add them」を押せば登録される
- [ ] **2 ページ目の見た目を本物と見比べる** (eval r3 で判定できない部分): 経費・立替研究・R&D は見本の PDF どおりに作ったが、利用者の目で 1 枚ずつ確認していない。Patent は見本が無く、シートの並びどおりに作った (見本の PDF があれば合わせる)
- [ ] **評価で日本語・`※` が見えない** (eval r3): 2 ページ目の日本語の科目名と `※` はブラウザの canvas で画像にして描くので、Node の評価の PDF テキストには出ない。描画の確認は画面 (Preview) だけ
- [ ] **User ロールが 2 ページ目で他社の金額を見られる** (/cp review 2026-11-26、Low): 経費と Patent の 2 ページ目は全社分の一覧。紙の明細と同じなので現状のまま。隠すかを決める
- [ ] 経費の行が 0 件で `請求_立替研究` だけある月は、/invoices の経費のブロックが見出しと合計 ¥0 だけになる (見た目だけ)
- [ ] **Excel 読込のレビューの小さな提案** (2026-11-26): 特許側の請求月のラベルが通常の列に無いとき、数を確かめずに一番左を使う (2 シートの月の照合があるので実害は小さい)。特許の 2 つの見出しが同じ列に縦に並ぶと、上を通常分・下を New Business と読む (説明は「左右で見分ける」)
- [x] **マイナスの請求の扱い** (2026-12-02 済み): 経理の回答どおり CREDIT NOTE (1 ページ、金額は符号なし) を発行する。立替費用・特許研究費用の両方
- [x] **CREDIT NOTE に 2 ページ目を付ける** (2026-12-03 済み): 経理のテストの所見 (橋本さん) で、請求書と同じ明細を付けた。2 ページ目は Excel どおりマイナス、1 ページ目は符号なし
- [ ] **CREDIT NOTE の文言** (eval r8 の所見): 通知に「Invoice date」「invoices of the companies」が残る、通知は `-¥` で PDF の 1 ページ目は符号なし、CREDIT NOTE にも Payment Terms が出る (見本どおり)。経理に聞いて直すか決める
- [ ] **`請求_立替研究` の Claim amount がマイナス**: まだ断る (経費は発行でき、警告になる)。CREDIT NOTE にするかは、実例が出たら決める。警告文「is not made until this is fixed」は、本当にマイナスの月には合わない (eval r9)
- [ ] **通知メールの表題の言い方** (eval r7〜r9 で繰り返し): DEBIT NOTE を「invoice」と呼ぶ、CREDIT NOTE の通知に「Invoice date」「not a real invoice notice」が残る。メールの体裁なので案を示して決める
- [ ] **一部だけ失敗したときの再発行**: 今は 3 件中 1 件が失敗すると Issue ボタンが「Issued」になり、失敗した分だけをやり直せない
- [ ] **合計の不一致・警告があるときの発行**: 今は表示だけで、発行は止めない。確認のダイアログを挟むか決める
- [ ] **取消日時を専用の列に** (`hi_cancelledat`、日時)。今は更新日時 (`modifiedon`) を取消日時として出している (取消以外で更新する機能を足すとずれる)
- [ ] 請求書の Draft 状態の使い道 (今は使っていない)
- [ ] **一覧の応答が大きくなる** (/cp review 2026-12-10、警告): `/api/invoices` の GET が `hi_statement` も返す。GA の分で 1 枚 約 10KB 増え、500 行で Vercel の 4.5MB に近づく。一覧の `$select` から外し、PDF の作り直しは `/api/invoices/[id]` の結果を使う (2 つを同じ変更で)
- [ ] 発行直後の手順 3 の通知画面は、下の一覧で取り消しても残り、取り消した請求書の通知を送れる (前から)
- [ ] Expenses (GA) の小さな所見 (eval r12): 小文字の会社コードは 2 ページ目に打ったとおり出る。配賦額が文字列のときのメッセージは、何の金額かを言わない
- [ ] **Expenses (GA) の画面確認** (2026-12-10): 見本の Excel を /invoices/ga に上げ、Preview で 2 ページ目の日本語の科目名と `※` の行を見る。Admin > Customers で HLAO・HOMS の「Expenses (GA)」の既定を DEBIT NOTE にする

メール送信画面・一覧の画面 (2026-12-17 の作業の残り。`main` `ce9d869` までは済み)
- [ ] **本物のデータで確かめる**: メール送信画面の「Add a registered user」の検索 (登録ユーザーだけが出るか)、追加した宛先での実送信、明細 PDF の添付 (自分宛に 1 通)。Mail Notifications の検索は、Editor ロールが `hi_invoiceuserprofile` を読めることが前提 (未確認。本人分しか出ないなら権限を見る)
- [ ] **768px・390px・ダークモードの確認**: 一覧の「More columns」、アイコンだけのボタンの吹き出し (Send / PDF / Detail / Attach は画面で未確認)、メール送信画面。ウィンドウの最小幅が 500px で、ブラウザの自動確認では 390px が測れない (実機か DevTools で)
- [ ] **送信画面の高さのずれ**: 読み込み中の枠 (`min-h-[25rem]`) と送信画面の高さは会社の数で違う。会社が多いと入れ替わりで一覧が少しずれる (1 社で約 5〜11px)
- [ ] **読み込み失敗のエラー文**: 明細の読み込みに失敗すると枠が消え、エラー文は枠のすぐ上に出る作り。画面で見えるかは未確認
- [ ] **メール送信画面の小さな所見** (/cp review): 追加ボタンと To/Cc 切替の `transition` が 0.3 秒の規則に揃っていない / 添付の合計の上限は `MAX_ATTACHMENT_BYTES` (約 2.7MB)。請求書と明細が大きいとその会社は送れず、画面の案内どおり Outlook から送る
- [ ] 検索の小さな所見: 検索の応答の順番の保護が無い (遅い応答が新しい入力を上書きしうる) / 登録ユーザー一覧を検索のたびに読む / 登録ユーザーの絞り込みは画面側だけ (保存 API は登録を確かめない) / 一覧の `useEffect(measure)` は毎回の描画で動く (`ResizeObserver` にするか)

権限・安全
- [ ] **User の会社の制限を Dataverse 側でも行う**: 今はアプリの制限。`Invoice Portal Reader` は全社を読めるので、Dataverse を直接呼べる人は全社分を読める。完全に分けるにはビジネスユニットか所有チーム
- [ ] 一括取消・通知の小さな指摘: 検索で隠れているチェック済みも取消対象になる点、16px のチェックの押しやすさ、スーパー管理者の取消ボタンの扱いの食い違い

整理
- [ ] ユーザー移行 (`migrateRetiredRoles`) の ID 検査を共通の `validateUUID()` にそろえる。一度に 500 行までの上限
- [ ] **`.claude/rules/`** の CAPEX 時代の画面例 (Budget table など) を請求書向けに読み替える・削る。`dataverse.md` の表も CAPEX のもの
- [ ] コード内に残る CAPEX 由来の部品 (承認ステップ `approval-steps.ts`、`add-column.ts` のソリューション名、`checkMayDeleteEmptyItems` など) の整理
- [ ] 390px 幅のスマホ表示、日本語入力 (IME)、ダークモードを新しい画面 (User Management、Preview、一括取消、通知の宛先選択) で確認する

## 3. 完了したもの (2026-11 の主なもの)

- [x] 請求書の保存・自動採番・一覧・PDF 再生成・取消 (Dataverse)、Patent & R&D の請求書
- [x] 本番デプロイ (Vercel `invoice-portal`)、URL `invoice-portal-app.vercel.app`、Entra のリダイレクト URI
- [x] ロールを Admin / F&A Admin / User の 3 つに、User Management を作り直し (登録だけ / 登録して招待メール、招待メールのプレビュー、アプリ URL のコピー)
- [x] Dataverse の権限を Entra グループ方式に (`Invoice Portal Editor` / `Reader`)、Admin マニュアル (`docs/admin-manual.md`、画面の Admin Guide)
- [x] MFA 設定ガイド (`/guide/mfa`、英語・日本語、図つき)、招待メールと通知メールからリンク
- [x] ひし形のローディング、Cancelled 請求書の別の箱、一括キャンセル、作成日時・取消日時の表示
- [x] Review の表の Preview (発行前は見本)、発行後の Issue ボタンの無効化
- [x] 完了通知メールのプレビューと `[TEST]` 表示、送信先 (会社・アドレス) の選択、二重送信の防止
- [x] User は割り当てられた会社の請求書だけ見える (サーバー側で絞る)
- [x] Excel 読み取りの堅牢化 (請求月をラベルで探す、空白行を越える、合計が無いときの警告)
- [x] パスワード付き Excel をブラウザ内で復号して読む (パスワードは送信・保存しない)
- [x] 画面に残っていた CAPEX 時代の文言 (Role Permissions の説明、ユーザー削除の確認文) を請求書向けに修正

## 4. Claude の道具 (`.claude/`) の積み残し

- [ ] **Playwright MCP (`playwright-test`) の設定が無い**: `.mcp.json` も `@playwright/test` も無いので、playwright の 3 担当
  (generator / healer / planner) は動かない。テストを入れると決めたときに、`.mcp.json`・`playwright.config.ts`・`e2e/` を足す。
  足すときは、ブラウザを専用プロファイルで起動する (普段の Chrome や SSO を使うと、サインインして本物の Dataverse・Graph に届く)
- [ ] **`/cp` に `allowed-tools` を付けていない**: `Bash(git push:*)` は前方一致で `--force` まで許すため。
  `--force` / `--no-verify` / `reset --hard` を使わない決まりは、文書 (`cp.md`) に書いてあるだけ
- [ ] `~/.claude/settings.json` (利用者全体の設定) で、healer の書き込み制限 (hook) と `Agent(...)` の名前の絞り込みが効くかを一度試す
- [ ] `/review-code-invoice-portal` を `-all` で実際に回したことが無い。21 体の分け方が妥当かを、最初に回したときに確かめる

## 進め方

- 作業はブランチで行い、完了したら `main` にマージする。
- Dataverse のテーブル作成・変更は、実行前に必ず本人へ確認する。
- テストフレームワークはない。ロジックは使い捨ての `.mts` で確かめて消す。
- 完了した機能は CLAUDE.md の「状態」にも書く。
