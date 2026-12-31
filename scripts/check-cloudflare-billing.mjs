// Cloudflare で意図しない課金が起きないよう、wrangler の設定を「静的アセットだけの配信」に固定する。
// 禁止リストでは今後増える有料機能を見落とすため、許可したキー以外はすべて失敗させる。
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { experimental_readRawConfig as readRawConfig } from 'wrangler';

const CONFIG_FILE = 'wrangler.jsonc';
const ALLOWED_KEYS = ['$schema', 'name', 'compatibility_date', 'workers_dev', 'preview_urls', 'assets'];
// run_worker_first と binding は Worker スクリプトの起動（課金対象）につながるため許可しない。
const ALLOWED_ASSETS_KEYS = ['directory', 'html_handling', 'not_found_handling'];
// 別の設定ファイルがあると、検査していない設定で公開されるおそれがある。
const OTHER_CONFIG_FILES = ['wrangler.json', 'wrangler.toml', 'cloudflare.config.ts'];

const root = resolve(process.argv[2] ?? '.');
const errors = OTHER_CONFIG_FILES.filter((file) => existsSync(join(root, file))).map(
  (file) => `${file} は使えません。設定は ${CONFIG_FILE} にまとめてください。`,
);

const { rawConfig } = readRawConfig({ config: join(root, CONFIG_FILE) });
for (const key of Object.keys(rawConfig)) {
  if (!ALLOWED_KEYS.includes(key)) errors.push(`${CONFIG_FILE}: "${key}" は許可されていません。`);
}
for (const key of Object.keys(rawConfig.assets ?? {})) {
  if (!ALLOWED_ASSETS_KEYS.includes(key)) errors.push(`${CONFIG_FILE}: "assets.${key}" は許可されていません。`);
}
if (!rawConfig.assets?.directory) errors.push(`${CONFIG_FILE}: "assets.directory" が必要です。`);

if (errors.length > 0) {
  console.error('Cloudflare の課金につながる可能性がある設定を検出しました。');
  for (const error of errors) console.error(`- ${error}`);
  console.error('意図した変更なら、料金を確認したうえで scripts/check-cloudflare-billing.mjs の許可リストを更新してください。');
  process.exit(1);
}
console.log('Cloudflare の設定は静的アセットの配信だけです。');
