# 現状調査レポート（会議FB反映前）

- 調査日: 2026-12-07
- 対象リポジトリ: `kutsuki-pharm-csv-analytics`（作業ツリー。HEAD は `11d386b`、FB反映の変更は**未コミット**で多数あり）
- 根拠資料: `01_議事録概要と出典.md` / `02_現状調査指示書_Cursor.md` / `03_アップデート指示書_Cursor.md`
- 関連の既存指示書: `docs/MTG_UI_BRIEF.md`（2026-10 に同趣旨の実装が進んでいる）

> **重要:** 本レポートは読み取りのみ。コード変更はしていない。  
> ただし作業ツリーには、議事録 A1〜C6 相当の実装が**すでに入っている**（未コミット）。下表の「実装状況」は HEAD ではなく**現作業ツリー**を見た結果。

---

## 調査0：全体構成

### 技術スタック

| 層 | 実体 |
|---|---|
| 生成 | Python（`src/phase*.py`, `src/viz/html_report.py`）→ 静的 HTML |
| 画面 | 静的 HTML + 共通シェル注入（`python3 -m src.apply_ui_shell`） |
| 対話 | ES modules（`docs/js/`）。状態は `store.js`（localStorage + URL クエリ） |
| チャート | Apache ECharts（CDN）。テーマは `docs/js/charts.js` |
| 地図 | Leaflet + 国土地理院タイル（`docs/js/pages/map.js` 61行付近） |
| スタイル | `templates/_sidebar.css` + `_theme_d.css`（D案が既定） |
| フレームワーク | React/Vue 等は**使っていない**（静的レポート＋薄い JS） |

### 画面一覧（見出し ↔ ファイル）

| ナビ名 | 画面上の見出し（h1） | HTML | 生成元 |
|---|---|---|---|
| データ探索 | データを絞り込んで見る | `docs/explore.html` | `src/build_explore.py` |
| 処方箋の流れ | 処方箋はどこから来ているか | `docs/phase1_flow.html` | `src/export_phase1_html.py` |
| 商圏とクリニック | 患者はどこに住み、どの医院に通っているか | `docs/phase2_catchment.html` | `src/phase2_catchment.py` |
| 来局率と成長余地 | 何が来局率を左右し、どこまで伸ばせるか | `docs/phase3_model.html` | `src/phase3_model.py` |
| 患者の定着 | 患者は定着しているか | `docs/phase4_retention.html` | `src/phase4_retention.py` |
| 施策の効果 | チラシや施策は効いたか | `docs/phase5_causal.html` | `src/phase5_causal.py` |
| 今後の見込み | この先の処方箋枚数はどうなるか | `docs/phase6_integrated.html` | `src/phase6_integrated.py` |
| 来院経路 | （pathways） | `docs/pathways.html` | `src/pathways.py` |
| 商圏マップ | 地図 | `docs/map.html` | `src/build_map.py` |

音声認識の読み替え（確定）:

| 会議での聞こえ方 | 正式名 |
|---|---|
| 来客率の成長予知／対局率と成長予知 | **来局率と成長余地**（Phase 3） |
| 証券とクリニック | **処方箋の流れ**／クリニック別の処方箋（Phase 1） |
| 受信（左上） | 現表示は **「データの範囲 2024年9月〜2026年7月」**（`PERIOD_LABEL`） |
| 距離と薬局 | **距離と来局**（Phase 2 `#distance`） |

### データ期間・読み込み

- 期間: `docs/data/dims.json` → `period.min=2024-09-02`, `period.max=2026-07-31`（最新月 **2026-07**）
- 探索用 JSON: `docs/data/{facts_monthly,totals_monthly,retention,dims,params,events}.json`
- 生CSVは `data/raw/`（読み取り専用・コミットしない）
- 加工: `data/processed/` → `src/export_explore_data.py` 等

### デザイントークンの有無

| 種類 | 場所 | 状態 |
|---|---|---|
| 系列色（隣の2院／それ以外） | CSS `--gate/#e39a6b`, `--nongate/#7aa6cc`（`_theme_d.css` 24行）／JS `themeColors()`／Python `src/viz/palette.py` | **共通化済み**（明度上げ済み） |
| 棒幅・線幅 | `docs/js/charts.js` の `BAR_V` / `BAR_H` / `LINE` | **共通化済み** |
| PNG（matplotlib） | `color_tokens` / `palette` 経由（**→ 04で統一**） | 済 |

---

## 調査1：期間フィルター・サイドバー

### 該当箇所

| 機能 | 場所 |
|---|---|
| フィルタ state | `docs/js/store.js`（`FILTER_KEY=kutsuki-explore-filters-v2`, `hydrate()`） |
| 期間バー UI | `docs/js/filters-ui.js` `ensurePeriodBar()` / `renderPeriodBar()` → `#period-bar` |
| サイドバー適用ボタン | 同 `fillRoot()` 末尾「この条件で表示」（約329行） |
| 左上ラベル | `templates/_sidebar.html` の `p.sb-period` ← `src/viz/sidebar.py` `PERIOD_LABEL` |
| 黄色チップ列 | `#explore-status`（`renderStatus()`） |

### 現状の挙動（作業ツリー）

- **デフォルト期間は最新1か月**（`from=to=periodMax`）。旧 localStorage は key v2 で無効化。
- 期間変更は**即時** `setFilters` + `flashResults()`。
- 区分・診療科・クリニック等は **draft →「この条件で表示」** で反映。
- サイドバー上部は「データの範囲 …」（データの全期間ラベル）。**選択中の表示期間ではない**。
  - **→ 04で変更**: 上部期間フィルターと同一 state の「表示期間」（選択中）を表示するよう更新。

### 変更の影響範囲

全ページのフィルタ連動チャート（`data-explore` / `[data-chart]` / `[data-map]`）。期間バーはこれらがあるページのみ表示。

### 見立て

| 項目ID | 難易度 | 実装状況 | 注意 |
|---|---|---|---|
| A2 最新1ヶ月 | S | **済** | テスト: `tests/js/store.test.mjs` |
| A1 期間を上部へ | M | **済** | 03 の「黄色エリアの間」≈ hero 下・`#explore-status` 上 |
| A4 左上を見やすく | S | **済（04）** | 選択中期間を表示。上部フィルターと連動 |
| A5 適用ボタン | M | **済** | 文言は「この条件で表示」 |

---

## 調査2：文字量の多いブロック

### 該当箇所

| ブロック | 場所 |
|---|---|
| まとめ（わかったこと／判断／今月やること…） | `HtmlReport.takeaway()` → `<details class="takeaway">`。既存 HTML は `templates/_sidebar.js` `wrapTakeaway()` で包み直し |
| 専門家向けの詳細 | `details.expert`（生成時から折りたたみ） |
| 図の読み方 | `.fig-explain` → `_sidebar.js` が `button.info-tip` に変換 |

### 現状

- takeaway は初期**閉じ**、「結果を見る」+ トーンチップのみ表示。印刷時は開く。
- 図の読み方はⓘホバー／タップ。例外: Phase2 `map-insight`（本文のまま）。

### 見立て

| 項目ID | 難易度 | 実装状況 |
|---|---|---|
| A3 Collapsible | M | **済**（`<details>`。03の独立 `Collapsible` 部品ファイルは無いが同等） |
| C1 InfoTooltip | M | **済**（DOM変換方式。独立 `InfoTooltip` モジュールは無し） |

---

## 調査3：グラフのビジュアル

### 色・幅

- JS 既定: `BAR_V.barMaxWidth=32`, `LINE.width=3`, `symbolSize=7`（`charts.js`）
- 系列色: 橙 `#e39a6b` / 青 `#7aa6cc`
- KPI: `good`=緑系 / `bad`=赤系 / それ以外=白地枠（`_theme_d.css`）。`caution`→bad 寄せ、`chance`→色なし

### 前年比 +57%

- `src/phase6_integrated.py` KPI「前年同期比」→ `tone="good" if yoy > 0 else "bad"`（作業ツリーで修正済）

### 残課題

- ~~`src/phase1_flow.py` / `src/phase5_causal.py` に `COLOR_GATE` 直書き~~ → **04で `color_tokens` 参照に変更**
- 03 の P4「上がると良い指標か」を渡す汎用関数は**未分離**（呼び出し側で tone を直指定）

### 見立て

| 項目ID | 難易度 | 実装状況 |
|---|---|---|
| B1 明度 | S | **済**（CSS/JS/palette。一部 PNG 生成元は未統一） |
| B3・B4 棒・線 | M | **済**（ECharts）。距離帯複合は折れ線太め |
| B5 棒を細く | S | U-7 の `BAR_V` 適用で対応済 |
| B6 ポジ／ネガ | M | **概ね済**。P4 ユーティリティ単体は未作成 |

---

## 調査4：クリニック別ランキング・コメント

### ランキング

- `docs/js/pages/explore.js` `RANK_N = 10`（スライダー削除済）
- 11位以下を「その他」にまとめる処理は**無し**（上位10のみ表示。全件は明細表）

### コメント切替（C4）

- Phase1: `#top-n-toggle`（1/2/3/5）、`#top-share-note`
- 計算: `docs/js/pages/inline-charts.js` `updateTopShareNote()` / `topShareN`（**初期値 2**）
- 文言はフィルタ後の集計から生成

### 見立て

| 項目ID | 難易度 | 実装状況 | 要確認 |
|---|---|---|---|
| B2 トップ10 | S | **済** | 「その他」集約は未実装（03は任意） |
| C4 上位切替 | M | **済（04）** | 選択肢1/2/3/5・初期値2（`DEFAULT_TOP_N`）。03のデフォルト5案は外販向けに定数変更可 |

---

## 調査5：来局率と成長余地（スライダー）

### 該当箇所

- 画面名: **来局率と成長余地**（`phase3_model.html`）
- 見出し: 「条件を動かして試す」`#growth-simulator`（`sim-wide`）
- 計算: `docs/js/simulator.js`（ロジック非変更）
- 代表シナリオ横棒: 本文から外し、`details.expert` 内へ移動済

### 見立て

| 項目ID | 難易度 | 実装状況 |
|---|---|---|
| C2 横棒削除＋拡大 | M | **済** |
| D5 項目名 | S | **済**（「隣の2院（はせがわ）の増減」等） |

---

## 調査6：患者定着

### 指標

- 90日再来: 初回から90日以内の再来（`src/phase4_retention.py` `RETENTION_DAYS=90`）
- 診療科: `clinic_master` 経由で初回クリニックに紐づけ可能
- 処方箋単価: 生データに無し → `config/benchmarks.yaml` の仮値

### 売上セクション（C5）

- `#value`「定着の価値（売上でみる）」
- 全体／診療科別タブ、売上ON/OFF
- 取りこぼし定義（現行）: `(基準LTV − 1人あたり観測売上) × 人数`
- 03の案: `(目標定着率 − 実定着率) × 患者数 × LTV` → **式が異なる**
- **→ 04で変更**: A（LTV差分）／B（定着率差）を切替試作。初期は A。`benchmarks.yaml` に `target_retention_rate` を追加。

### 見立て

| 項目ID | 難易度 | 実装状況 | 要確認 |
|---|---|---|---|
| C5 試作 | L | **済（04・切替試作）** | A/Bどちらを採用するかは北川さんと決定。厚労省資料は未受領（北川） |

---

## 調査7：明細・CSV

### 該当箇所

- `docs/js/pages/explore.js` `openCsvPanel()` / `downloadMeisai()`
- 期間選択パネル、月ごと分割、UTF-8 BOM、`meisai_YYYYMM-YYYYMM.csv`
- サイドバー反映済みフィルタに従う。5件未満秘匿は画面と同じ `rowMatches` 経路

### 見立て: C3 → **済**（S〜M）

---

## 調査8：地図・距離

### 該当箇所

- Leaflet + 地理院淡色（`docs/js/pages/map.js` 61行）。標準／OSM 切替あり
- Google Maps 差し替えフックはコメントレベル（段階C・スコープ外）
- 示唆文: Phase2「この地図から言えること」（`map-insight`、吹き出し化除外）
- 配布候補メッシュ濃淡: **未実装**（D8・スコープ外）

### 見立て: C6 → **済**（本文厚め）。D6/D8 は触らない

---

## 調査9：触らない箇所

| ID | 場所 | 備考 |
|---|---|---|
| D1 施策の効果 | `phase5_causal.html` | 現状維持。U-8 色のみ触っている可能性 |
| D2 予測式 | `phase6` / `simulator.js` | 変更しない |
| D3 処方箋の流れの図種 | Phase1 月次 | 棒のまま保留 |
| D7 AI窓口 | 未実装 | 差し込み候補は各ページ takeaway 下 or サイドバーフッタ |

---

## 項目別の変更難易度一覧（＋実装状況）

| ID | 内容 | 難易度 | 作業ツリー |
|---|---|---|---|
| A1 | 期間を上部へ | M | 済 |
| A2 | 最新1ヶ月 | S | 済 |
| A3 | 説明折りたたみ | M | 済 |
| A4 | 左上期間表示 | S | **済（04）** |
| A5 | 適用ボタン | M | 済 |
| B1 | 色の明度 | S | **済（04）** ベース色を `color_tokens.py` に集約 |
| B2 | ランキング10 | S | 済 |
| B3/B4 | 棒・線統一 | M | 済 |
| B5 | 棒を細く | S | 済 |
| B6 | ポジ／ネガ | M | 概ね済 |
| C1 | インフォ | M | 済 |
| C2 | スライダー拡大 | M | 済 |
| C3 | CSV期間DL | M | 済 |
| C4 | 上位1/3/5 | M | **済（04）** 初期値2 |
| C5 | 定着×売上 | L | **済（04）** A/B切替試作 |
| C6 | 地図の文章 | M | 済 |
| P1〜P4 | 共通部品ファイル化 | M | **未分離**（同等機能は散在） |

---

## 共通化すべき部品の提案（03フェーズ1との対応）

| 03 | 現状の実体 | 提案 |
|---|---|---|
| P1 チャートトークン | `charts.js` + `_theme_d.css` + `palette.py` | 追加分離より、**3箇所の値をコメントで同期規約化**で足りる |
| P2 InfoTooltip | `_sidebar.js` の DOM 変換 | 新規画面が増えるなら module 化。現状は十分 |
| P3 Collapsible | `<details class="takeaway">` | 同上 |
| P4 ポジ／ネガ | CSS `.kpi.tone-*` + 呼び出し側 tone | `toneFromDelta(delta, higherIsBetter)` を `charts.js` か小ファイルに切り出すと B6 が明確 |

---

## 要確認事項リスト

1. ~~**副田**: C4 初期値~~ → **04で確定**: 初期値2・選択肢1/2/3/5  
2. ~~**副田**: C5 取りこぼし式~~ → **04で確定**: A/B切替試作（初期A）。最終採用は北川さんと決定  
3. ~~**副田**: A4 期間表示~~ → **04で確定**: 選択中の期間を表示  
4. **北川**: 厚労省資料の受領（`benchmarks.yaml` 差し替え）  
5. **北川**: CYO サンプル（本ダッシュボードとは別タスク）  
6. ~~色コード~~ → **04で確定**: ベースは `GATE_BASE`（`color_tokens.py`）。淡色は LIGHT トークン  
7. Phase PNG 再生成は `color_tokens` 参照後に必要なら実施  

---

## ローカル起動・スクショ手順

```bash
# 依存は requirements.txt 想定。静的サイトなので簡易サーバで閲覧
cd /path/to/kutsuki_pharm_csv-analytics
python3 -m http.server 8000 --directory docs
# ブラウザ: http://localhost:8000/explore.html など

# UIシェル再注入（JS/CSS 正本は docs/js と templates/）
python3 -m src.apply_ui_shell
python3 -m pytest -q
node --test tests/js/*.mjs
```

スクリーンショット保存先（03指定）: `docs/meeting-feedback/screenshots/`（ディレクトリ作成済・中身は未）

主要URL（GitHub Pages）:

- https://keeeeei-soeda.github.io/kutsuki-pharm-csv-analytics/explore.html
- https://keeeeei-soeda.github.io/kutsuki-pharm-csv-analytics/phase3_model.html
- https://keeeeei-soeda.github.io/kutsuki-pharm-csv-analytics/phase4_retention.html

---

## アップデート着手時の推奨順（03との差分だけ）

作業ツリーの大半は既に A1〜C6 相当。**これからやるなら残差分に絞る**:

1. A4 左上表記の方針確定 → 実装  
2. C4 初期値の確定  
3. C5 取りこぼし式の確定（必要なら修正）  
4. Phase1/5 の旧色直書き除去 + 必要なら PNG 再生成  
5. （任意）P4 ユーティリティ切り出し、スクショ保存、項目単位コミット整理  

CYO（03付録）と Google Maps（D6）は本レポートの更新スコープ外。
