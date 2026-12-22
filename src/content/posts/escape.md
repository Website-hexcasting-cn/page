---
title: "转义、列表与施法物品"
date: 2026-12-22
author: "彩羊 姬"
description: "介绍图案转义、列表的基本操作，以及如何制作和使用施法物品"
---

## 图案转义

在上一章中，我们已经学会了用法杖绘制基础图案并施放一些简单的法术。不过在实际游玩时，每次想施放同一个法术都要打开网格从头画一遍，显然不太现实。如果我们想把一段法术存起来反复使用，首先得解决一个问题：平时在网格上画完一个图案，它就会立刻执行，怎样才能让它先不执行，而是作为 Iota 留在栈里呢？

这就需要用到**图案转义**，具体条目可以在 :book[hexcasting:patterns/patterns_as_iotas|图案转义] 中查看。

最常用的转义图案有三个：

- :pat[hexcasting:escape]（考察）：让紧随其后的下一枚图案不被执行，而是直接作为图案 Iota 压入栈顶。
- :pat[hexcasting:open_paren]（内省）与 :pat[hexcasting:close_paren]（反思）：成对使用。画下内省后，之后绘制的所有图案都不会立即执行，而是暂存在括号缓冲区里，直到画下反思时，把这期间的所有图案整体打包成一个**列表**压入栈顶。

比如我们想把上一章的“向前闪现 6 格”存成一段法术列表，只要在头尾套上内省和反思即可：

```hextrace
step: hexcasting:open_paren | 内省：开始转义后续图案
stack:
---
step: hexcasting:get_caster | 意识之精思：暂存进缓冲区
stack:
---
step: 数值之精思: 6 | 数值之精思：暂存进缓冲区
stack:
---
step: hexcasting:blink | 闪现：暂存进缓冲区
stack:
---
step: hexcasting:close_paren | 反思：闭合括号，打包为列表入栈
stack:
+ [hexcasting:get_caster, :pat[数值之精思: 6], hexcasting:blink]
```

这样绘制完成后，人物并不会立刻闪现，栈顶多出来的只是包含这三个图案的列表。

值得一提的是，如果需要在多层嵌套的内省和反思里转义内容，考察的优先级会高于括号本身，直接叠用很容易出错，这类情况可以查找 :book[hexcasting:patterns/advanced_escaping|高阶转义]寻找可用的图案。

## 列表

通过内省和反思打包出来的就是**列表**（List），在栈中用方括号表示，例如 :iota[[1, 2, 3]] 或 :iota[[hexcasting:get_caster, hexcasting:entity_pos/eye]]。列表里可以放图案，也可以放实体、向量、数字、列表等任意 Iota。

在 :book[hexcasting:patterns/lists|列表操作] 中有不少操作列表的图案，入门阶段认识下面几个就够用了：

- :pat[hexcasting:empty_list]（空无之精思，`∅ → list`）：压入一个空列表 :iota[[]]。
- :pat[hexcasting:singleton]（单体之纯化，`any → list`）：把栈顶的单个 Iota 放进一个单元素列表里。
- :pat[hexcasting:append]（整合之馏化，`list, any → list`）：将栈顶元素追加到次顶列表的末尾。
- :pat[hexcasting:add]（加法之馏化）：对两个列表使用时，会把它们拼接成一个列表。
- :pat[hexcasting:index]（选择之馏化，`list, number → any`）：按索引取出列表里的某一项。注意索引从 `0` 开始，`0` 是第一项，`1` 是第二项。
- :pat[hexcasting:splat]（群体之拆解，`list → many`）：拆掉列表外壳，把里面的元素按顺序摊开到栈上。

值得一提的是，栈内所有 Iota 的总大小是有上限的（`1023`）。普通 Iota 大小算 `1`，列表的大小则是它内部所有元素大小之和再加 `1`，超过上限会触发事故。

## 施法物品

有了能装下法术的列表，我们就可以把它写入**施法物品**，以后只要手持物品右键就能直接施放，不必再打开法杖网格。相关介绍可以查看 :book[hexcasting:items/hexcasting|施法物品] 和 :book[hexcasting:patterns/spells/hexcasting|制作施法物品]。

施法物品分为三种：

- **杂件**：用 :pat[hexcasting:craft/cypher] 制作（消耗约 `1` 个充能紫水晶），内部媒质耗尽后会直接损坏，无法重新充能。
- **缀品**：用 :pat[hexcasting:craft/trinket] 制作（消耗约 `5` 个充能紫水晶），媒质耗尽后不会损坏，充能后可以继续用。
- **造物**：用 :pat[hexcasting:craft/artifact] 制作（消耗约 `10` 个充能紫水晶），自身媒质耗尽后可以继续抽取背包里的紫水晶来施法，就和用法杖一样。

和法杖不同，施法物品每次使用时都会从一个全新的空栈开始执行，不会保留上一次施法留下的栈内容，所以写入其中的法术需要自己准备好所需的一切参数。

### 制作一件施法物品

三个制作法术的签名都是 `entity, list → ∅`。施放时需要把空白的杂件、缀品或造物拿在**另一只手（副手）**，而栈里的 `entity` 参数则是丢在地上的一堆**结晶态媒质物品**掉落物实体（紫水晶粉、紫水晶碎片或充能紫水晶都可以），它们会被吸收进去作为这件物品的媒质储库；栈顶的 `list` 就是你要写入的图案列表。

以制作一枚“向前闪现 6 格”的杂件为例：把空白杂件拿在副手，在脚边丢一组紫水晶，确保背包里还有足够的紫水晶支付制作本身的消耗，然后用法杖绘制：

```hex
hexcasting:get_caster
hexcasting:entity_pos/foot
数值之精思: 3
hexcasting:zone_entity/item // 扫描脚边 3 格内的掉落物列表
数值之精思: 0
hexcasting:index // 取出地上的紫水晶物品实体
{
  hexcasting:get_caster
  数值之精思: 6
  hexcasting:blink
}
hexcasting:craft/cypher // 若副手拿的是缀品或造物，换成对应图案即可
```

也可以直接把准星对准地上的紫水晶，用 :pat[hexcasting:raycast/entity]（侦查员之馏化）来取实体，替代上面的前六步：

```hex
hexcasting:get_caster
hexcasting:entity_pos/eye
hexcasting:get_caster
hexcasting:get_entity_look
hexcasting:raycast/entity // 直接选中准星所指的紫水晶实体
```

在画下 :pat[hexcasting:craft/cypher] 之前，栈内的情况如下：

```hexstack
+ [hexcasting:get_caster, :pat[数值之精思: 6], hexcasting:blink] // 待写入的法术列表
entity:紫水晶 // 作为媒质储库的紫水晶实体
```

画完最后一枚图案后，地上的紫水晶会被吸入副手的杂件里，此时这枚杂件就已经制作完成了。

### 充能与清除

缀品、造物（以及媒质之瓶）的媒质用完后，把它们拿在副手，往地上丢一组紫水晶并获取其物品实体，画下 :pat[hexcasting:recharge]（重新充能，`entity → ∅`，消耗约 `1` 个紫水晶碎片）就能给副手物品补充媒质，但不能超过其储库上限。

如果想改写缀品或造物里的法术，把它拿在副手，画下 :pat[hexcasting:erase]（清除物品，消耗约 `1` 个紫水晶粉）即可清空其中的法术和媒质，恢复成空白状态重新制作。

## 核心与法术书

除了施法物品，平时写咒术时还会经常用到 :book[hexcasting:items/focus|核心] 和 :book[hexcasting:items/spellbook|法术书]。它们不能直接右键施放，而是用来存放任意 Iota（法术书还可以翻页存多份）。

在 :book[hexcasting:patterns/readwrite|读取与写入] 中有两枚对应的图案：

- :pat[hexcasting:write]（书吏之策略，`any → ∅`）：将栈顶的 Iota 写入副手的核心或法术书当前页。
- :pat[hexcasting:read]（书吏之精思，`∅ → any`）：将副手的核心或法术书当前页里的 Iota 读回栈顶。

如果核心或法术书里存的是一段法术列表，平时并不需要专门做成施法物品，把它拿在副手，用法杖画下 :pat[hexcasting:read] 再接 :pat[hexcasting:eval]（赫尔墨斯之策略），就能直接读出来执行：

```hex
hexcasting:read // 读出副手核心或法术书中的列表
hexcasting:eval // 赫尔墨斯之策略：执行栈顶的图案列表
```

~用熟练了之后，一本法术书配一个造物就能顶半背包的缀品。~

## 结语

本章教程到此结束。读者可以试着把上一章的构筑光源法术打包进缀品，或者存进核心里用书吏之精思和赫尔墨斯之策略直接调用。

下一章将正式介绍元运行、条件分支与循环，详细讲解赫尔墨斯之策略与托特之策略的用法。

谢谢您的阅读。