# tab-mismatch-expense

「Expenses (paid on behalf)」のタブに、ほかのタブ用の Excel を入れたとき、どのタブの Excel かを伝えて断る。入力は架空の Excel 4 つ (金額・会社は作り物)。
- `right-tab`: このタブ用の Excel (読める)
- `patent-file`: 「Patent & R&D」用の Excel
- `ga-file`: 「Expenses (GA)」用の Excel
- `unrelated`: どのタブにも合わないシート名だけの Excel

## 受け入れ条件

1. `right-tab` は読めて、請求書ができる (期待の行どおり)。
2. `patent-file` は読込を断り、英語の文で「Patent & R&D」のタブ用のファイルだと名指しする。請求書は 0 枚。
3. `ga-file` は読込を断り、英語の文で「Expenses (GA)」のタブ用のファイルだと名指しする。請求書は 0 枚。
4. `unrelated` は断り、シート名 `請求_出向者立替費用` が無いことを英語で言う。
5. 条件の確認: 断った 3 つのどれでも請求書が 1 枚もできていない (間違ったタブの読込で番号を使わない)。
