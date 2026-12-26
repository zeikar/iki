<div align="center">

# Iki

<h3>支持 AI 绑定的开源 Live2D 替代方案。</h3>

开放的角色格式、可由你的 AI 智能体操作的自动绑定器，以及 Web 运行时，全部采用 MIT 许可证。

<sub>息（呼吸）· 生き（生命）· 粋（潇洒）——日语里都读作 iki</sub>

[English](./README.md) | [日本語](./README.ja.md) | 简体中文

[![@ikijs/engine on npm](https://img.shields.io/npm/v/@ikijs/engine?label=%40ikijs%2Fengine&color=cb3837&logo=npm)](https://www.npmjs.com/package/@ikijs/engine)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**[▶ 在线演示：来见见 Stella](https://zeikar.dev/iki/playground/)** · **[在浏览器里绑定示例角色](https://zeikar.dev/iki/editor/?sample)** · **[用 AI 制作](#make-a-character-with-ai)** · **[在你的网页里使用](#play-a-model)**

</div>

本文译自英文版 README，内容如有出入，以英文版为准。

<table align="center">
  <tr>
    <th colspan="3">Stella</th>
    <th colspan="3">Kuro</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/stella-picture.png" width="190" alt="一张画好的正面图：穿开衫、薰衣草色头发的女孩。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/stella-rigged.webp" width="190" alt="经 Iki 绑定后的同一张图：她环顾四周，边说话边左右摇摆，冲你眨了眨一只眼，大笑，吃了一惊，闭上眼赌气扭过头，又偷偷瞄过来一眼，最后笑着消了气。" /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/kuro-picture.png" width="190" alt="一张画好的正面图：戴铃铛项圈的黑发猫耳女孩。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/kuro-rigged.webp" width="190" alt="经 Iki 绑定后的同一张图：她耷拉着猫耳生闷气，竖起耳朵，大笑，一脸得意地说话，冲你眨了眨一只眼，吃了一惊，紧闭双眼摇头，最后赌气扭过头去。" /></a></td>
  </tr>
</table>

<p align="center"><sub>两者都来自一张画好的图：Nano Banana 3 把它们拆成图层，并补画了被遮住的部分；Stella 张开的嘴、两人表情用的眼睛、Kuro 连同耳根的耳朵也由图像模型画出。两者都由 Iki 的自动绑定器完成绑定，全程无需手动绑定；Kuro 的耳朵由专属参数驱动，会竖起、耷拉，并在转头时慢一拍跟上。</sub></p>

<table align="center">
  <tr>
    <th colspan="3">Ember</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-picture.png" width="177" alt="一张画好的正面全身图：留着黑色长发、头发内层为红色的女孩，身穿西装外套、百褶裙和系带靴。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-rigged.webp" width="567" alt="经 Iki 绑定后的同一张图，左边是全身，右边是特写：她双脚站定、扭动腰胯环顾四周，一手搭在腰间，冲你眨了眨一只眼，大笑，跳舞时裙摆飘动，吃了一惊，双手叉腰赌气扭过头去，最后笑着消了气。" /></a></td>
  </tr>
</table>

<p align="center"><sub>全身角色 Ember 同样来自一张画好的图，只是步骤更多：Nano Banana 3 把图拆成图层，图像模型补画了蝴蝶结后面的衬衫，Claude 再用专门为 Ember 写的脚本修整图层、把裙子单独切出来、补画被裙子遮住的腿，并做出蝴蝶结和裙子的摆动。其余的绑定由自动绑定器完成：双脚站定，胯部和膝盖随动作移动，头发靠弹簧摆动。现在<a href="#describe-a-character">插件也用这种方式制作全身角色</a>；目前这样做出来的只有 Ember。</sub></p>

**Iki** 在网页里播放 VTuber 风格的 2D 动画角色：它们会眨眼、四处张望、说话、转头和点头，头发也会随之摆动。它免费、采用 MIT 许可，可以替代 Live2D 和 [Inochi2D](https://inochi2d.com/)，专为由 AI 驱动的角色而做：AI 虚拟主播（AITuber）、AI 伴侣、你的 Web 应用里的虚拟形象。

它的自动绑定器接收拆分成部件（脸、眼睛、嘴、头发……）的角色，把这些部件串起来，让它们动起来。它只是从图层中测量出的普通几何计算，所以直接在你的浏览器里运行，什么都不用下载。AI 是可选的：它负责画出角色，并帮忙把图切成部件。

手上有什么，就从哪里开始：

| 一句话                                                                                                  | 一张画好的图                                                                                | 现成的图层                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 描述你想要的角色，图像生成模型就会[把它画成一张图](#describe-a-character)，再由插件切成部件并完成绑定。 | 插件[把一张正面图切成部件](#cut-a-picture-you-already-have)，并补画出每个部件被遮住的部分。 | 每个部件一张 PNG，或者由同样这些图层组成的简单 PSD，都能[在编辑器里完成绑定](#auto-rig-layers-you-already-have)：不用 AI，不用安装，也不用上传。 |
| _需要：_ Claude Code 或 Codex（AI 编程助手），加上[插件](#make-a-character-with-ai)                     | _需要：_ Claude Code 或 Codex，加上插件                                                     | _需要：_ 一个浏览器就够                                                                                                                          |

无论走哪条路，最终都会得到一个 `.iki` 文件：归你所有的纯 JSON，贴图也包含在内（[格式说明](./packages/format#the-model)）。WebGL 运行时可以[在任何支持 WebGL2 的浏览器里播放它](#play-a-model)，由你的应用来驱动它的嘴部、视线和表情。我做的会说话 AI 角色框架 [Charivo](https://github.com/zeikar/charivo) 正是这样做的：在线演示里可以和 [Twin](https://charivo.vercel.app/?character=twin) 或 [Mint](https://charivo.vercel.app/?character=mint) 对话，支持文字聊天、语音和口型同步；[Playground](https://zeikar.dev/charivo/playground/) 里则能听到 Stella 预先录好的台词。

状态：早期阶段（0.x），发布频繁（[目前还做不到的事](#what-it-is-not-yet)）。

<a id="make-a-character-with-ai"></a>

## 用 AI 制作角色

同一个插件，[Claude Code](https://github.com/anthropics/claude-code) 和 [Codex](https://github.com/openai/codex) 都能用：既能画出你描述的角色，也能使用你已有的图。两种方式都会把图切成图层，再绑定成 `.iki` 模型。最快的开始方式，是把下面这一行交给 Claude Code 或 Codex：

```text
Read the README at https://github.com/zeikar/iki, install its plugin, then make me an Iki character: a girl with short silver hair, blue eyes and a black hoodie
```

插件要在新会话里才会加载：装好后新开一个会话，再在那里提出要做的角色。想自己安装的话，在 Claude Code 里执行：

```
/plugin marketplace add zeikar/iki
/plugin install iki@iki
```

在 shell 里则是先执行 `claude plugin marketplace add zeikar/iki`，再执行 `claude plugin install iki@iki`。在 Codex 里：先执行 `codex plugin marketplace add zeikar/iki`，再执行 `codex plugin add iki@iki`，然后新开一个会话。插件还需要 Node 22 或更高版本，以及 Chrome、Edge 或 Chromium（[前置条件](./plugin#prerequisites)）。

> [!TIP]
> **强烈推荐：一张画好的图 → Nano Banana 3 → Claude Opus 5.6**
>
> 1. **一张画好的图**：纯色背景的正面半身像，双眼睁开，并且画出了下睫毛或下眼睑线。可以是你自己的图，也可以[让插件画一张](#describe-a-character)。
> 2. **由 Nano Banana 3 绘制图层**：整张图请求一次，眼睛和眉毛再请求一次，合计约 0.80 美元。启动 Claude Code 之前，先把已开通付费的 [`GEMINI_API_KEY`](https://ai.google.dev/gemini-api/docs/api-key) 设为环境变量。图会发送给 Google。
> 3. **Claude Code 搭配 Claude Opus 5.6**：执行切分和自动绑定，并检查渲染结果。上面的 Ember 也是用这套组合做的，只是工序多了不少。
>
> 可以这样说：
>
> ```text
> Rig my-character.png with Iki. Use my GEMINI_API_KEY: have Nano Banana 3 draw its layers, and the eyes and brows as layers too.
> ```
>
> 没有密钥？让插件改用 Gemini 网页版，不另收费。你自己把插件给的提示词粘贴进去，再下载返回的图：先是四段，附上原图逐段发送；眼睛和眉毛另有六段，附上脸部特写，放在一条消息里发送。

| 做什么                                           | 由谁完成                                                                                                                       | 是否需要                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| 执行各个步骤，读取检查结果和渲染结果             | Claude Code 或 Codex                                                                                                           | 需要                                                                               |
| 画角色、张开的嘴、表情用的眼睛、被遮住的头发     | Codex CLI 的图像工具（用 ChatGPT 订阅账号执行 `codex login`；按张计费）                                                        | 要画图时需要。没有的话，插件会把提示词交给你                                       |
| 把一张画好的图分成图层                           | Google Gemini 的 Nano Banana 3：你的图会发送给 Google，用你自己的 `GEMINI_API_KEY`，每次请求约 0.40 美元，眼睛和眉毛还要多一次 | 可选（全身图必须有）。没有密钥时，可以用 Gemini 网页版（见上文），或者按特征点切分 |
| 绑定部件：眨眼、视线、说话时张合的嘴、转头、物理 | 不用 AI：从图层中测量出的几何信息                                                                                              | —                                                                                  |

<a id="describe-a-character"></a>

### 描述一个角色

描述你想要的角色，比如：_“给我做一个 iki 角色：蜂蜜金色的长卷发，琥珀色眼睛，绿色针织背心”_。插件会让图像模型把角色画成一张图给你看，等你选定满意的一张，再用和[你自己的图](#cut-a-picture-you-already-have)一样的方式切成图层并绑定。这需要两到五张图，每张要几分钟；有 Gemini 密钥时，再加两次请求。模型位于你运行插件的文件夹下的 `iki-char/character.iki`（[打开它](#see-your-model-move)）。

全身角色的做法相同，用的是一张竖长的图：双脚站定，胯部和膝盖随动作移动，肘部可以弯曲，裙子或蝴蝶结也能摆动。这需要 Gemini 密钥，而且智能体要为每个角色单独写脚本，所以花的时间更长。目前只用这种方式做过本页顶部的 Ember，因此最后也可能只得到一个半身像。

如果想要挥手的动作，或者没有密钥但仍想要全身，则改为逐个部件画出：需要十五到二十张图，得到的是一份初稿，再用插件的 `iki-character-loop` 打磨，但看起来不会像一整张画那样统一。Playground 里的 Twin 是半身像，就是这样逐个部件画出来的。

<a id="cut-a-picture-you-already-have"></a>

### 切分你已有的图

把一张画好的正面图交给插件，比如：_“帮我把这张图绑定好，让它动起来：`my-character.png`”_。它会找出眼睛、嘴和头发，把图按原位切成图层，再完成绑定。默认情况下，插件会把**内置嘴部图层**对齐到两侧嘴角。如果能测出原图的嘴线，嘴唇就会沿着这条曲线闭合，张开时可以看到牙齿和舌头。这一步在本地完成，无需生成图片。如果想完全保留原图中嘴巴的样子，可以直接告诉插件。这样角色说话时会拉伸原图中的嘴巴。

有四项可选的补画，用来画出原图从没画过的地方，插件在做每一项之前都会先问你（像上面的例子那样，已在请求里写明用 Gemini 密钥或网页版来画的除外）：

- **被其他部件遮住的头发和身体**：由 Gemini 的 Nano Banana 3 用一次请求把图分成图层（图会发送给 Google），或者由 Codex 图像工具逐个部件画出。两种方式都只用在被其他图层盖住的地方。全身图例外：看得见的部分也可能换成 Gemini 画的图层，与原图很接近，但不是原图本身。对符合条件的图（见下文），Gemini 的这次请求还会把手臂分出来，所以手臂能动。
- 按角色画风绘制的**定制嘴部图层**。
- **表情用的眼睛**：用于 `squeeze`（`> <`）、`laugh` 和 `surprised`，播放该表情时会代替原图的眼睛显示。
- **单独成层的眼睛和眉毛**：再多发一次 Gemini 请求，针对脸部特写（图会发送给 Google，费用记在你的密钥上），或者由你把六段提示词粘贴到 Gemini 网页版。这样闭眼时皮肤上不会留下睫毛的碎点，眼睑的折线是干净的一条，眉毛在刘海下也保持完整。如果返回的结果与原图对不上，插件会沿用它自己切出的眼睛和眉毛。

本页顶部的 Stella 和 Kuro 都是这样做出来的，图层由 Nano Banana 3 绘制。

它需要一张纯色背景的正面图，双眼都露出来：半身像，或者双臂不贴着身体、双腿之间留有空隙的全身图。

<details>
<summary>哪些图可以用</summary>

具体来说：背景透明或为单一颜色，双眼没有被遮挡，脸宽至少约为图片宽度的四分之一。四分之三侧面、手或道具挡住了脸、背景杂乱的图，都会被拒绝。手臂会一直画在身体上，除非由 Gemini 的请求把它们分出来；只有手臂分开画（不相碰也不交叉、不在身体后面、手没有搭在头发上），而且图里没有双马尾或马尾辫时，才会分出来。分出来的每只手臂作为不带肘部的单个部件绕肩转动。

全身图满足以下条件时，可以保留全身来绑定，肘部也能弯曲：双臂自然下垂、不贴着身体，手里没拿东西；双腿之间留有空隙；头发没有扎起，全部垂在肩后；双眼都画出了下睫毛或下眼睑线；而且你有 Gemini 密钥。目前只做成过 Ember 一个，所以最后也可能只得到半身像。其他全身图要先裁成半身像：下巴以下保留的部分，要比眼睛到下巴的距离稍多一些。刚好裁到下巴下方的图同样会被拒绝。

</details>

<a id="auto-rig-layers-you-already-have"></a>

## 自动绑定你已有的图层

已经拆分好图层的素材，不需要 AI，也不需要安装。打开[编辑器](https://zeikar.dev/iki/editor/)，点 **Import layer set**，为每个部件各选一张 PNG，或者由同样这些图层组成的 PSD。自动绑定器会在浏览器里绑定它们，几秒就能完成，文件不会离开浏览器。点 **Export .iki** 下载模型。手边没有素材？[看它绑定一套示例图层](https://zeikar.dev/iki/editor/?sample)。

每个图层以对应的部件命名（`face`、`eye_L`、`mouth`、`hair_front`……），所有图层尺寸相同，每个部件都画在角色身上对应的位置。

<details>
<summary>图层命名与 PSD 规则</summary>

`Eye-L`、`eye l` 和 `eye_L.png` 都会被识别为 `eye_L`；`_L` 和 `_R` 指角色自己的左和右，所以 `eye_L` 在观众看来位于右侧。

| 图层                                                          | 说明                                                                                                                                                                                                                               |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `face`（必需）                                                | 头部的皮肤，不画眼睛                                                                                                                                                                                                               |
| `eye_L`、`eye_R`（必需）                                      | 两只眼睛。如果 `iris_*`、`lash_*` 和 `lash_lower_*` 各自单独成层，这一层就只画眼白：它会在睫毛下方闭合，虹膜（可附带 `pupil_*` 瞳孔和 `highlight_*` 高光）跟随视线移动。与皮肤分开绘制的双眼皮线 `crease_*` 闭眼时会沿着上睫毛落下 |
| `mouth`，或 `mouth_inner` + `lip_lower` + `lip_upper`（必需） | 一张闭合的嘴，可另加一张 `mouth_open`，张嘴时淡入切换过去；或者一套能折叠张开的嘴唇，可附带 `mouth_teeth` 和 `mouth_tongue`                                                                                                        |
| `brow_L`、`brow_R`                                            | 眉毛，随表情抬起和倾斜                                                                                                                                                                                                             |
| `nose`                                                        | 和脸分开画的鼻子，转头时位移比脸更大                                                                                                                                                                                               |
| `hair_front`、`hair_back`、`hair_side_L`、`hair_side_R`       | 前发和后发，靠弹簧摆动；以及耳边的侧发，根部藏在前发下面（需要 `hair_front`）                                                                                                                                                      |
| `body`、`arm_L`、`arm_R`                                      | 躯干，会呼吸和转动；以及自然下垂的手臂，可以抬起和弯曲（需要 `body`）                                                                                                                                                              |
| `blush_L`、`blush_R`                                          | 脸颊红晕，平时很淡，随表情加深                                                                                                                                                                                                     |
| `forearm_pose_L`、`forearm_pose_R`                            | 另画一只抬起的前臂，挥手时替换上去（需要对应的手臂）                                                                                                                                                                               |

绑定的好坏取决于拆分：眼睛直接画在脸上，或者头发是一整块，就没有东西可以分开来动。PSD 必须是这些图层的简单堆叠：每个图层都是一个可见的栅格部件，以部件命名，混合模式为正常，不透明度 100%。删掉背景层和草稿层，把组、蒙版、剪贴蒙版和效果合并进各自的部件；文字、形状、智能对象和调整图层同样会被拒绝，并逐个报出图层名（限 8 位 RGB，最大 6400 万像素，不支持 PSB）。如果只有一张合并好的图，请用上面的[切分](#cut-a-picture-you-already-have)。

</details>

智能体或脚本可以用 [`@ikijs/mcp`](./packages/mcp) 里的 `auto_rig_from_layers`，从 PNG 路径做同样的事；两者底层都是 [`@ikijs/editor`](./packages/editor#auto-rig) 里的 `generateIkiFromLayerSet` 函数。

<a id="see-your-model-move"></a>

## 让你的模型动起来

把 `.iki` 文件拖放到 [Playground](https://zeikar.dev/iki/playground/)，或点击 **Open .iki**。保持 **Idle** 开启，就能看它眨眼，目光跟着光标走；也可以点一个表情，或者拖动滑块亲自摆姿势。**Talk** 台词可以看到配合语音的嘴部动作：引擎本身不带音频，也没有口型同步，是这个页面根据录音的音量来设置 `ParamMouthOpenY`（[`voice.ts`](./examples/playground/src/voice.ts)），你的应用也照此来做。

<a id="play-a-model"></a>

## 播放模型

`.iki` 文件由 [`@ikijs/engine`](./packages/engine) 播放。它是一个 WebGL2 运行时，在你自己页面的 `<canvas>` 上绘制模型：

```bash
npm install @ikijs/engine @ikijs/format
```

```ts
import { IkiMotion, IkiPlayer } from "@ikijs/engine";
import { loadIkiModel, StandardParameter } from "@ikijs/format";

const canvas = document.querySelector("canvas")!;
// 换成你自己的文件；想先试试，就用这个：本页顶部的 Stella。
const url = "https://zeikar.dev/iki/playground/stella.iki";
const model = loadIkiModel(await (await fetch(url)).text());

const player = new IkiPlayer(canvas);
await player.load(model);

// 让角色自己动起来：眨眼、呼吸、视线游移、头发摆动。
const motion = new IkiMotion(
  model,
  (id) => player.getParameter(id),
  (id, value) => player.setParameter(id, value),
);

let mouthOpen = 0; // 0 到 1，来自你的口型同步

const tick = (now: number) => {
  motion.update(now);
  // 应用要控制的参数放在 update() 之后设置，这样才能覆盖它。
  player.setParameter(StandardParameter.MouthOpen, mouthOpen);
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
// 在 tick 之后启动，这样每一帧都用刚设好的姿势绘制。
player.start();
```

这就是全部的集成代码，放在 module 脚本里即可。引擎对你的应用一无所知：你设置参数（有名字的滑块，比如嘴部张合或头部角度），它负责绘制。自动绑定的模型共用同一套[标准参数 id](./packages/format/src/parameters.ts)，所以不需要为每个模型单独适配。表情、动作、循环（`Listening`、`Thinking`、`Swaying`）和视线目标，在 `IkiMotion` 上各只需一次调用（[用法](./packages/engine#motion-drivers)）。

只要支持 WebGL2 就能运行：浏览器、Electron 窗口、OBS 的浏览器源。没有原生运行时，也没有 Unity 运行时。如果角色要说话，这个循环不用你自己写：[`@charivo/render-iki`](https://www.npmjs.com/package/@charivo/render-iki) 在 Charivo 应用里渲染 `.iki` 模型，由 Charivo 的聊天、语音、口型同步和表情来驱动它。

<a id="made-with-iki"></a>

## 用 Iki 做出的作品

<p align="center">
  <a href="https://x.com/Elyvsaya/status/2132863115691950364"><img src="./.github/assets/made-with-elyvsaya.gif" width="260" alt="一个金发狐耳女孩先是大笑，然后吐着舌头眨起一只眼。" /></a>
</p>

**[Yuzuki（@Elyvsaya）](https://x.com/Elyvsaya)** 亲手画了这个狐耳角色，用 Nano Banana 3 拆分部件，用 Iki 完成绑定，并基于 Iki 引擎做了一个在浏览器里运行的虚拟主播工具，支持摄像头面部捕捉、14 种表情和供 OBS 使用的透明背景（[制作介绍](https://x.com/Elyvsaya/status/2132086354037375119)）。起点是 [@memuringo7544](https://x.com/memuringo7544) 公开的工作流程。经 Yuzuki 许可展示；角色和影片的版权归 Yuzuki 所有，不在本仓库的 MIT 许可范围内。

**[Hikari](https://github.com/JayDev-27/Hikari)**（作者 [JayDev-27](https://github.com/JayDev-27)）：住在 macOS 桌面上的动漫风伙伴，内置五个会说话、会做手势的 Iki 角色。

你也用 Iki 做了作品吗？[欢迎到 Discussions 里展示](https://github.com/zeikar/iki/discussions/categories/show-and-tell)。

<a id="what-it-is-not-yet"></a>

## 目前还做不到的事

- **不是 VTuber 应用。** Iki 本身没有摄像头面部捕捉：驱动角色的是你的代码，或者 [Charivo](https://github.com/zeikar/charivo) 这样的宿主应用。
- **不能像 3D 那样完整转头。** 角色是正面视图，左右各能转大约 30°。
- **不是 Live2D 播放器。** 它不能加载 Live2D 模型。
- **还不稳定。** 在 1.0 之前 `.iki` 格式仍可能变化：新版本可能会拒绝旧版本保存的模型（[详情](./packages/format#stability)）。

Iki 仍在积极改进，最近的很多改动都来自大家在使用中遇到的问题。如果缺少你需要的功能，或者哪里做得不够好，欢迎随手[提一个 issue](https://github.com/zeikar/iki/issues/new)：写几句就行，我们会看。

<a id="how-iki-compares-to-live2d-and-inochi2d"></a>

## Iki 与 Live2D、Inochi2D 对比

Live2D Cubism 是行业标准，比 Iki 成熟得多。[Inochi2D](https://inochi2d.com/) 是这个领域里成熟的开源项目。而 Iki 同时具备这三点：宽松的许可证、归你所有的纯 JSON 格式，以及 AI 智能体能搭建的绑定。

|                   | Live2D Cubism                                                           | Inochi2D               | Iki                                                                    |
| ----------------- | ----------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------- |
| 许可证            | 专有 SDK 许可；分发需要出版许可，另有豁免条件（[条款][live2d-license]） | BSD-2-Clause           | **MIT**，可免费商用                                                    |
| 编辑器            | Cubism Editor（付费 PRO 版，另有免费版）                                | Inochi Creator（开源） | 能自动绑定图层的浏览器编辑器，以及供工具使用的编辑库（早期）           |
| 模型格式          | `.moc3`，编译后的专有格式                                               | 开放                   | 纯 JSON，有类型、经过校验                                              |
| 运行时            | 原生 SDK，包括一个 Web SDK                                              | 原生（D 语言）         | TypeScript + WebGL2，`npm install`                                     |
| AI 智能体能否搭建 | —                                                                       | —                      | 能：Claude Code / Codex 插件可以画出角色，或从图中切出角色，再完成绑定 |
| 成熟度            | 行业标准                                                                | 成熟                   | 早期（0.x，schema 仍在定型）                                           |

[live2d-license]: https://www.live2d.com/en/sdk/license/

如果你现在就需要生产级的 2D 绑定，请用 Cubism。如果你想要一个能用脚本操作的开放 Web 格式，Iki 就是为此而做的。包括 Spine 在内，各自适合什么用途，详见[完整对比](https://zeikar.dev/iki/live2d-alternative/)（英文）。

<a id="packages"></a>

## 软件包

| 包                                               | 说明                                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| [`@ikijs/engine`](./packages/engine)             | 播放 `.iki` 模型的 WebGL2 运行时                                                        |
| [`@ikijs/format`](./packages/format)             | `.iki` 格式：类型、加载器和校验器                                                       |
| [`@ikijs/editor`](./packages/editor)             | 自动绑定器，以及一个不带界面的编辑核心（命令、撤销和重做），用于构建工具                |
| [`@ikijs/mcp`](./packages/mcp)                   | AI 助手调用的工具服务器（MCP）：合成并检查部件、切分图片、绑定、渲染姿势                |
| [`plugin/`](./plugin)                            | Claude Code / Codex 插件：角色技能和工具服务器一次装好                                  |
| [Playground](https://zeikar.dev/iki/playground/) | 示例模型，用滑块摆姿势；也可以载入你自己的 `.iki` 文件（[源码](./examples/playground)） |
| [编辑器](https://zeikar.dev/iki/editor/)         | 自动绑定图层，编辑部件、变形器和物理，导出 `.iki`（[源码](./examples/editor)）          |

想在本仓库上开发：准备好 Node 22.13 或更高版本和 pnpm 11，然后运行 `pnpm install`、`pnpm build` 和 `pnpm playground`。另见 [CONTRIBUTING.md](./CONTRIBUTING.md)、[路线图](./ROADMAP.md)和[发布记录](https://github.com/zeikar/iki/releases)。

<a id="faq"></a>

## 常见问题

**Iki 可以商用吗？** 可以。除了作为[用 Iki 做出的作品](#made-with-iki)展示的角色（归作者所有），本仓库的全部内容都采用 MIT 许可。对你做出来的模型，Iki 不主张任何权利。

**Iki 是用 AI 绑定的吗？** 绑定是自动完成的，由 AI 智能体来驱动：它负责画出或切出部件、读取检查结果并调整绑定。绑定器本身靠的是从图层像素中测量出的几何信息，所以它也能在完全不用 AI 的情况下在浏览器里运行。

**只有一张图片，能自动绑定吗？** 能，通过插件。插件会把[一张画好的正面图切成图层](#cut-a-picture-you-already-have)再绑定。它需要 AI 编程助手来读图，没有一键上传。

**Iki 能自动绑定 PSD 吗？** 能，但要是简单的 PSD：图层按部件命名，组、蒙版和效果都已合并（[做法](#auto-rig-layers-you-already-have)）。

**能用来做 AI 虚拟主播（AITuber）吗？** 能，这正是它的用途。你的应用，或者 [Charivo](https://github.com/zeikar/charivo) 这样的宿主，会根据 AI 的回复和语音来设置嘴部、视线和表情；它没有为真人 VTuber 准备的摄像头追踪。

**Iki 能导入 Live2D 模型吗？** 不能。`.moc3` 是专有的编译格式；Iki 有自己的开放格式，也没有针对 `.moc3` 的导入器。

<a id="license"></a>

## 许可证

MIT © Zeikar

示例角色同样采用 MIT 许可：包括 [`examples/playground/public`](./examples/playground/public) 里的 `.iki` 模型，以及 [`corpus`](./corpus) 里用来绑定它们的图片和图层。你可以把它们用在自己的应用里，可以修改，也可以商用分发，只需保留[许可声明](./LICENSE)。[用 Iki 做出的作品](#made-with-iki)中展示的内容归各自作者所有。
