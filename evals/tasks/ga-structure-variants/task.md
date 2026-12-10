# ga-structure-variants

シートの作り方の違い。架空の Excel (HOGV 630000 / HOGV2 315000)。連番は 701 から。
- `no-title`: 表題のセルが無い
- `blank-row`: 配賦一覧の 2 社の間に空行がある
- `extra-columns`: 部署の右に社内用の列 (`%`、`HOGV Expatriates`) がある
- `unused-rows`: A/C 表の下に、コード 0・金額 0 の未使用の数式行がある
- `spacer-column`: `Ratio (B)` と部署の列の間に空の列がある

## 受け入れ条件

1. `no-title`・`blank-row`・`extra-columns`・`unused-rows` は HOGV 630000・HOGV2 315000 の 2 枚ずつで、`warnings` は空。
2. 4 つとも 2 ページ目に表題 `General Administration Fees` が出る。社内用の列 `Expatriates` と、未使用の行は出ない。
3. `spacer-column` は読込を断り、請求書は 0 枚。部署の列が読めないことが英語で分かる。
4. 条件の確認: 成功した入力は請求書の作成と発行の確認 (`issueCheck` が `"ok"`) まで通っている。
