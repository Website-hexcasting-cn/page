---
title: "基础图案和基本法术"
date: 2026-12-22
author: "彩羊 姬"
---

## 引言

在上一章《初入咒法》中，我们认识了法杖、媒质、Iota 与栈的概念。先公布一下上一章末尾那道小测试的答案：签名为 `entity, vector ->` 的图案会从栈顶依次**移除 2 个 Iota**（最上方的向量与紧贴其下的实体），并且**不压入任何新的 Iota**。

从这一章开始，我们将正式动手施法。要让自然回应你的意愿，通常只需要完成两件事：**用基础图案把目标信息放进栈里**，再**用基本法术把这些信息转化为世界中的真实效果**。

## 从“操作命名法”读懂图案

翻开**咒术笔记**时，你会看到满页的“精思”“纯化”“馏化”“策略”。它们并不是随意起的名字，而是直接暗示了这个图案会**消耗多少、压入多少 Iota**（详见 :book[hexcasting:casting/naming|操作命名法]）：

- **精思（Reflection）**：不消耗栈上内容，直接压入 `1` 个 Iota（`∅ → A`），例如获取施法者自己或一个固定数字。
- **纯化（Purification）**：消耗 `1` 个 Iota，转化后压入 `1` 个新 Iota（`A → B`），例如把实体变成它的坐标。
- **馏化（Distillation）**：消耗 `2` 个 Iota，合并计算后压入 `1` 个结果（`A, B → C`），例如加法运算、射线追踪。
- **分解 / 拆解（Decomposition / Disintegration）**：把 `1` 个 Iota 拆成 `2` 个或更多（`A → B, C, D...`），例如复制栈顶元素。
- **策略（Gambit）**：负责更灵活的栈重排、清理或控制流程，签名各不相同。
- **法术（Spell）**：名字往往直白明了（如“破坏方块”“构筑光源”“闪现”），它们会**消耗媒质**并直接改变世界。

记住操作命名法，之后查 **咒术笔记** 或使用[图案搜索](https://hexcasting.cn/patterns/?lang=zh_cn)时，扫一眼名字就能大致猜出它怎么用。

## 最常用的基础图案

### 1. 获取自己与视线

大多数入门法术都绕不开“我在哪”和“我看向哪”这两个问题（关于向量的几何含义可参考 :book[hexcasting:casting/vectors|向量入门]）：

- :pat[hexcasting:get_caster] **意识之精思**（`∅ → entity | null`）：将施法者自身作为实体 Iota（如 :iota[@steve]）压入栈顶。
- :pat[hexcasting:entity_pos/eye] **指南针之纯化**（`entity → vector`）：取出实体的**眼部坐标**向量（如 :iota[vec:{12.5, 65.62, -4.0}]）。如果想取脚部位置，则改用 :pat[hexcasting:entity_pos/foot] **指南针之纯化，第二型**。
- :pat[hexcasting:get_entity_look] **照准仪之纯化**（`entity → vector`）：取出实体当前视线所指的**单位方向向量**（长度恒为 `1`）。

### 2. 射线追踪三兄弟

有了眼部坐标（起点）和视线方向（方向向量），就能向准星方向发射一道射线，锁定远处的目标。以下三个图案每次成功执行都会消耗极少量媒质（`0.01` 紫水晶粉），若未命中目标则会压入 :iota[null]：

- :pat[hexcasting:raycast] **弓箭手之馏化**（`vector, vector → vector | null`）：返回视线命中的**方块坐标**。
- :pat[hexcasting:raycast/axis] **建筑师之馏化**（`vector, vector → vector | null`）：返回视线命中的**方块表面法向量**（例如看着方块顶面时返回 :iota[vec:{0, 1, 0}]，看着北面时返回 :iota[vec:{0, 0, -1}]）。
- :pat[hexcasting:raycast/entity] **侦查员之馏化**（`vector, vector → entity | null`）：返回视线命中的**实体**。

```hex
hexcasting:get_caster // 压入施法者实体
hexcasting:entity_pos/eye // 转换为眼部位置向量
hexcasting:get_caster // 再次压入施法者实体
hexcasting:get_entity_look // 转换为视线方向向量
hexcasting:raycast // 发射射线，得到命中的方块坐标
```
这种“我在我看弓箭手”的组合在法术中经常出现，又被称为**射线追踪曼怛罗**

### 3. 数值、调试与清栈

- **数字之精思**（`-> number`）：用来向栈顶压入具体数字，例如 :pat[Numerical Reflection: 2]。它的前半段决定正负，后半段的转折决定数值大小，具体规则可以直接在《咒术笔记》的:book[hexcasting:patterns/numbers|数字常量]条目中查阅。
- **基础运算**：:pat[hexcasting:add] 加法、:pat[hexcasting:sub] 减法、:pat[hexcasting:mul] 乘法、:pat[hexcasting:div] 除法。值得一提的是，它们不仅能算数字，也支持**向量加减**和**向量与数字相乘**，甚至包括向量的“点乘”和“叉乘”
- **基础栈操作**：
  - :pat[hexcasting:duplicate] **双子之分解**（`any -> any, any`）：把栈顶的 Iota 复制一份。
  - :pat[hexcasting:swap] **弄臣之策略**（`any, any -> any, any`）：交换栈顶最上面的两个 Iota 的位置。
  - :pat[hexcasting:2dup] **狄俄斯库里之策略** (`any, any -> any, any`): 复制栈顶的两个 iota。如 [0, 1] 变为 [0, 1, 0, 1]。
  - :pat[se,a] **簿记员之策略**：按标记丢弃栈中不需要的 Iota（单个 :pat[se,a] 就是把栈顶那一个删掉， 别名 初学者之策略），养成随手清栈的好习惯可以省去很多麻烦。

## 动手编排第一个法术

下面我们结合 :book[hexcasting:patterns/spells/basic|基础法术] 与 :book[hexcasting:patterns/spells/blockworks|方块工程]，由浅入深编排三个立即可用的实用咒术。

### 例 1：指哪挖哪——破坏方块

:pat[hexcasting:break_block] **破坏方块** 的签名是 `vector → ∅`，只需要一个方块坐标（消耗 `0.125` 粉媒质）。我们用射线追踪拿到准星所指的方块坐标，再交给它即可：

```hex
hexcasting:get_caster // 压入施法者实体
hexcasting:entity_pos/eye // 转换为眼部位置向量
hexcasting:get_caster // 再次压入施法者实体
hexcasting:get_entity_look // 转换为视线方向向量
hexcasting:raycast // 发射射线，得到命中的方块坐标
hexcasting:break_block // 破坏该坐标处的方块
```

你可以点击下方的推演卡片，逐步观察每画一笔时栈里的变化：

```hextrace
step: hexcasting:get_caster | 意识之精思：获取施法者自身
stack:
+ entity:施法者
---
step: hexcasting:entity_pos/eye | 指南针之纯化：实体 → 眼部坐标
stack:
+ vec:{10.5, 65.62, -4.5} // 眼部坐标
---
step: hexcasting:get_caster | 意识之精思：再次压入施法者
stack:
+ entity:施法者
vec:{10.5, 65.62, -4.5}
---
step: hexcasting:get_entity_look | 照准仪之纯化：实体 → 视线方向
stack:
+ vec:{0.0, -0.35, 0.94} // 单位方向向量
vec:{10.5, 65.62, -4.5}
---
step: hexcasting:raycast | 弓箭手之馏化：计算视线命中的方块坐标
stack:
+ vec:{10.0, 64.0, -1.0} // 命中的目标方块
---
step: hexcasting:break_block | 破坏方块：消耗坐标并挖掘目标
stack:
```

整个过程结束时，栈恰好恢复为空，施法自然终止。干净利落。

### 例 2：指哪亮哪——构筑光源的“贴面”技巧

现在我们想在准星指着的墙面放一团光，用到 :pat[hexcasting:conjure_light] **构筑光源**（`vector → ∅`，消耗 `1` 粉媒质）。

但新手在这里常会踩一个坑：如果直接把 :pat[hexcasting:raycast] 的结果交给 **构筑光源**，光球会被尝试塞进**固体方块内部**，结果无法生效。我们需要的其实是**紧贴着目标方块表面的那一格空气坐标**。

解决办法非常简单：把 **命中方块坐标**（:pat[hexcasting:raycast]）与 **命中表面法向量**（:pat[hexcasting:raycast/axis]）用 :pat[hexcasting:add] **加法之馏化** 相加，就能精准偏移 `1` 格，落到表面外侧的空气处。

```hex
hexcasting:get_caster
hexcasting:entity_pos/eye // 射线起点
hexcasting:get_caster
hexcasting:get_entity_look // 射线方向
hexcasting:2dup // 狄俄斯库里之策略：复制一份起点与方向，省去重复取值
hexcasting:raycast // 得到命中方块坐标 P
hexcasting:rotate_reverse // 把刚才的坐标 P 轮换到下方，露出备用起点与方向
hexcasting:raycast/axis // 得到命中表面法向量 N
hexcasting:add // 计算 P + N，得到贴面空气格坐标
hexcasting:conjure_light // 在该空气格构筑光源
```

在执行 :pat[hexcasting:add] 之前的那一瞬间，栈内正好堆叠着法向量与方块坐标：

```hexstack
+ vec:{0, 1, 0} // 建筑师之馏化：方块顶面的法向量 N
vec:{10, 64, -1} // 弓箭手之馏化：命中的方块坐标 P
```

两者相加后便得到 :iota[vec:{10, 65, -1}]，刚好落在方块正上方的空气中。同样的“坐标 + 法向量”套路，也适用于 :pat[hexcasting:place_block] **放置方块**， :pat[hexcasting:edify] **启迪树苗** 与 :pat[hexcasting:create_water] **制造水源**。

### 例 3：带数字参数的法术——闪现与驱动

不少基本法术除了目标之外，还需要一个**数字**或**带长度的向量**来控制强度。

**1. 向前闪现**

:pat[hexcasting:blink] **闪现** 的签名是 `entity, number → ∅`，会把目标实体沿其视线方向瞬移指定格数（支持 `-32` 到 `32` 之间的任意数，消耗 `2.5 × |距离|` 粉媒质）：

```hex
hexcasting:get_caster // 目标实体：施法者自己
数值之精思: 6 // 瞬移距离：向前 6 格
hexcasting:blink // 执行闪现（消耗 15 粉媒质）
```

**2. 视线方向弹射起步**

:pat[hexcasting:add_motion] **驱动** 的签名是 `entity, vector → ∅`，会给目标实体叠加一个速度向量（消耗 `向量长度²` 粉媒质）。因为我们需要同时用到施法者实体本身和它的视线方向，这里用 :pat[hexcasting:duplicate] **双子之分解**（`any → any, any`）先把施法者复制一份，再把单位视线向量用 :pat[hexcasting:mul] **乘法之馏化** 放大到合适的推力：

```hex
hexcasting:get_caster // 压入施法者实体
hexcasting:duplicate // 复制一份施法者，留一份给最后的“驱动”
hexcasting:get_entity_look // 消耗栈顶那份施法者，换取视线方向向量
数值之精思: 2 // 推力倍率
hexcasting:mul // 将单位方向向量拉长为 2 格/刻的推力向量
hexcasting:add_motion // 朝视线方向推动自己（消耗 4 粉媒质）
```

> 提示：向空中弹射时请注意摔落伤害：）

## 新手施法避坑

1. **留意 32 格施法范围**：在常态下，所有法术都只能作用于距离施法者 **32 格** 以内的坐标或实体；超出范围会直接招致事故。
2. **随手保持栈面清爽**：法杖的施法具有持久性——只要不潜行右键清栈，关闭网格后栈里剩下的 Iota 会一直保留到下一次打开。若某个法术中途出错或多了残留项，可以用 :pat[簿记员之策略: v] 丢掉，或退出后潜行右键重新开始。
3. **控制好媒质消耗**：像 :pat[hexcasting:raycast] 只需 `0.01` 粉，几乎可以忽略不计；但值得注意的是，一般情况下，用法杖无论如何自然都会消耗你物品栏中的一份媒质物品，比如使用弓箭手之馏化时背包里只有紫水晶粉，那么会直接消耗一份紫水晶粉，如果只有紫水晶碎片，那么消耗一个碎片。多余的**不退回**。
同时:pat[hexcasting:blink] 和 :pat[hexcasting:explode] 等法术的消耗会随参数快速攀升，调试新法术前务必确认背包里备足了紫水晶碎片或紫水晶粉，避免媒质耗尽无法施法。

## 结语

到这里，你已经掌握了咒法学最核心的施法：**获取实体 → 提取坐标/方向 → 运算或射线追踪 → 施放法术**。

不妨做个练习：试着把例 2 中的 :pat[hexcasting:conjure_light] 换成 :pat[hexcasting:create_water] 或 :pat[hexcasting:place_block]，或者把例 3 的 :pat[hexcasting:get_caster] 替换成 :iota[[get_caster,entity_pos/eye,get_caster,get_entity_look,raycast/entity]]，把你盯着的敌人驱动上天：）

下一章我们将继续深入**转义、列表与施法物品**，把常用法术封存进杂件与缀品，告别每次施法都要手绘一整串图案的麻烦。

谢谢您的阅读。