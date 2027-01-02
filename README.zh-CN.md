<div align="center">

# Iki

<h3>支持 AI 绑定的开源 Live2D 替代方案。</h3>

开放的角色格式、可由你的 AI 智能体操作的自动绑定器，以及 Web 运行时。全部采用 MIT 许可证，无需 Cubism SDK。

<sub>息（呼吸）· 生き（生命）· 粋（潇洒）——日语里都读作 iki</sub>

[English](./README.md) | [日本語](./README.ja.md) | 简体中文

[![@ikijs/engine on npm](https://img.shields.io/npm/v/@ikijs/engine?label=%40ikijs%2Fengine&color=cb3837&logo=npm)](https://www.npmjs.com/package/@ikijs/engine)
[![@ikijs/engine downloads per month](https://img.shields.io/npm/dm/@ikijs/engine?color=cb3837)](https://www.npmjs.com/package/@ikijs/engine)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**[▶ 在线演示：来见见 Stella](https://zeikar.dev/iki/playground/?model=stella)** · **[在浏览器里绑定示例角色](https://zeikar.dev/iki/editor/?sample)** · **[用 AI 制作](#make-a-character-with-ai)** · **[在你的网页里使用](#play-a-model)**

</div>

本文译自英文版 README，内容如有出入，以英文版为准。

<table align="center">
  <tr>
    <th colspan="3">Stella</th>
    <th colspan="3">Kuro</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=stella"><img src="./.github/assets/stella-picture.png" width="190" alt="一张画好的正面图：穿开衫、薰衣草色头发的女孩。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=stella"><img src="./.github/assets/stella-rigged.webp" width="190" alt="经 Iki 绑定后的同一张图：她环顾四周，边说话边左右摇摆，冲你眨了眨一只眼，大笑，吃了一惊，闭上眼赌气扭过头，又偷偷瞄过来一眼，最后笑着消了气。" /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=kuro"><img src="./.github/assets/kuro-picture.png" width="190" alt="一张画好的正面图：戴铃铛项圈的黑发猫耳女孩。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=kuro"><img src="./.github/assets/kuro-rigged.webp" width="190" alt="经 Iki 绑定后的同一张图：她耷拉着猫耳生闷气，竖起耳朵，大笑，一脸得意地说话，冲你眨了眨一只眼，吃了一惊，紧闭双眼摇头，最后赌气扭过头去。" /></a></td>
  </tr>
</table>

<p align="center"><sub>两者都来自一张画好的图：图层由 AI 绘制，动作由 Iki 的自动绑定器完成，全程无需手动绑定。</sub></p>

**Iki** 在网页里播放 2D 动画角色：它们会眨眼、四处张望、说话、转头和点头，头发也会随之摆动。它可以免费替代 Live2D 和 [Inochi2D](https://inochi2d.com/)，专为由 AI 驱动的角色而做：AI 虚拟主播（AITuber）、AI 伴侣、你的 Web 应用里的虚拟形象。

<a id="ember"></a>

<table align="center">
  <tr>
    <th colspan="3">Ember</th>
    <th colspan="3">Volt</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-picture.png" width="90" alt="一张画好的正面全身图：留着黑色长发、头发内层为红色的女孩，身穿西装外套、百褶裙和系带靴。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-rigged.webp" width="290" alt="经 Iki 绑定后的同一张图，左边是全身，右边是特写：她双脚站定、扭动腰胯环顾四周，一手搭在腰间，冲你眨了眨一只眼，大笑，跳舞时裙摆飘动，吃了一惊，双手叉腰赌气扭过头去，最后笑着消了气。" /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=volt"><img src="./.github/assets/volt-picture.png" width="90" alt="一张画好的正面全身图：粉色头发里夹着蓝色发丝、别着闪电发夹的女孩，身穿运动夹克、短裤和运动鞋。" /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=volt"><img src="./.github/assets/volt-rigged.webp" width="290" alt="经 Iki 绑定后的同一张图，左边是全身，右边是特写：她环顾四周，一手叉腰向两侧拉伸，双手叉腰大笑，弯着手臂原地轻轻弹跳，眨了眨一只眼，最后吃了一惊。" /></a></td>
  </tr>
</table>

<p align="center"><sub>Ember 和 Volt，两个全身角色，各来自一张图，加上智能体专门为她们写的脚本；Volt 的手是重新画的。<a href="https://zeikar.dev/iki/playground/?model=ash">Ash</a> 也是这样做出来的。哪些图适合做成全身角色，见<a href="./plugin#what-pictures-work">这里</a>（英文）。</sub></p>

手上有什么，就从哪里开始：

| 你手上有                                                | 会发生什么                                                  | 你需要                    |
| ------------------------------------------------------- | ----------------------------------------------------------- | ------------------------- |
| [一张画好的图](#cut-a-picture-you-already-have)         | 插件把图切成图层，补画出每个图层遮住的部分，再完成绑定      | Claude Code 或 Codex      |
| [一张图，加上其他 AI 智能体](#with-any-ai-agent)        | Gemini 把图画成一个个图层，你的智能体通过工具服务器完成绑定 | 能运行 MCP 服务器的智能体 |
| [一句话](#describe-a-character)                         | 图像生成模型画出角色，插件再把图切成图层并完成绑定          | Claude Code 或 Codex      |
| [图层（PNG 或 PSD）](#auto-rig-layers-you-already-have) | 编辑器在你的浏览器里完成绑定：不用 AI，不用安装，也不用上传 | 一个浏览器                |

无论走哪条路，最终都会得到一个 `.iki` 文件：归你所有的纯 JSON，贴图也包含在内（[格式说明](./packages/format#the-model)）。想看它在应用里的样子，可以到 [Charivo](https://github.com/zeikar/charivo)（我做的会说话 AI 角色框架）的在线演示里，和 [Twin](https://charivo.vercel.app/?character=twin) 或 [Mint](https://charivo.vercel.app/?character=mint) 聊聊。

状态：早期阶段（0.x），发布频繁（[目前还做不到的事](#what-it-is-not-yet)）。

<a id="play-a-model"></a>

## 播放模型

只想看看 `.iki` 文件，把它拖放到 [Playground](https://zeikar.dev/iki/playground/) 即可。要放进你自己的网页，把下面的内容存为 `index.html`，用浏览器打开，不需要安装任何东西：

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

  // 本页顶部的 Stella。
  const url = "https://zeikar.dev/iki/playground/stella.iki";
  const model = loadIkiModel(await (await fetch(url)).text());

  const player = new IkiPlayer(document.querySelector("canvas"));
  await player.load(model);

  // 眨眼、呼吸、游移的视线、头发摆动。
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
  // 在 tick 之后启动，这样每一帧都用刚设好的姿势绘制。
  player.start();
</script>
```

背景是透明的，所以同一个文件也可以用作 OBS 的浏览器源。要显示你自己的角色，把 `url` 换掉即可。直接以文件方式打开的页面无法读取你硬盘上的 `.iki`，所以请用本地服务器打开这个文件夹（`npx serve`），或把 `.iki` 托管到允许跨域请求（CORS）的地方。import 总是加载最新版本；要长期使用的页面，请分别固定两个包各自的版本（`@ikijs/engine@x.y.z`、`@ikijs/format@x.y.z`）。

在应用里，同样的代码可以直接用 npm 包运行：

```bash
npm install @ikijs/engine @ikijs/format
```

你的应用通过设置参数来驱动角色。参数就是有名字的滑块，比如嘴部张合或头部角度：

```ts
import { StandardParameter } from "@ikijs/format";

const tick = (now: number) => {
  motion.update(now);
  // 应用要控制的参数放在 update() 之后设置，这样才能覆盖它。
  player.setParameter(StandardParameter.MouthOpen, mouthOpen); // 0 到 1，来自你的口型同步
  requestAnimationFrame(tick);
};
```

自动绑定的模型共用同一套[参数 id](./packages/format/src/parameters.ts)，所以不需要为每个模型单独适配。表情、动作、循环和视线目标，在 `IkiMotion` 上各只需一次调用（[用法](./packages/engine#motion-drivers)）。只要支持 WebGL2 就能运行：比如浏览器或 Electron 窗口。没有原生运行时，也没有 Unity 运行时。

**如果角色要说话**，请用 [Charivo](https://github.com/zeikar/charivo)。Iki 负责绘制角色，Charivo 通过 [`@charivo/render-iki`](https://www.npmjs.com/package/@charivo/render-iki)，用聊天、语音、口型同步和表情来驱动它。可以参考它的 [React（Next.js）示例](https://github.com/zeikar/charivo/tree/main/examples/web)，打开时加上 `?character=twin` 就会显示 Iki 角色。

<a id="make-a-character-with-ai"></a>

## 用 AI 制作角色

一个插件，[Claude Code](https://github.com/anthropics/claude-code) 和 [Codex](https://github.com/openai/codex) 都能用：给它一张图，或者只用文字描述，就能得到绑定好的角色。推荐使用 **Claude Opus 5.6** 或 **GPT-6.3 Astra**，效果最好。要安装它，对 Claude Code 或 Codex 说：

```text
Read the README at https://github.com/zeikar/iki and install its plugin
```

<details>
<summary>也可以自己安装</summary>

```bash
# Claude Code
claude plugin marketplace add zeikar/iki
claude plugin install iki@iki

# Codex
codex plugin marketplace add zeikar/iki
codex plugin add iki@iki
```

</details>

插件要在新会话里才会加载，所以请先新开一个会话，再[用你的图](#cut-a-picture-you-already-have)或[用文字描述](#describe-a-character)来制作角色。它需要 Node 22 或更高版本，以及 Chrome、Edge 或 Chromium（[前置条件](./plugin#prerequisites)，英文）。

插件的工具也接受智能体自己制作的部件和弹簧。下面两例中，Claude 为每个角色各写了一个脚本，把 Ash 的头发和 Ember 脑后的长发切成发缕，并用弹簧带动：

<table align="center">
  <tr>
    <th>Ash</th>
    <th>Ember</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ash"><img src="./.github/assets/ash-strands.webp" width="400" alt="两个银发青年 Ash 并排，同步转头、点头、歪头：左边的头发整片摆动，右边的发缕分开摆动。" /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-strands.webp" width="400" alt="两个 Ember 并排，同步转头、歪头：左边的长发整片摆动，右边的发缕散开、拖在身后，再一缕缕先后停下。" /></a></td>
  </tr>
</table>

<p align="center"><sub>每组左边是自动绑定做出的头发动作，右边把头发切成了发缕：Ash 22 缕，Ember 21 缕。插件不会自动做到这一步。</sub></p>

<a id="cut-a-picture-you-already-have"></a>

### 切分你已有的图

插件会把图拆成图层，将内置嘴部图层对齐到嘴上，再完成全部绑定。Google 的 Nano Banana 3 画出的图层效果最好，而且没有 API 密钥也能用：

| 图层来源                               | 费用                                | 你要做的                                                                                                      | 被头发和衣服遮住的部分                   |
| -------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| **Gemini 网页版**                      | 不另收费                            | 分两次粘贴插件给的提示词，再下载生成的十来张图片                                                              | 由 Nano Banana 3 绘制                    |
| **Gemini API**                         | 两次请求，约 0.80 美元              | 启动智能体之前，把已开通付费的 [`GEMINI_API_KEY`](https://ai.google.dev/gemini-api/docs/api-key) 设为环境变量 | 由 Nano Banana 3 绘制                    |
| **Codex 图像工具**（实验性，仅限半身） | 占用 ChatGPT 套餐额度，6 到 11 张图 | 设置好 [Codex](#describe-a-character)                                                                         | 用周围的颜色填补（要求全部图层时则画出） |
| **只用原图**                           | 不另收费                            | 无                                                                                                            | 用周围的颜色填补                         |

复制你想用的那种方式的请求。如果只用原图，或者还没想好，只发第一句就行，插件会问你选哪种。

**Gemini 网页版**

```text
Rig my-character.png with Iki. No API key, use the Gemini web app:
have it draw the picture's layers, and the eyes and brows as layers too.
```

**Gemini API**

```text
Rig my-character.png with Iki. Use my GEMINI_API_KEY:
have Nano Banana 3 draw its layers, and the eyes and brows as layers too.
```

没有 Gemini，或者不想用？可以让插件改用 Codex 图像工具。这种方式还在实验阶段，最好只用来画眼睛和眉毛（[我们的试用结果](./plugin#what-each-step-uses)，英文）。

图必须是纯色背景的正面图，双眼都露出来（[哪些图可以用](./plugin#what-pictures-work)，英文）。使用 Gemini 时，图会发送给 Google；使用 Codex 时，会发送给 OpenAI。要把眼睛和眉毛也画成图层，角色还必须双眼睁开，并且每只眼睛都画出了下眼睑线或下睫毛。

还可以补画符合你画风的嘴和表情用的眼睛，做每一项之前插件都会先问你（[可选补画](./plugin#optional-extras)、[每一步用到什么、花多少钱](./plugin#what-each-step-uses)，均为英文）。

<a id="describe-a-character"></a>

### 描述一个角色

还没有图？插件会先让图像模型画几张，由你选定一张，再用[上面任意一种方式](#cut-a-picture-you-already-have)拆分图层并绑定。这样说：

```text
Make me an Iki character: long wavy honey-blonde hair, amber eyes, a green knit vest
```

画图用的是 Codex CLI 的图像工具（[会计费](./plugin#what-each-step-uses)，每张几分钟），在 Claude Code 里也一样：请安装 [Codex](https://github.com/openai/codex)，并用 ChatGPT 套餐运行一次 `codex login`。没有 Codex 的话，插件会把提示词交给你，用别的图像工具来画。模型位于你运行插件的文件夹下的 `iki-char/character.iki`。

[全身角色](./plugin#a-full-body)也是同样的做法，但图层必须由 Gemini 来画，用网页版或 API 都行，[Ember 和 Volt](#ember) 就是这样做出来的。

<a id="with-any-ai-agent"></a>

### 用其他 AI 智能体制作

没有 Claude Code 或 Codex？只要智能体能运行 [MCP](https://modelcontextprotocol.io/) 服务器，就能用 Iki 绑定一张图：你让 Gemini 应用画出图层，剩下的交给智能体。这样告诉它：

```text
Read https://github.com/zeikar/iki/blob/main/packages/mcp/ANY-AGENT.md and rig my-character.png with Iki. Walk me through the steps that are mine.
```

[这份指南](./packages/mcp/ANY-AGENT.md)（英文）很短，自己照着做也行。这条路因 [@memuringo7544 的文章](https://x.com/memuringo7544/status/2130646166211822037)（日文）而流行开来。

<a id="auto-rig-layers-you-already-have"></a>

## 自动绑定你已有的图层

已经拆分好图层的素材，不需要 AI，也不需要安装。打开[编辑器](https://zeikar.dev/iki/editor/)，点 **Import layer set**，为每个部件各选一张 PNG，或者由同样这些图层组成的简单 PSD。绑定在浏览器里几秒就能完成，文件不会离开浏览器；点 **Export .iki** 下载模型。手边没有素材？[看它绑定一套示例图层](https://zeikar.dev/iki/editor/?sample)。

每个图层以对应的部件命名（`face`、`eye_L`、`mouth`、`hair_front`……），所有图层尺寸相同，每个部件都画在角色身上对应的位置。详见[图层命名](./examples/editor#layer-names)和 [PSD 规则](./examples/editor#psd-rules)（英文）。在智能体里请用[工具服务器](./packages/mcp#readme)，在脚本里请用 [`@ikijs/editor`](./packages/editor#auto-rig)。

<a id="made-with-iki"></a>

## 用 Iki 做出的作品

<p align="center">
  <a href="https://x.com/Elyvsaya/status/2132863115691950364"><img src="./.github/assets/made-with-elyvsaya.gif" width="260" alt="一个金发狐耳女孩先是大笑，然后吐着舌头眨起一只眼。" /></a>
</p>

<p align="center"><sub><a href="https://x.com/Elyvsaya">Yuzuki</a> 亲手绘制了这个角色，并从 <a href="https://x.com/memuringo7544">@memuringo7544</a> 公开的工作流程出发，用 Nano Banana 3 拆分部件，用 Iki 完成绑定。<br />经 Yuzuki 许可展示；角色和影片的版权归 Yuzuki 所有，不在本仓库的 MIT 许可范围内。</sub></p>

| 作品                                               | 作者                                            | 简介                                                                                                                                                   |
| -------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 浏览器虚拟主播工具                                 | [Yuzuki](https://x.com/Elyvsaya)                | 基于 Iki 引擎，驱动上面这个角色，支持摄像头面部捕捉、14 种表情和供 OBS 使用的透明背景（[制作介绍](https://x.com/Elyvsaya/status/2132086354037375119)） |
| [Hikari](https://github.com/JayDev-27/Hikari)      | [JayDev&#8209;27](https://github.com/JayDev-27) | 住在 macOS 桌面上的动漫风伙伴，内置五个会说话、会做手势的 Iki 角色                                                                                     |
| [Rexclaw](https://github.com/Codemarchant/rexclaw) | [Codemarchant](https://github.com/Codemarchant) | 可以语音对话的伙伴应用，支持 Windows、macOS 和 Linux，内置五个角色，每个都有 3D 和 Iki 2D 两种形象                                                     |
| [Kanadeus](https://github.com/Linaqruf/kanadeus)   | [Linaqruf](https://github.com/Linaqruf)         | 一个角色动画工作室，用一张插画做出会动的角色，并由你来编排表演                                                                                         |

你也用 Iki 做了作品吗？[欢迎到 Discussions 里展示](https://github.com/zeikar/iki/discussions/categories/show-and-tell)。

<a id="what-it-is-not-yet"></a>

## 目前还做不到的事

- **不是 VTuber 应用。** 没有摄像头面部捕捉：驱动角色的是你的代码，或者 [Charivo](https://github.com/zeikar/charivo) 这样的宿主应用。
- **不能像 3D 那样完整转头。** 角色是正面视图，左右各能转大约 30°。
- **不是 Live2D 播放器。** Iki 没有使用 Live2D 的任何软件，也不能加载它的模型（`.moc3`）。
- **还不稳定。** 在 1.0 之前 `.iki` 格式仍可能变化：新版本可能会拒绝旧版本保存的模型（[详情](./packages/format#stability)）。

如果缺少你需要的功能，或者哪里做得不够好，欢迎随手[提一个 issue](https://github.com/zeikar/iki/issues/new)：写几句就行，我们会看。

<a id="how-iki-compares-to-live2d-and-inochi2d"></a>

## Iki 与 Live2D、Inochi2D 对比

Live2D Cubism 是行业标准，比 Iki 成熟得多。[Inochi2D](https://inochi2d.com/) 是这个领域里成熟的开源项目。而 Iki 同时具备这三点：宽松的许可证、归你所有的纯 JSON 格式，以及 AI 智能体能搭建的绑定。

|                   | Live2D Cubism                                                           | Inochi2D               | Iki                                                                                                       |
| ----------------- | ----------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------- |
| 许可证            | 专有 SDK 许可；分发需要出版许可，另有豁免条件（[条款][live2d-license]） | BSD-2-Clause           | **MIT**，可免费商用                                                                                       |
| 编辑器            | Cubism Editor（付费 PRO 版，另有免费版）                                | Inochi Creator（开源） | 能自动绑定图层的浏览器编辑器，以及供工具使用的编辑库（早期）                                              |
| 模型格式          | `.moc3`，编译后的专有格式                                               | 开放                   | 纯 JSON，有类型、经过校验                                                                                 |
| 运行时            | 原生 SDK，包括一个 Web SDK                                              | 原生（D 语言）         | TypeScript + WebGL2，`npm install`                                                                        |
| AI 智能体能否搭建 | —                                                                       | —                      | 能：Claude Code / Codex 插件可以画出角色，或从图中切出角色，再完成绑定；其他智能体可以用工具服务器（MCP） |
| 成熟度            | 行业标准                                                                | 成熟                   | 早期（0.x，schema 仍在定型）                                                                              |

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

**Iki 是用 AI 绑定的吗？** 绑定是自动完成的，由 AI 智能体来驱动：它负责画出或切出部件、读取检查结果并调整绑定。绑定器本身靠的是从图层像素中测量出的几何信息，所以它也能在完全不用 AI 的情况下在浏览器里运行。

**只有一张图片，能自动绑定吗？** 能，通过插件。插件会把[一张画好的正面图切成图层](#cut-a-picture-you-already-have)再绑定。先让 Gemini 画好图层，[其他 AI 智能体](#with-any-ai-agent)也能做到。没有一键上传。

**能用来做 AI 虚拟主播（AITuber）吗？** 能，这正是它的用途。你的应用，或者 [Charivo](https://github.com/zeikar/charivo) 这样的宿主，会根据 AI 的回复和语音来设置嘴部、视线和表情。

<a id="license"></a>

## 许可证

MIT © Zeikar，可免费商用。对你做出来的模型，Iki 不主张任何权利。

示例角色同样采用 MIT 许可：包括 [`examples/playground/public`](./examples/playground/public) 里的 `.iki` 模型，以及 [`corpus`](./corpus) 里用来绑定它们的图片和图层。分发时请保留[许可声明](./LICENSE)。[用 Iki 做出的作品](#made-with-iki)中展示的内容归各自作者所有。
