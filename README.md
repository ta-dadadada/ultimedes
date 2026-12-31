# ULTIMEDES

多角形近似から超越数へ —— **Go WebAssembly による本物の CPU 計算**で円周率 $\pi$ を1桁ずつ切り拓く、1〜2時間完結のミニマル数学インクリメンタルゲームです。

- 企画スライド：[docs/slides.html](./docs/slides.html)
- 開発・エージェント協業ガイド：[AGENTS.md](./AGENTS.md)

## 特徴
- **記録を共有**：小数点以下が1桁確定すると、ヘッダーから記念画像（PNG）の保存、投稿文のコピー、X・Blueskyの投稿画面への移動ができます。画像は投稿画面で添付してください。
- **黒板・精密製図のビジュアル**：内接・外接多角形の挟み撃ちと「無限ズーム」、級数の振動収束、FFT 光の環、そして真円と「$\pi$」の1文字へ帰るエンディング。
- **本物の CPU 計算（Go Wasm + Web Worker）**：多倍長演算と基本演算カウンタ（Ops）を裏で実計算。
- **Ops × FLOPS の2軸設計**：序盤〜中盤は歴史的な計算機の `Ops/s` 上限でスロットリングされ、Phase 4 の「2026年 現代ラップトップ」解放でリミッターが外れ、目の前のマシンの実CPU性能が解き放たれます。

## 開発コマンド

```bash
npm install
npm run dev          # Go Wasm をビルドして Vite 開発サーバーを起動
npm run build:wasm   # Go -> public/pi.wasm をビルド
npm run test:wasm    # Go 計算エンジンの単体テスト
npm run typecheck    # TypeScript 型チェック
npm run build        # 本番ビルド（Wasm + 型チェック + Vite）
```

## Cloudflare への公開準備

Workers Static Assets で `dist/` だけを配信する。計算とセーブはブラウザ内で完結する。Cloudflare は Free プランを使い、GitHub Actions は無料枠内で運用する。非公開リポジトリでは Actions の予算と超過時の利用停止設定を確認する。

### 公開せずに検証する

CI では Node.js 24 と Go 1.27.5 を使用する。Go 1.24 以降の `lib/wasm/wasm_exec.js` を Wasm のビルド時にコピーするため、生成された2ファイルは Git 管理しない。

```bash
npm ci
npm run test:wasm
npm test
npm run check:cloudflare  # 課金につながる設定の検査、本番ビルド、Wrangler のドライラン
npx wrangler dev --local # 任意。ローカル配信を確認し、Ctrl+C で終了
```

`wrangler.jsonc` に静的アセットの配信に不要な設定（`main`、`cache`、`observability`、各種バインディングなど）を加えると、課金を防ぐため `npm run check:billing` が失敗する。必要な場合は料金を確認し、`scripts/check-cloudflare-billing.mjs` の許可リストを更新する。

開発用の Shift+D は `npm run dev` で使える。本番ビルドでは無効にしている。
セキュリティヘッダー（CSP など）は `public/_headers` で設定する。`npm run dev` と `npm run preview` には適用されないため、確認には `npx wrangler dev --local` を使う。
固定名の HTML・Wasm・Go ランタイムは再検証し、ファイル名にハッシュを含む JS・CSS は1年間キャッシュする。

### 公開する時の手順

1. Cloudflare で workers.dev のサブドメインを確認し、同じアカウントに既存の `ultimedes` Worker がないか確認する。セーブはオリジンごとに分かれるため、告知前に正式な URL を決める。
2. GitHub の Settings → Environments で `production` を作り、Deployment branches を `main` だけに制限する。その Environment secrets に `CLOUDFLARE_ACCOUNT_ID` と、対象アカウントの Workers だけを操作できる `CLOUDFLARE_API_TOKEN` を登録する（リポジトリ全体の Secrets には登録しない）。GitHub Free の非公開リポジトリでは Environment secrets とブランチ制限を使えないため、代わりにリポジトリの Secrets へ登録する（main 限定はワークフローの条件だけで守られる）。Cloudflare 側で Git 自動デプロイは設定しない。
   - トークンのロールは、Worker を新規作成する初回だけ Workers Admin（Workers 全体）にする。初回の公開後は、対象を `ultimedes` だけ、ロールを Editor に下げる。
3. GitHub の Actions で Cloudflare → Run workflow を開き、ブランチに `main` を選び、「検証後に main を本番公開する」にチェックを入れて実行する。
4. 公開 URL で円周率の計算が進むことと、再読み込み後に進行が復元されることを確認する。Web Analytics を使う場合は公開先の確定後に別途設定し、`public/_headers` の CSP に計測用スクリプトと送信先の許可を追加する。

通常の push では公開しない。main 向けのプルリクエストとチェックなしの手動実行は検証のみ。公開条件は [ワークフロー](.github/workflows/cloudflare.yml) で管理する。

### 依存関係の自動更新

[Dependabot](.github/dependabot.yml) が npm と GitHub Actions の更新 PR を作り、main 向けの PR として上記の検証が自動で走る。マージと公開は手動で行う。

- GitHub の Settings にあるセキュリティ設定で、Dependabot alerts と Dependabot security updates を有効にする（脆弱性の修正 PR に必要）。
- Go 本体は対象外。Go のセキュリティリリース時は、ワークフローの `go-version` を手動で上げる。
