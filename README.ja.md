<div align="center">

# Iki

<h3>AI リギングに対応した、オープンソースの Live2D 代替エンジン。</h3>

オープンなキャラクター形式、AI エージェントが動かせる自動リガー、Web ランタイム。すべて MIT ライセンスで、Cubism SDK は不要です。

<sub>息・生き・粋 — どれも「いき」</sub>

[English](./README.md) | 日本語 | [简体中文](./README.zh-CN.md)

[![@ikijs/engine on npm](https://img.shields.io/npm/v/@ikijs/engine?label=%40ikijs%2Fengine&color=cb3837&logo=npm)](https://www.npmjs.com/package/@ikijs/engine)
[![@ikijs/engine downloads per month](https://img.shields.io/npm/dm/@ikijs/engine?color=cb3837)](https://www.npmjs.com/package/@ikijs/engine)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**[▶ ライブデモ：Stella に会う](https://zeikar.dev/iki/playground/?model=stella)** · **[ブラウザでサンプルをリギング](https://zeikar.dev/iki/editor/?sample)** · **[AI で作る](#make-a-character-with-ai)** · **[自分のページで使う](#play-a-model)**

</div>

この文書は英語版 README の翻訳です。内容に食い違いがある場合は英語版を正とします。

<table align="center">
  <tr>
    <th colspan="3">Stella</th>
    <th colspan="3">Kuro</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=stella"><img src="./.github/assets/stella-picture.png" width="190" alt="ラベンダー色の髪でカーディガンを着た女の子の、完成した正面向きの絵。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=stella"><img src="./.github/assets/stella-rigged.webp" width="190" alt="同じイラストを Iki でリギングしたもの。辺りを見回し、話しながら体を揺らし、ウインクし、笑い、驚いて、目を閉じてぷいとそっぽを向き、ちらりとこちらを見て、最後は笑顔で機嫌を直します。" /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=kuro"><img src="./.github/assets/kuro-picture.png" width="190" alt="黒髪で鈴付きの首輪をした猫耳の女の子の、完成した正面向きの絵。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=kuro"><img src="./.github/assets/kuro-rigged.webp" width="190" alt="同じ絵を Iki でリギングしたもの。猫耳を伏せてむくれ、耳をぴんと立て、笑い、得意げな顔で話し、ウインクし、驚いて、ぎゅっと目をつぶって首を振り、ぷいとそっぽを向きます。" /></a></td>
  </tr>
</table>

<p align="center"><sub>どちらも完成した 1 枚絵から作りました。レイヤーは AI が描き、動きは Iki の自動リガーが付けています。手作業のリギングはありません。</sub></p>

**Iki** は、動く 2D キャラクターを Web ページ上で再生します。キャラクターはまばたきし、辺りを見回し、話し、顔を左右に向け、うなずき、髪も揺れます。Live2D や [Inochi2D](https://inochi2d.com/) の代わりに使える無料のエンジンで、AITuber（AI VTuber）や AI コンパニオン、Web アプリのアバターなど、AI が動かすキャラクターのために作られています。

<a id="ember"></a>

<table align="center">
  <tr>
    <th colspan="3">Ember</th>
    <th colspan="3">Volt</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-picture.png" width="90" alt="内側だけが赤い黒のロングヘアで、ブレザーとプリーツスカートに編み上げブーツを合わせた女の子の、完成した正面向きの全身イラスト。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-rigged.webp" width="290" alt="同じ絵を Iki でリギングしたもの。全身とアップを並べています。足を地面につけたまま腰を動かして辺りを見回し、腰に手を当ててウインクし、笑い、スカートを揺らして踊り、驚いて、両手を腰に当ててぷいとそっぽを向き、最後は笑顔で機嫌を直します。" /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=volt"><img src="./.github/assets/volt-picture.png" width="90" alt="青いメッシュの入ったピンクの髪に稲妻のヘアピンを着け、トラックジャケットとショートパンツにスニーカーを合わせた女の子の、完成した正面向きの全身イラスト。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=volt"><img src="./.github/assets/volt-rigged.webp" width="290" alt="同じ絵を Iki でリギングしたもの。全身とアップを並べています。辺りを見回し、片手を腰に当てて左右に体を伸ばし、両手を腰に当てて笑い、腕を曲げてその場で弾み、ウインクし、最後に驚きます。" /></a></td>
  </tr>
</table>

<p align="center"><sub>Ember と Volt。どちらも全身キャラクターで、1 枚絵と、エージェントがそれぞれ専用に書いたスクリプトから作りました。Volt の手だけは描き直しています。<a href="https://zeikar.dev/iki/playground/?model=ash">Ash</a> も同じ方法で作りました。全身キャラクターにできる絵の条件は<a href="./plugin#what-pictures-work">こちら</a>（英語）。</sub></p>

手元にあるものに合わせて、次のどれからでも始められます。

| 手元にあるもの                                                  | できること                                                                                 | 必要なもの                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------- |
| [完成した 1 枚絵](#cut-a-picture-you-already-have)              | プラグインがレイヤーに切り分け、それぞれに隠れていた部分を描き足してリギングします         | Claude Code または Codex         |
| [1 枚絵と、ほかの AI エージェント](#with-any-ai-agent)          | Gemini が絵をレイヤーに描き分け、エージェントがツールサーバー経由でリギングします          | MCP サーバーを使えるエージェント |
| [文章ひとつ](#describe-a-character)                             | 画像生成モデルがキャラクターを描き、プラグインがその絵をレイヤーに切り分けてリギングします | Claude Code または Codex         |
| [レイヤー（PNG または PSD）](#auto-rig-layers-you-already-have) | エディタがブラウザ内でリギングします。AI もインストールもアップロードも不要です            | ブラウザ                         |

どの方法でも、できあがるのは 1 つの `.iki` ファイルです。テクスチャも含んだプレーンな JSON で、ファイルは作った人のものです（[形式について](./packages/format#the-model)）。アプリで動いているところを見るなら、話す AI キャラクターのために私が作っているフレームワーク [Charivo](https://github.com/zeikar/charivo) のライブデモで、[Twin](https://charivo.vercel.app/?character=twin) や [Mint](https://charivo.vercel.app/?character=mint) と会話してみてください。

ステータス：初期段階（0.x）で、頻繁にリリースしています（[まだできないこと](#what-it-is-not-yet)）。

<a id="play-a-model"></a>

## モデルを再生する

`.iki` ファイルを見るだけなら、[プレイグラウンド](https://zeikar.dev/iki/playground/)にドロップしてください。自分のページに置くには、次の内容を `index.html` として保存し、ブラウザで開きます。インストールは不要です。

```html
<!doctype html>
<meta charset="utf-8" />
<style>
  body {
    margin: 0;
  }
  canvas {
    display: block;
    width: 100vw;
    height: 100vh;
  }
</style>
<canvas></canvas>
<script type="module">
  import { IkiMotion, IkiPlayer } from "https://esm.sh/@ikijs/engine";
  import { loadIkiModel } from "https://esm.sh/@ikijs/format";

  // ページ冒頭の Stella。
  const url = "https://zeikar.dev/iki/playground/stella.iki";
  const model = loadIkiModel(await (await fetch(url)).text());

  const player = new IkiPlayer(document.querySelector("canvas"));
  await player.load(model);

  // まばたき、呼吸、さまよう視線、髪の揺れ。
  const motion = new IkiMotion(
    model,
    (id) => player.getParameter(id),
    (id, value) => player.setParameter(id, value),
  );
  const tick = (now) => {
    motion.update(now);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // tick の後に開始するので、各フレームは直前に設定したポーズで描かれる。
  player.start();
</script>
```

背景は透明なので、同じファイルを OBS のブラウザソースとしても使えます。自分のキャラクターを表示するには `url` を書き換えてください。ファイルとして直接開いたページからは手元の `.iki` を取得できないため、フォルダをローカルサーバーで配信する（`npx serve`）か、クロスオリジンのリクエスト（CORS）を許可する場所に `.iki` をホストしてください。import は常に最新リリースを読み込むので、使い続けるページではそれぞれのバージョンを固定してください（`@ikijs/engine@x.y.z`、`@ikijs/format@x.y.z`）。

アプリでは、同じコードを npm のパッケージで動かせます。

```bash
npm install @ikijs/engine @ikijs/format
```

アプリは、口の開きや顔の角度といった名前付きのスライダー、つまりパラメータを設定してキャラクターを動かします。

```ts
import { StandardParameter } from "@ikijs/format";

const tick = (now: number) => {
  motion.update(now);
  // アプリから動かす値は update() の後に設定し、こちらを優先させる。
  player.setParameter(StandardParameter.MouthOpen, mouthOpen); // 0〜1、リップシンクから
  requestAnimationFrame(tick);
};
```

自動リギングしたモデルは同じ[パラメータ ID](./packages/format/src/parameters.ts) を共有するので、モデルごとに対応付ける必要はありません。表情、モーション、ループ、視線ターゲットは、どれも `IkiMotion` の呼び出し 1 つで済みます（[使い方](./packages/engine#motion-drivers)）。WebGL2 が動く環境ならどこでも動きます。ブラウザや Electron のウィンドウなどです。ネイティブ版や Unity 版のランタイムはありません。

**話すキャラクターを作るなら**、[Charivo](https://github.com/zeikar/charivo) を使ってください。Iki がキャラクターを描き、Charivo が [`@charivo/render-iki`](https://www.npmjs.com/package/@charivo/render-iki) を通じて、チャット・音声・リップシンク・表情で動かします。[React（Next.js）のサンプル](https://github.com/zeikar/charivo/tree/main/examples/web)を参考にしてください。`?character=twin` を付けて開くと、Iki のキャラクターが表示されます。

<a id="make-a-character-with-ai"></a>

## AI でキャラクターを作る

[Claude Code](https://github.com/anthropics/claude-code) と [Codex](https://github.com/openai/codex) の両方で使えるプラグインひとつで、1 枚の絵、または言葉の説明だけから、リギング済みのキャラクターができます。おすすめのモデルは **Claude Opus 5.6** か **GPT-6.3 Astra** です。インストールするには、Claude Code か Codex に次のように頼みます。

```text
Read the README at https://github.com/zeikar/iki and install its plugin
```

<details>
<summary>自分でインストールする場合</summary>

```bash
# Claude Code
claude plugin marketplace add zeikar/iki
claude plugin install iki@iki

# Codex
codex plugin marketplace add zeikar/iki
codex plugin add iki@iki
```

</details>

プラグインは新しいセッションで読み込まれるので、新しいセッションを始めてから、[手持ちの絵](#cut-a-picture-you-already-have)か[言葉の説明](#describe-a-character)でキャラクターを頼んでください。Node 22 以降と、Chrome・Edge・Chromium のいずれかが必要です（[前提条件](./plugin#prerequisites)、英語）。

プラグインのツールには、エージェントが自分で作ったパーツやばねも渡せます。次の例では、Claude がキャラクターごとにスクリプトを書き、Ash の髪と Ember の後ろ髪を毛束に切り分けて、ばねで揺れるようにしました。

<table align="center">
  <tr>
    <th>Ash</th>
    <th>Ember</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ash"><img src="./.github/assets/ash-strands.webp" width="400" alt="銀髪の青年 Ash を 2 つ並べ、同じように首を回し、うなずき、傾けています。左は髪がひとかたまりで揺れ、右は毛束がばらばらに揺れます。" /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-strands.webp" width="400" alt="Ember を 2 つ並べ、同じように首を回し、傾けています。左は長い髪がひとかたまりで揺れ、右は毛束が広がって遅れてついてきて、順に収まっていきます。" /></a></td>
  </tr>
</table>

<p align="center"><sub>それぞれ左は自動リガーによる髪の動き、右は髪を Ash は 22 本、Ember は 21 本の毛束に切り分けたものです。プラグインが自動でここまで行うわけではありません。</sub></p>

<a id="cut-a-picture-you-already-have"></a>

### 手持ちの 1 枚絵を切り分ける

プラグインは絵をレイヤーに分け、同梱の口パーツを口に合わせて、全体をリギングします。レイヤーの仕上がりがいちばん良いのは Google の Nano Banana 3 で、API キーがなくても使えます。

| レイヤーの作り方                             | 料金                              | 自分ですること                                                                                                                      | 髪や服に隠れた部分                         |
| -------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **Gemini のウェブアプリ**                    | 追加料金なし                      | プラグインが用意するプロンプトを 2 回に分けて貼り付け、できた画像を 10 枚ほどダウンロードする                                       | Nano Banana 3 が描く                       |
| **Gemini API**                               | 2 回のリクエストで約 US$0.80      | 課金を有効にした [`GEMINI_API_KEY`](https://ai.google.dev/gemini-api/docs/api-key) を、エージェントを起動する前に環境変数に設定する | Nano Banana 3 が描く                       |
| **Codex の画像ツール**（実験的、上半身のみ） | ChatGPT のプランで画像 6〜11 枚分 | [Codex](#describe-a-character) を設定する                                                                                           | 周りの色で埋める（全レイヤーを頼めば描く） |
| **元の絵だけ**                               | 追加料金なし                      | なし                                                                                                                                | 周りの色で埋める                           |

使いたい方法の依頼文をコピーしてください。元の絵だけで作る場合や、迷っている場合は、最初の一文だけを送れば、プラグインがどの方法にするか尋ねます。

**Gemini のウェブアプリ**

```text
Rig my-character.png with Iki. No API key, use the Gemini web app:
have it draw the picture's layers, and the eyes and brows as layers too.
```

**Gemini API**

```text
Rig my-character.png with Iki. Use my GEMINI_API_KEY:
have Nano Banana 3 draw its layers, and the eyes and brows as layers too.
```

Gemini がない、または使いたくない場合は、代わりに Codex の画像ツールを使うよう頼めます。まだ実験的で、目と眉だけに使うのがおすすめです（[試した結果](./plugin#what-each-step-uses)、英語）。

絵は、無地の背景に描かれた正面向きで、両目が見えている必要があります（[使える絵の条件](./plugin#what-pictures-work)、英語）。Gemini を使う場合は Google に、Codex を使う場合は OpenAI に絵が送信されます。目と眉もレイヤーにするには、両目が開いていて、それぞれに下まぶたの線か下まつ毛が描かれている必要があります。

絵柄に合わせた口や、表情用の目を描き足すこともできます。プラグインがそれぞれ事前に尋ねます（[追加オプション](./plugin#optional-extras)、[各ステップで使うものと料金](./plugin#what-each-step-uses)、いずれも英語）。

<a id="describe-a-character"></a>

### キャラクターを言葉で頼む

絵がまだない場合は、プラグインが画像生成モデルに何枚か描かせます。その中から 1 枚を選ぶと、[上のいずれかの方法](#cut-a-picture-you-already-have)でレイヤーに分けてリギングします。こう頼みます。

```text
Make me an Iki character: long wavy honey-blonde hair, amber eyes, a green knit vest
```

絵は Codex CLI の画像ツールが描きます（[有料](./plugin#what-each-step-uses)、1 枚あたり数分）。Claude Code で作業する場合も同じなので、[Codex](https://github.com/openai/codex) をインストールし、ChatGPT のプランで `codex login` を一度実行しておいてください。Codex がない場合は、ほかの画像ツールで使えるプロンプトをプラグインが渡します。モデルは、実行したフォルダの `iki-char/character.iki` に書き出されます。

[全身キャラクター](./plugin#a-full-body)も同じように作れますが、レイヤーは Gemini に描かせる必要があります（ウェブアプリでも API でも構いません）。[Ember と Volt](#ember) もこの方法で作りました。

<a id="with-any-ai-agent"></a>

### ほかの AI エージェントで作る

Claude Code や Codex がなくても、[MCP](https://modelcontextprotocol.io/) サーバーを使えるエージェントなら、Iki で 1 枚絵をリギングできます。Gemini アプリにレイヤーを描いてもらえば、あとはエージェントが進めます。エージェントにこう頼んでください。

```text
Read https://github.com/zeikar/iki/blob/main/packages/mcp/ANY-AGENT.md and rig my-character.png with Iki. Walk me through the steps that are mine.
```

[ガイド](./packages/mcp/ANY-AGENT.md)（英語）は短いので、自分で読みながら進めることもできます。この方法が広まったきっかけは、[@memuringo7544 さんの記事](https://x.com/memuringo7544/status/2130646166211822037)です。

<a id="auto-rig-layers-you-already-have"></a>

## 手持ちのレイヤーを自動リギングする

すでにレイヤー分けされた絵なら、AI もインストールもいりません。[エディタ](https://zeikar.dev/iki/editor/)を開き、**Import layer set** を押して、パーツごとの PNG か、同じレイヤー構成のシンプルな PSD を選びます。リギングはブラウザ内で数秒で終わり、ファイルがブラウザの外に出ることはありません。**Export .iki** でモデルをダウンロードできます。手元に絵がない場合は、[サンプルのリギングを見てください](https://zeikar.dev/iki/editor/?sample)。

各レイヤーにはパーツ名（`face`、`eye_L`、`mouth`、`hair_front` など）を付けます。レイヤーはすべて同じサイズで、各パーツはキャラクター上の位置に描きます。詳しくは[レイヤー名](./examples/editor#layer-names)と [PSD のルール](./examples/editor#psd-rules)（英語）をご覧ください。エージェントからは[ツールサーバー](./packages/mcp#readme)を、スクリプトからは [`@ikijs/editor`](./packages/editor#auto-rig) を使います。

<a id="made-with-iki"></a>

## Iki で作られた作品

<p align="center">
  <a href="https://x.com/Elyvsaya/status/2132863115691950364"><img src="./.github/assets/made-with-elyvsaya.gif" width="260" alt="狐耳で金髪の女の子が、笑ってから舌を出してウインクしている。" /></a>
</p>

<p align="center"><sub><a href="https://x.com/Elyvsaya">Yuzuki さん</a>が自分で描いたキャラクターを、<a href="https://x.com/memuringo7544">@memuringo7544</a> さんが公開したワークフローを出発点に、Nano Banana 3 でパーツ分けし、Iki でリギングしました。<br />Yuzuki さんの許可を得て掲載しています。キャラクターと映像の権利は Yuzuki さんにあり、このリポジトリの MIT ライセンスの対象外です。</sub></p>

| 作品                                               | 作者                                            | 内容                                                                                                                                                                                                       |
| -------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ブラウザスタジオ                                   | [Yuzuki](https://x.com/Elyvsaya)                | 上のキャラクターを動かす、Iki のエンジンを組み込んだスタジオ。Web カメラによるフェイストラッキング、14 種類の表情、OBS 用の透過背景つき（[制作の紹介](https://x.com/Elyvsaya/status/2132086354037375119)） |
| [Hikari](https://github.com/JayDev-27/Hikari)      | [JayDev&#8209;27](https://github.com/JayDev-27) | macOS のデスクトップで過ごすアニメ風のコンパニオン。話したり身ぶりをしたりする Iki のキャラクターが 5 人入り                                                                                               |
| [Rexclaw](https://github.com/Codemarchant/rexclaw) | [Codemarchant](https://github.com/Codemarchant) | Windows、macOS、Linux で動く、声で話せるコンパニオン。5 人のキャラクターが、3D と Iki の 2D モデルの両方で入っています                                                                                     |
| [Kanadeus](https://github.com/Linaqruf/kanadeus)   | [Linaqruf](https://github.com/Linaqruf)         | 1 枚のイラストから作ったキャラクターの動きを演出するスタジオ                                                                                                                                               |

Iki で何か作ったら、[Discussions で見せてください](https://github.com/zeikar/iki/discussions/categories/show-and-tell)。

<a id="what-it-is-not-yet"></a>

## まだできないこと

- **VTuber アプリではありません。** Web カメラのフェイストラッキング機能はありません。キャラクターを動かすのは、自分のコードか、[Charivo](https://github.com/zeikar/charivo) のようなホストアプリです。
- **3D のように真横や後ろまでは向けません。** キャラクターは正面向きで、左右に 30° ほど顔を向けられます。
- **Live2D プレイヤーではありません。** Iki は Live2D のソフトウェアを一切使っておらず、Live2D のモデル（`.moc3`）は読み込めません。
- **まだ安定版ではありません。** 1.0 までは `.iki` 形式が変わる可能性があり、新しいリリースが古いリリースで保存したモデルを受け付けないこともあります（[詳細](./packages/format#stability)）。

足りない機能や物足りないところがあれば、気軽に [Issue を立ててください](https://github.com/zeikar/iki/issues/new)。簡単なメモで構いません。目を通します。

<a id="how-iki-compares-to-live2d-and-inochi2d"></a>

## Live2D・Inochi2D との比較

Live2D Cubism は業界標準で、Iki よりはるかに成熟しています。[Inochi2D](https://inochi2d.com/) は、この分野で実績のあるオープンソースプロジェクトです。Iki は、制約の少ないライセンス、ファイルが作った人のものになるプレーンな JSON 形式、そして AI エージェントが組めるリグを、ひとつにまとめたプロジェクトです。

|                           | Live2D Cubism                                                                                       | Inochi2D                         | Iki                                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ライセンス                | 独自の SDK ライセンス。配布には出版許諾契約が必要で、免除の条件があります（[規約][live2d-license]） | BSD-2-Clause                     | **MIT** — 商用利用も無料                                                                                                                                           |
| エディタ                  | Cubism Editor（有料の PRO 版と無料の FREE 版）                                                      | Inochi Creator（オープンソース） | レイヤーを自動リギングするブラウザ版エディタと、ツール開発向けの編集ライブラリ（初期段階）                                                                         |
| モデル形式                | `.moc3`、コンパイル済みの独自形式                                                                   | オープン                         | プレーンな JSON、型付きで検証済み                                                                                                                                  |
| ランタイム                | Web SDK を含むネイティブ SDK                                                                        | ネイティブ（D 言語）             | TypeScript + WebGL2、`npm install`                                                                                                                                 |
| AI エージェントが作れるか | —                                                                                                   | —                                | はい。Claude Code / Codex のプラグインが、キャラクターを描くか 1 枚絵から切り出し、リギングまで行います。ほかのエージェント向けにはツールサーバー（MCP）があります |
| 成熟度                    | 業界標準                                                                                            | 実績あり                         | 初期段階（0.x、スキーマはまだ固まっていません）                                                                                                                    |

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

**Iki は AI でリギングするツールですか？** リギングは自動で、それを AI エージェントが動かします。エージェントはパーツを描くか切り分け、チェック結果を読み、リグを調整します。リガー自体はレイヤーのピクセルから形を計測する仕組みです。だからブラウザ上で AI なしでも動きます。

**1 枚絵からリギングできますか？** はい、プラグインを使えば。完成した正面向きのイラストを 1 枚[レイヤーに切り分け](#cut-a-picture-you-already-have)、それをリギングします。Gemini にレイヤーを描かせれば、[ほかの AI エージェント](#with-any-ai-agent)でもできます。アップロードするだけで済む仕組みはありません。

**AITuber（AI VTuber）に使えますか？** はい、まさにそのためのものです。アプリか、[Charivo](https://github.com/zeikar/charivo) のようなホストが、AI の返答と音声から口・視線・表情を設定します。

<a id="license"></a>

## ライセンス

MIT © Zeikar。商用利用も無料です。作ったモデルについて、Iki は何の権利も主張しません。

サンプルキャラクターも MIT です。対象は [`examples/playground/public`](./examples/playground/public) の `.iki` モデルと、その元になった [`corpus`](./corpus) の絵とレイヤーです。配布するときは[ライセンス表示](./LICENSE)を残してください。[Iki で作られた作品](#made-with-iki)で紹介しているものは、それぞれの作者に帰属します。
