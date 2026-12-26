<div align="center">

# Iki

<h3>AI リギングに対応した、オープンソースの Live2D 代替エンジン。</h3>

オープンなキャラクター形式、AI エージェントが動かせる自動リガー、Web ランタイム。すべて MIT ライセンスです。

<sub>息・生き・粋 — どれも「いき」</sub>

[English](./README.md) | 日本語 | [简体中文](./README.zh-CN.md)

[![@ikijs/engine on npm](https://img.shields.io/npm/v/@ikijs/engine?label=%40ikijs%2Fengine&color=cb3837&logo=npm)](https://www.npmjs.com/package/@ikijs/engine)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**[▶ ライブデモ：Stella に会う](https://zeikar.dev/iki/playground/)** · **[ブラウザでサンプルをリギング](https://zeikar.dev/iki/editor/?sample)** · **[AI で作る](#make-a-character-with-ai)** · **[自分のページで使う](#play-a-model)**

</div>

この文書は英語版 README の翻訳です。内容に食い違いがある場合は英語版を正とします。

<table align="center">
  <tr>
    <th colspan="3">Stella</th>
    <th colspan="3">Kuro</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/stella-picture.png" width="190" alt="ラベンダー色の髪でカーディガンを着た女の子の、完成した正面向きの絵。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/stella-rigged.webp" width="190" alt="同じイラストを Iki でリギングしたもの。辺りを見回し、話しながら体を揺らし、ウインクし、笑い、驚いて、目を閉じてぷいとそっぽを向き、ちらりとこちらを見て、最後は笑顔で機嫌を直します。" /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/kuro-picture.png" width="190" alt="黒髪で鈴付きの首輪をした猫耳の女の子の、完成した正面向きの絵。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/kuro-rigged.webp" width="190" alt="同じ絵を Iki でリギングしたもの。猫耳を伏せてむくれ、耳をぴんと立て、笑い、得意げな顔で話し、ウインクし、驚いて、ぎゅっと目をつぶって首を振り、ぷいとそっぽを向きます。" /></a></td>
  </tr>
</table>

<p align="center"><sub>どちらも完成した 1 枚絵から作りました。Nano Banana 3 が絵をレイヤーに分けて隠れていた部分を描き足し、Stella の開いた口、2 人の表情用の目、付け根まで描いた Kuro の耳も画像生成モデルが描きました。リギングはどちらも Iki の自動リガーによるもので、手作業のリギングは一切していません。Kuro の耳は専用のパラメータで動き、ぴんと立ったり、伏せたり、振り向きに遅れてついてきたりします。</sub></p>

<table align="center">
  <tr>
    <th colspan="3">Ember</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-picture.png" width="177" alt="内側だけが赤い黒のロングヘアで、ブレザーとプリーツスカートに編み上げブーツを合わせた女の子の、完成した正面向きの全身イラスト。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-rigged.webp" width="567" alt="同じ絵を Iki でリギングしたもの。全身とアップを並べています。足を地面につけたまま腰を動かして辺りを見回し、腰に手を当ててウインクし、笑い、スカートを揺らして踊り、驚いて、両手を腰に当ててぷいとそっぽを向き、最後は笑顔で機嫌を直します。" /></a></td>
  </tr>
</table>

<p align="center"><sub>全身キャラクターの Ember も完成した 1 枚絵から、もっと手間のかかる方法で作りました。Nano Banana 3 が絵をレイヤーに分け、リボンの後ろのシャツは画像生成モデルが描きました。レイヤーの手直し、スカートの切り出し、その下に隠れていた脚の描き足し、リボンとスカートの揺れの作り込みは、Claude が Ember 専用のスクリプトを書いて行いました。それ以外のリギングは自動リガーによるもので、足は地面についたまま腰と膝が動き、髪はばねで揺れます。いまは<a href="#describe-a-character">プラグインも全身キャラクターをこの方法で作ります</a>。この方法で作れたのは、まだ Ember だけです。</sub></p>

**Iki** は、VTuber のような動く 2D キャラクターを Web ページ上で再生します。キャラクターはまばたきし、視線を動かし、話し、顔を左右に向け、うなずき、髪も揺れます。MIT ライセンスの無料エンジンで、Live2D や [Inochi2D](https://inochi2d.com/) の代わりに使えます。AITuber（AI VTuber）や AI コンパニオン、Web アプリのアバターなど、AI が動かすキャラクターのために作られています。

自動リガーは、パーツ（顔、目、口、髪など）に分けたキャラクターを受け取り、それぞれが動くように組み上げます。レイヤーから形を計測する単純なジオメトリ処理なので、何もダウンロードせずにブラウザ上で動きます。AI は任意で、使う場合はキャラクターを描き、絵をパーツに切り分ける手助けをします。

手元にあるものに合わせて、次のどれからでも始められます。

| 文章ひとつ                                                                                                                              | 完成した 1 枚絵                                                                                                         | 手持ちのレイヤー                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| キャラクターを頼むと、画像生成モデルが[1 枚の絵として描き](#describe-a-character)、プラグインがそれをパーツに切り分けてリギングします。 | プラグインが[正面向きの絵をパーツに切り分け](#cut-a-picture-you-already-have)、各パーツに隠れていた部分も描き足します。 | パーツごとの PNG、または同じレイヤー構成のシンプルな PSD を[エディタで自動リギング](#auto-rig-layers-you-already-have)します。AI もインストールもアップロードも不要です。 |
| _必要なもの：_ Claude Code または Codex（AI コーディングアシスタント）と[プラグイン](#make-a-character-with-ai)                         | _必要なもの：_ Claude Code または Codex とプラグイン                                                                    | _必要なもの：_ ブラウザだけ                                                                                                                                               |

どの方法でも、できあがるのは 1 つの `.iki` ファイルです。テクスチャも含んだプレーンな JSON で、ファイルは作った人のものです（[形式について](./packages/format#the-model)）。WebGL ランタイムが[WebGL2 が動くどのブラウザでも再生](#play-a-model)し、アプリ側は口・視線・表情を動かします。私が作っている、話す AI キャラクターのためのフレームワーク [Charivo](https://github.com/zeikar/charivo) は、まさにそうしています。Charivo のライブデモでは [Twin](https://charivo.vercel.app/?character=twin) や [Mint](https://charivo.vercel.app/?character=mint) とチャット・音声・リップシンク付きで会話でき、[プレイグラウンド](https://zeikar.dev/charivo/playground/)では Stella の収録済みのセリフを聞けます。

ステータス：初期段階（0.x）で、頻繁にリリースしています（[まだできないこと](#what-it-is-not-yet)）。

<a id="make-a-character-with-ai"></a>

## AI でキャラクターを作る

[Claude Code](https://github.com/anthropics/claude-code) と [Codex](https://github.com/openai/codex) で使えるプラグインひとつで、頼んだキャラクターを描くことも、手持ちの絵を使うこともできます。どちらの場合も、絵をレイヤーに切り分けてリギングし、`.iki` モデルにします。いちばん手早いのは、Claude Code か Codex に次の 1 行を渡すことです。

```text
Read the README at https://github.com/zeikar/iki, install its plugin, then make me an Iki character: a girl with short silver hair, blue eyes and a black hoodie
```

プラグインは新しいセッションで読み込まれます。インストールが済んだら新しいセッションを始め、そこでもう一度キャラクターを頼んでください。自分でインストールする場合は、Claude Code で次を実行します。

```
/plugin marketplace add zeikar/iki
/plugin install iki@iki
```

シェルからなら `claude plugin marketplace add zeikar/iki` に続けて `claude plugin install iki@iki` です。Codex の場合は、`codex plugin marketplace add zeikar/iki` に続けて `codex plugin add iki@iki` を実行し、新しいセッションを始めます。プラグインにはほかに Node 22 以降と、Chrome・Edge・Chromium のいずれかが必要です（[前提条件](./plugin#prerequisites)）。

> [!TIP]
> **強くおすすめします：完成した 1 枚絵 → Nano Banana 3 → Claude Opus 5.6**
>
> 1. **完成した 1 枚絵**：無地の背景に描かれた正面向きのバストアップで、両目が開いていて、下まつ毛か下まぶたの線が描かれているもの。手持ちの絵でも、[プラグインに描かせた絵](#describe-a-character)でもかまいません。
> 2. **Nano Banana 3 がレイヤーを描く**：リクエストは絵全体に 1 回、目と眉に 1 回で、料金は合わせて約 US$0.80 です。課金を有効にした [`GEMINI_API_KEY`](https://ai.google.dev/gemini-api/docs/api-key) を、Claude Code を起動する前に環境変数に設定しておきます。絵は Google に送信されます。
> 3. **Claude Code と Claude Opus 5.6** が切り分けと自動リガーを実行し、レンダリング結果を確認します。上の Ember もこの組み合わせで、もっと手間をかけて作りました。
>
> 頼み方の例：
>
> ```text
> Rig my-character.png with Iki. Use my GEMINI_API_KEY: have Nano Banana 3 draw its layers, and the eyes and brows as layers too.
> ```
>
> キーがない場合は、代わりに Gemini のウェブアプリを使いたいと伝えてください。追加料金はかかりません。プラグインが用意するプロンプトを自分で貼り付け、返ってきた画像をダウンロードします。まず絵を添えて 4 つを 1 つずつ、次に目と眉のために、顔のアップを添えて 6 つを 1 つのメッセージにまとめて送ります。

| やること                                                                   | 担当                                                                                                                                       | 必要か                                                                                                        |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 手順を進め、チェック結果とレンダリング結果を読む                           | Claude Code または Codex                                                                                                                   | 必要                                                                                                          |
| キャラクター、開いた口、表情用の目、隠れた髪を描く                         | Codex CLI の画像ツール（ChatGPT のプランで `codex login`。画像 1 枚ごとに課金）                                                            | 描く場合。なければプラグインがプロンプトを渡します                                                            |
| 完成した絵をレイヤーに分ける                                               | Google Gemini の Nano Banana 3。絵は Google に送信され、自分の `GEMINI_API_KEY` で 1 回のリクエストにつき約 US$0.40（目と眉にはもう 1 回） | 任意（全身の絵では必須）。キーがなければ、Gemini のウェブアプリを使うか（上記）、ランドマークから切り分けます |
| パーツをリギングする：まばたき、視線、話すときに開く口、顔の向き、物理演算 | AI なし：レイヤーから計測したジオメトリ                                                                                                    | —                                                                                                             |

<a id="describe-a-character"></a>

### キャラクターを言葉で頼む

キャラクターを頼みます。たとえば _「iki のキャラクターを作って。ウェーブのかかった長いハニーブロンドの髪、琥珀色の目、緑のニットベスト」_。プラグインはキャラクターを 1 枚の絵として描かせて見せ、気に入ったものが決まったら、[手持ちの絵](#cut-a-picture-you-already-have)と同じやり方でレイヤーに切り分けてリギングします。画像は 2〜5 枚で 1 枚あたり数分、Gemini のキーがあればリクエストが 2 回加わります。モデルは、実行したフォルダの `iki-char/character.iki` に書き出されます（[開き方はこちら](#see-your-model-move)）。

全身キャラクターも、縦長の絵 1 枚から同じように作ります。足は地面についたまま腰と膝が動き、肘が曲がり、スカートやリボンも揺らせます。Gemini のキーが必要で、エージェントがキャラクターごとにスクリプトを書くため、時間も長くかかります。この方法で作ったのは、いまのところこのページ冒頭の Ember だけなので、全身ではうまくいかず、バストアップになることもあります。

手を振る動きが欲しい場合や、キーなしで全身を作る場合は、代わりにパーツを 1 つずつ描きます。画像は 15〜20 枚で、できるのはたたき台です。そこからプラグインの `iki-character-loop` で仕上げますが、1 枚の絵のような統一感には届きません。プレイグラウンドの Twin は、バストアップですがパーツを 1 つずつ描いて作りました。

<a id="cut-a-picture-you-already-have"></a>

### 手持ちの 1 枚絵を切り分ける

完成した正面向きのイラストを 1 枚プラグインに渡します。たとえば _「この絵を動くようにリギングして：`my-character.png`」_。プラグインは目・口・髪の位置を見つけ、元の位置のまま絵をレイヤーに切り分けて、リギングします。標準では、プラグインが**同梱の口パーツ**を左右の口角に合わせます。元の口の線を計測できればそのカーブに沿って閉じ、開くと歯と舌が見えます。画像生成は不要で、手元で処理できます。元の口の見た目をそのまま残したい場合は、そう伝えてください。その場合、話すときは元の口を引き伸ばします。

元の絵が描いていない部分を描き足す、任意の追加が 4 つあります。プラグインはそれぞれ事前に尋ねます（上の例のように、Gemini のキーかウェブアプリで描くよう依頼の中で指定したものは除きます）。

- **ほかのパーツに隠れた髪と体**：Gemini の Nano Banana 3 が 1 回のリクエストで絵をレイヤーに分ける（絵は Google に送信されます）か、Codex の画像ツールがパーツごとに描きます。どちらも、ほかのレイヤーに覆われる所にだけ使います。ただし全身の絵では、見えている部分も Gemini の描いたレイヤーに置き換わることがあります。元の絵によく似ていますが、元の絵そのものではありません。条件を満たす絵（下記）なら、Gemini のリクエストは腕も分けるので、腕が動きます。
- キャラクターの絵柄に合わせて描く**専用の口パーツ**。
- **表情用の目**：`squeeze`（`> <`）、`laugh`、`surprised` 用で、その表情の間は絵の目の代わりに表示されます。
- **目と眉を独立したレイヤーに**：顔のアップに対する Gemini のリクエストをもう 1 回行う（Google に送信され、自分のキーに課金されます）か、6 つのプロンプトを自分で Gemini のウェブアプリに貼り付けます。目を閉じてもまつ毛の細かい跡が肌に残らず、まぶたの線は 1 本のきれいな線になり、眉は前髪の下でも欠けません。返ってきた結果が絵と合わない場合は、プラグインが自分で切り出した目と眉をそのまま使います。

このページ冒頭の Stella と Kuro は、どちらもこの方法で、レイヤーを Nano Banana 3 に描かせて作りました。

必要なのは、無地の背景に描かれた正面向きの絵で、両目が見えていることです。バストアップか、両腕が体に触れずに下がり、両脚の間が空いている全身の絵が使えます。

<details>
<summary>使える絵の条件</summary>

正確には、背景が透明または単色で、両目が隠れておらず、顔の幅が絵の幅のおよそ 4 分の 1 以上ある必要があります。斜め向き（3/4 ビュー）、顔にかかる手や小物、ごちゃついた背景の絵は受け付けません。腕は、Gemini のリクエストで分けない限り胴体に描き込まれたままです。分けるのは、腕が離れて描かれ（触れ合ったり交差したりせず、体の後ろになく、手が髪にかかっていない）、ツインテールやポニーテールのない絵だけです。分けた腕は、肘のない 1 つのパーツとして肩で回ります。

全身の絵は、両腕が体に触れずに下がっていて手に何も持たず、両脚の間が空き、髪は結ばずに肩の後ろへ下ろしてあり、両目に下まつ毛か下まぶたの線があり、Gemini のキーもあれば、全身のままリギングでき、肘も曲がります。ただし、うまくいったのはまだ Ember だけなので、バストアップになることもあります。それ以外の全身の絵は、先にバストアップにトリミングしてください。あごの下は、目からあごまでの長さより少し多めに残します。あごのすぐ下で切ったものも受け付けません。

</details>

<a id="auto-rig-layers-you-already-have"></a>

## 手持ちのレイヤーを自動リギングする

すでにレイヤー分けされた絵なら、AI もインストールもいりません。[エディタ](https://zeikar.dev/iki/editor/)を開き、**Import layer set** を押して、パーツごとの PNG か、同じレイヤー構成の PSD を選びます。自動リガーがブラウザ内でリギングし、数秒で終わります。ファイルがブラウザの外に出ることはありません。**Export .iki** でモデルをダウンロードできます。手元に絵がない場合は、[サンプルのリギングを見てください](https://zeikar.dev/iki/editor/?sample)。

各レイヤーにはパーツ名（`face`、`eye_L`、`mouth`、`hair_front` など）を付けます。レイヤーはすべて同じサイズで、各パーツはキャラクター上の位置に描きます。

<details>
<summary>レイヤー名と PSD のルール</summary>

`Eye-L`、`eye l`、`eye_L.png` はどれも `eye_L` として読み込まれます。`_L` と `_R` はキャラクター自身から見た左右なので、`eye_L` は画面では右にあります。

| レイヤー                                                          | 内容                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `face`（必須）                                                    | 頭の肌。目は描かずにおきます                                                                                                                                                                                                                                               |
| `eye_L`、`eye_R`（必須）                                          | 左右の目。`iris_*`、`lash_*`、`lash_lower_*` を別レイヤーにした場合は白目だけを描きます。白目はまつ毛の下へ折りたたまれて閉じ、瞳（任意で `pupil_*` と `highlight_*`）は視線に合わせて動きます。肌と分けて描いた二重の線 `crease_*` は目を閉じると上まつ毛に沿って動きます |
| `mouth`、または `mouth_inner` + `lip_lower` + `lip_upper`（必須） | 閉じた口。任意で `mouth_open` を用意すると、そちらへクロスフェードします。または、上下に開閉する唇のセット。任意で `mouth_teeth` と `mouth_tongue` も使えます                                                                                                              |
| `brow_L`、`brow_R`                                                | 眉。表情に合わせて上がったり角度が変わったりします                                                                                                                                                                                                                         |
| `nose`                                                            | 顔とは別に描いた鼻。顔を左右に向けると、顔より大きく動きます                                                                                                                                                                                                               |
| `hair_front`、`hair_back`、`hair_side_L`、`hair_side_R`           | ばねで揺れる前髪と後ろ髪、そして耳の横に垂れる横髪（根元は前髪の下）（横髪には `hair_front` が必要です）                                                                                                                                                                   |
| `body`、`arm_L`、`arm_R`                                          | 呼吸し、向きを変える胴体と、下ろした状態から上げたり曲げたりできる腕（腕には `body` が必要です）                                                                                                                                                                           |
| `blush_L`、`blush_R`                                              | 頬の赤み。普段は薄く、表情に合わせて濃くなります                                                                                                                                                                                                                           |
| `forearm_pose_L`、`forearm_pose_R`                                | 上げた状態で描いたもう 1 本の前腕。手を振るときに差し替わります（腕が必要です）                                                                                                                                                                                            |

リギングの出来は、パーツの分け方で決まります。目が描き込まれた顔や、ひとかたまりの髪では、別々に動かせるものがありません。PSD は、これらのレイヤーを単純に重ねただけのものにしてください。各レイヤーは表示状態のラスターパーツ 1 つで、パーツ名が付いており、描画モードは通常、不透明度は 100% にします。背景やラフのレイヤーは削除し、グループ、マスク、クリッピングしたレイヤー、レイヤー効果は各パーツに統合してください。テキスト、シェイプ、スマートオブジェクト、調整レイヤーも受け付けず、該当するレイヤー名を示してエラーになります（8 bit RGB、最大 64 メガピクセル、PSB は非対応）。統合済みの 1 枚絵なら、上の[切り分け](#cut-a-picture-you-already-have)を使ってください。

</details>

エージェントやスクリプトからは、[`@ikijs/mcp`](./packages/mcp) の `auto_rig_from_layers` に PNG のパスを渡せば同じことができます。どちらの裏側でも動いている関数は、[`@ikijs/editor`](./packages/editor#auto-rig) の `generateIkiFromLayerSet` です。

<a id="see-your-model-move"></a>

## モデルを動かしてみる

[プレイグラウンド](https://zeikar.dev/iki/playground/)に `.iki` ファイルをドロップするか、**Open .iki** をクリックしてください。**Idle** をオンにしておくと、まばたきしながらカーソルを目で追います。表情のボタンを押したり、スライダーを動かして自分でポーズを付けたりもできます。**Talk** のセリフでは、声に合わせて口が動く様子を見られます。エンジン自体に音声やリップシンクの機能はなく、このページが録音の音量から `ParamMouthOpenY` を設定しています（[`voice.ts`](./examples/playground/src/voice.ts)）。自分のアプリでも同じようにします。

<a id="play-a-model"></a>

## モデルを再生する

`.iki` ファイルは、WebGL2 ランタイムの [`@ikijs/engine`](./packages/engine) が、自分のページの `<canvas>` 上で再生します。

```bash
npm install @ikijs/engine @ikijs/format
```

```ts
import { IkiMotion, IkiPlayer } from "@ikijs/engine";
import { loadIkiModel, StandardParameter } from "@ikijs/format";

const canvas = document.querySelector("canvas")!;
// 自分のファイル、または手始めにこのファイル（ページ冒頭の Stella）。
const url = "https://zeikar.dev/iki/playground/stella.iki";
const model = loadIkiModel(await (await fetch(url)).text());

const player = new IkiPlayer(canvas);
await player.load(model);

// ひとりでに動く：まばたき、呼吸、さまよう視線、髪の揺れ。
const motion = new IkiMotion(
  model,
  (id) => player.getParameter(id),
  (id, value) => player.setParameter(id, value),
);

let mouthOpen = 0; // 0〜1、リップシンクから

const tick = (now: number) => {
  motion.update(now);
  // アプリから動かす値は update() の後に設定し、こちらを優先させる。
  player.setParameter(StandardParameter.MouthOpen, mouthOpen);
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
// tick の後に開始するので、各フレームは直前に設定したポーズで描かれる。
player.start();
```

組み込みに必要なのは、このモジュールスクリプトだけです。エンジンはアプリについて何も知りません。アプリがパラメータ（口の開きや顔の角度など、名前の付いたスライダー）を設定し、エンジンはそれを描くだけです。自動リギングしたモデルは同じ[標準パラメータ ID](./packages/format/src/parameters.ts) を共有するので、モデルごとに対応付ける必要はありません。表情、モーション、ループ（`Listening`、`Thinking`、`Swaying`）、視線ターゲットは、どれも `IkiMotion` の呼び出し 1 つで済みます（[使い方](./packages/engine#motion-drivers)）。

WebGL2 が動く環境ならどこでも動きます。ブラウザ、Electron のウィンドウ、OBS のブラウザソースなどです。ネイティブ版や Unity 版のランタイムはありません。話すキャラクターを作るなら、このループを自分で書く必要はありません。[`@charivo/render-iki`](https://www.npmjs.com/package/@charivo/render-iki) が Charivo のアプリで `.iki` モデルを描画し、Charivo のチャット・音声・リップシンク・表情がモデルを動かします。

<a id="made-with-iki"></a>

## Iki で作られた作品

<p align="center">
  <a href="https://x.com/Elyvsaya/status/2132863115691950364"><img src="./.github/assets/made-with-elyvsaya.gif" width="260" alt="狐耳で金髪の女の子が、笑ってから舌を出してウインクしている。" /></a>
</p>

**[Yuzuki さん（@Elyvsaya）](https://x.com/Elyvsaya)** が、自分で描いた狐耳のキャラクターを Nano Banana 3 でパーツ分けし、Iki でリギングして、エンジンを組み込んだブラウザで動くスタジオを作りました。Web カメラによるフェイストラッキング、14 種類の表情、OBS 用の透過背景を備えています（[制作の紹介](https://x.com/Elyvsaya/status/2132086354037375119)）。出発点は、[@memuringo7544](https://x.com/memuringo7544) さんが公開したワークフローです。Yuzuki さんの許可を得て掲載しています。キャラクターと映像の権利は Yuzuki さんにあり、このリポジトリの MIT ライセンスの対象外です。

**[Hikari](https://github.com/JayDev-27/Hikari)**（[JayDev-27](https://github.com/JayDev-27) さん作）：macOS のデスクトップで過ごすアニメ風のコンパニオンです。話したり身ぶりをしたりする Iki のキャラクターが 5 人入っています。

Iki で何か作ったら、[Discussions で見せてください](https://github.com/zeikar/iki/discussions/categories/show-and-tell)。

<a id="what-it-is-not-yet"></a>

## まだできないこと

- **VTuber アプリではありません。** Iki 自体に Web カメラのフェイストラッキング機能はありません。キャラクターを動かすのは、自分のコードか、[Charivo](https://github.com/zeikar/charivo) のようなホストアプリです。
- **3D のように真横や後ろまでは向けません。** キャラクターは正面向きで、左右に 30° ほど顔を向けられます。
- **Live2D プレイヤーではありません。** Live2D のモデルは読み込めません。
- **まだ安定版ではありません。** 1.0 までは `.iki` 形式が変わる可能性があり、新しいリリースが古いリリースで保存したモデルを受け付けないこともあります（[詳細](./packages/format#stability)）。

Iki は今も活発に改善を続けていて、最近の変更の多くは、実際に使った人がつまずいた点から生まれました。足りない機能や物足りないところがあれば、気軽に [Issue を立ててください](https://github.com/zeikar/iki/issues/new)。簡単なメモで構いません。目を通します。

<a id="how-iki-compares-to-live2d-and-inochi2d"></a>

## Live2D・Inochi2D との比較

Live2D Cubism は業界標準で、Iki よりはるかに成熟しています。[Inochi2D](https://inochi2d.com/) は、この分野で実績のあるオープンソースプロジェクトです。Iki は、制約の少ないライセンス、ファイルが作った人のものになるプレーンな JSON 形式、そして AI エージェントが組めるリグを、ひとつにまとめたプロジェクトです。

|                           | Live2D Cubism                                                                                       | Inochi2D                         | Iki                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| ライセンス                | 独自の SDK ライセンス。配布には出版許諾契約が必要で、免除の条件があります（[規約][live2d-license]） | BSD-2-Clause                     | **MIT** — 商用利用も無料                                                                                |
| エディタ                  | Cubism Editor（有料の PRO 版と無料の FREE 版）                                                      | Inochi Creator（オープンソース） | レイヤーを自動リギングするブラウザ版エディタと、ツール開発向けの編集ライブラリ（初期段階）              |
| モデル形式                | `.moc3`、コンパイル済みの独自形式                                                                   | オープン                         | プレーンな JSON、型付きで検証済み                                                                       |
| ランタイム                | Web SDK を含むネイティブ SDK                                                                        | ネイティブ（D 言語）             | TypeScript + WebGL2、`npm install`                                                                      |
| AI エージェントが作れるか | —                                                                                                   | —                                | はい。Claude Code / Codex のプラグインが、キャラクターを描くか 1 枚絵から切り出し、リギングまで行います |
| 成熟度                    | 業界標準                                                                                            | 実績あり                         | 初期段階（0.x、スキーマはまだ固まっていません）                                                         |

[live2d-license]: https://www.live2d.com/en/sdk/license/

いますぐ本番品質の 2D リギングが必要なら、Cubism を使ってください。スクリプトから扱えるオープンな Web 向け形式が欲しいなら、Iki はまさにそのためのプロジェクトです。Spine も含め、どれがどの用途に合うかは[詳しい比較](https://zeikar.dev/iki/live2d-alternative/)（英語）にまとめています。

<a id="packages"></a>

## パッケージ

| パッケージ                                       | 内容                                                                                                                        |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| [`@ikijs/engine`](./packages/engine)             | `.iki` モデルを再生する WebGL2 ランタイム                                                                                   |
| [`@ikijs/format`](./packages/format)             | `.iki` 形式：型、ローダー、バリデーター                                                                                     |
| [`@ikijs/editor`](./packages/editor)             | 自動リガーと、画面を持たない編集コア（コマンド、元に戻す・やり直し）。ツール開発向け                                        |
| [`@ikijs/mcp`](./packages/mcp)                   | AI アシスタントが呼び出すツールサーバー（MCP）：パーツの合成とチェック、1 枚絵の切り分け、リギング、ポーズのレンダリング    |
| [`plugin/`](./plugin)                            | Claude Code / Codex のプラグイン：キャラクター用スキルとツールサーバーを一度にインストール                                  |
| [Playground](https://zeikar.dev/iki/playground/) | サンプルモデルにスライダーでポーズを付けられるほか、自分の `.iki` ファイルも読み込めます（[ソース](./examples/playground)） |
| [Editor](https://zeikar.dev/iki/editor/)         | レイヤーの自動リギング、パーツ・デフォーマ・物理演算の編集、`.iki` の書き出し（[ソース](./examples/editor)）                |

このリポジトリで開発するには、Node 22.13 以降と pnpm 11 を用意し、`pnpm install`、`pnpm build`、`pnpm playground` を実行します。[CONTRIBUTING.md](./CONTRIBUTING.md)、[ロードマップ](./ROADMAP.md)、[リリース](https://github.com/zeikar/iki/releases)も参照してください。

<a id="faq"></a>

## FAQ

**Iki は商用利用できますか？** はい。[Iki で作られた作品](#made-with-iki)として載せたキャラクター（権利は作者にあります）を除き、このリポジトリのすべてが MIT ライセンスです。作ったモデルについて、Iki は何の権利も主張しません。

**Iki は AI でリギングするツールですか？** リギングは自動で、それを AI エージェントが動かします。エージェントはパーツを描くか切り分け、チェック結果を読み、リグを調整します。リガー自体はレイヤーのピクセルから形を計測する仕組みです。だからブラウザ上で AI なしでも動きます。

**1 枚絵からリギングできますか？** はい、プラグインを使えば。完成した正面向きのイラストを 1 枚[レイヤーに切り分け](#cut-a-picture-you-already-have)、それをリギングします。絵を読み取るには AI コーディングアシスタントが必要で、アップロードするだけで済む仕組みはありません。

**PSD を自動でリギングできますか？** はい、シンプルなものなら。パーツ名の付いたレイヤーで、グループ・マスク・レイヤー効果を統合してあるものです（[方法](#auto-rig-layers-you-already-have)）。

**AITuber（AI VTuber）に使えますか？** はい、まさにそのためのものです。アプリか、[Charivo](https://github.com/zeikar/charivo) のようなホストが、AI の返答と音声から口・視線・表情を設定します。人間の VTuber 向けの Web カメラトラッキングはありません。

**Live2D のモデルを読み込めますか？** いいえ。`.moc3` はコンパイル済みの独自形式です。Iki は自前のオープンな形式を使っており、Live2D モデルのインポーターはありません。

<a id="license"></a>

## ライセンス

MIT © Zeikar

サンプルキャラクターも MIT です。対象は [`examples/playground/public`](./examples/playground/public) の `.iki` モデルと、その元になった [`corpus`](./corpus) の絵とレイヤーです。自分のアプリでの利用も、改変も、商用での配布も自由です。[ライセンス表示](./LICENSE)だけ残してください。[Iki で作られた作品](#made-with-iki)で紹介しているものは、それぞれの作者に帰属します。
