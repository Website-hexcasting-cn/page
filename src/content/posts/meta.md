---
title: "元运行、分支与循环"
date: 2026-12-23
author: "彩羊 姬"
description: "介绍赫尔墨斯之策略、占卜师之提整、托特之策略与卡戎之策略的基本用法"
---

## 赫尔墨斯之策略

在上一章末尾，我们简单提到了用 :pat[hexcasting:read] 读出法术书里的列表，再交给 :pat[hexcasting:eval] 来执行。这类“把图案列表当作数据来调度执行”的操作，在手册中归类在 :book[hexcasting:patterns/meta|元运行] 这一章。

:pat[hexcasting:eval]（**赫尔墨斯之策略**，`evaluatable → many`）的作用很直接：从栈顶移除一个可运行的 Iota（图案列表，或者单个图案 Iota），然后像你在法杖网格上亲手画出来一样运行它。

如果给赫尔墨斯之策略传入一个空列表 :iota[[]]，它不会报错，只是什么也不做。这个特性在写条件判断时很实用。

不过值得一提的是，对赫尔墨斯之策略而言，**执行列表**和**执行单个图案 Iota** 并不是完全相同的行为：执行列表时，它会在外层建立一道“施法边界”；而执行单个图案 Iota 时，它**不会**建立新的边界。平时运行普通法术感觉不出差别，但一旦配合后面的卡戎之策略，这个区别就会非常关键。

## 条件分支

平时施法时，我们经常会遇到“先看情况，再决定要不要执行”的场景。例如用 :pat[hexcasting:raycast] 做射线追踪时，如果准星对着天空，它会返回 :iota[null]，这时候直接接 :pat[hexcasting:break_block] 就会触发事故。

要想让法术学会判断，先得认识 :book[hexcasting:patterns/logic|逻辑运算] 里的**布尔值**（:iota[true] 和 :iota[false]）。获取布尔值常见的方式有两种：

- 比较图案：如 :pat[hexcasting:equals]（相等之馏化）、:pat[hexcasting:not_equals]（不等之馏化）、:pat[hexcasting:greater]（至大之馏化）、:pat[hexcasting:less]（至小之馏化），比较两个 Iota 后返回布尔值。
- :pat[hexcasting:bool_coerce]（占卜师之纯化，`any → bool`）：直接把任意 Iota 转成布尔值。数字 `0`、:iota[null]、:iota[false] 以及空列表 :iota[[]] 会变成 :iota[false]，其余所有内容都会变成 :iota[true]。

拿到布尔值之后，就可以用 :pat[hexcasting:if]（**占卜师之提整**，`bool, any, any → any`）做二选一。它在栈上的参数顺序从下到上依次是：布尔值、真分支、假分支。当布尔值为 :iota[true] 时，保留真分支、丢弃假分支；为 :iota[false] 时则相反。

需要注意的是，占卜师之提整只负责在栈上留下被选中的那个 Iota，本身不会执行它。所以通常会在它后面紧跟一枚 :pat[hexcasting:eval]。

下面就是一个带防空挥检查的远程破坏方块：

```hex
hexcasting:get_caster
hexcasting:entity_pos/eye
hexcasting:get_caster
hexcasting:get_entity_look
hexcasting:raycast // 得到方块坐标，未命中时为 Null
hexcasting:duplicate // 复制一份拿去判断
hexcasting:bool_coerce // 坐标变为 True，Null 变为 False
{
  hexcasting:break_block // 真分支：破坏方块
}
{
  簿记员之策略: v // 假分支：把留在栈里的 Null 丢掉
}
hexcasting:if // 按布尔值二选一
hexcasting:eval // 执行留下的那个列表
```

如果准星没有指到任何方块，这 15 笔在栈上的完整变化如下：

```hextrace
step: hexcasting:get_caster | 意识之精思：压入施法者实体
stack:
+ entity:施法者
---
step: hexcasting:entity_pos/eye | 指南针之纯化：实体 → 眼部坐标
stack:
+ vec:{10.5, 65.62, -4.5}
---
step: hexcasting:get_caster | 意识之精思：再次压入施法者实体
stack:
+ entity:施法者
vec:{10.5, 65.62, -4.5}
---
step: hexcasting:get_entity_look | 照准仪之纯化：实体 → 视线方向
stack:
+ vec:{0.0, 0.85, 0.52} // 朝向天空的视线
vec:{10.5, 65.62, -4.5}
---
step: hexcasting:raycast | 弓箭手之馏化：未命中方块，返回 Null
stack:
+ null
---
step: hexcasting:duplicate | 双子之分解：复制一份射线结果用于判断
stack:
+ null
null
---
step: hexcasting:bool_coerce | 占卜师之纯化：Null 转为 False
stack:
+ false
null
---
step: hexcasting:open_paren | 内省：开启真分支括号
stack:
false
null
---
step: hexcasting:break_block | 破坏方块：暂存进括号缓冲区（未执行）
stack:
false
null
---
step: hexcasting:close_paren | 反思：闭合括号，压入真分支列表
stack:
+ [hexcasting:break_block]
false
null
---
step: hexcasting:open_paren | 内省：开启假分支括号
stack:
[hexcasting:break_block]
false
null
---
step: 簿记员之策略: v | 簿记员之策略：暂存进括号缓冲区（未执行）
stack:
[hexcasting:break_block]
false
null
---
step: hexcasting:close_paren | 反思：闭合括号，压入假分支列表
stack:
+ [:pat[簿记员之策略: v]]
[hexcasting:break_block]
false
null
---
step: hexcasting:if | 占卜师之提整：条件为 False，留下假分支
stack:
+ [:pat[簿记员之策略: v]]
null
---
step: hexcasting:eval | 赫尔墨斯之策略：执行假分支，清理掉栈底的 Null
stack:
```

这样不管有没有指到方块，施法结束后栈都是空的，也不会因为空挥报事故。

## 循环与批量操作

当我们需要对列表里的每一个元素都执行同一段操作时，就要用到 :pat[hexcasting:for_each]（**托特之策略**，`evaluatable, list → list`）。

注意它的签名顺序：栈顶是数据列表（`list`），次顶是要运行的图案列表（`evaluatable`）。如果你手里已经先拿到了数据列表，可以在后面画完图案列表，再用 :pat[hexcasting:swap]（弄臣之策略）交换一下两者位置。

托特之策略的执行方式和一般意义上的循环略有不同，理解它的子栈机制很重要：

1. 托特会先从栈顶弹出数据列表和图案列表，把此时栈里剩下的内容记为“初始栈底”。
2. 对数据列表里的每一个元素，托特都会把这份初始栈底完整复制一份，再把当前元素压到栈顶，然后运行那段图案列表。
3. 所有元素都跑完后，托特会把每次运行结束后子栈里剩余的全部元素按顺序收进同一个新列表，压在空栈上返回。

### 例子 1：击飞周围的怪物

先用 :pat[hexcasting:zone_entity/monster] 扫描周围 `8` 格内的怪物列表，再用托特依次对每只怪物施放向上的 :pat[hexcasting:add_motion]：

```hex
{
  hexcasting:const/vec/py // 向上单位向量 (0, 1, 0)
  数值之精思: 1.5
  hexcasting:mul // 拉长为 (0, 1.5, 0)
  hexcasting:add_motion // 推动当前这只怪物
}
hexcasting:get_caster
hexcasting:entity_pos/eye
数值之精思: 8
hexcasting:zone_entity/monster // 获取周围 8 格内的怪物列表
hexcasting:for_each // 逐个推动，返回空列表 []
簿记员之策略: v // 丢掉返回的空列表
```

这 12 笔在主栈上的完整变化如下：

```hextrace
step: hexcasting:open_paren | 内省：开启循环体括号
stack:
---
step: hexcasting:const/vec/py | 向量之精思，+Y型：暂存进缓冲区
stack:
---
step: 数值之精思: 1.5 | 数值之精思：暂存进缓冲区
stack:
---
step: hexcasting:mul | 乘法之馏化：暂存进缓冲区
stack:
---
step: hexcasting:add_motion | 驱动：暂存进缓冲区
stack:
---
step: hexcasting:close_paren | 反思：闭合括号，压入待执行的图案列表
stack:
+ [hexcasting:const/vec/py, :pat[数值之精思: 1.5], hexcasting:mul, hexcasting:add_motion]
---
step: hexcasting:get_caster | 意识之精思：压入施法者
stack:
+ entity:施法者
[hexcasting:const/vec/py, :pat[数值之精思: 1.5], hexcasting:mul, hexcasting:add_motion]
---
step: hexcasting:entity_pos/eye | 指南针之纯化：转为眼部坐标
stack:
+ vec:{10.5, 65.62, -4.5}
[hexcasting:const/vec/py, :pat[数值之精思: 1.5], hexcasting:mul, hexcasting:add_motion]
---
step: 数值之精思: 8 | 数值之精思：压入扫描半径 8
stack:
+ 8
vec:{10.5, 65.62, -4.5}
[hexcasting:const/vec/py, :pat[数值之精思: 1.5], hexcasting:mul, hexcasting:add_motion]
---
step: hexcasting:zone_entity/monster | 区域之馏化：获取怪物列表
stack:
+ [entity:僵尸, entity:骷髅]
[hexcasting:const/vec/py, :pat[数值之精思: 1.5], hexcasting:mul, hexcasting:add_motion]
---
step: hexcasting:for_each | 托特之策略：依次推动每只怪物，子栈均为空，返回 []
stack:
+ []
---
step: 簿记员之策略: v | 簿记员之策略：丢掉返回的空列表
stack:
```

因为每次运行完 :pat[hexcasting:add_motion] 后子栈都刚好清空，所以最后托特返回的是一个空列表 :iota[[]]，随手用 :pat[簿记员之策略: v] 丢掉即可。

### 例子 2：利用返回值批量挖矿

托特返回的新列表并不总是空的。如果在每次子运行里留下多个结果，托特就会把它们全部汇总成一个更大的列表。

利用这一点，我们可以把视线命中的 `1` 个方块坐标，先沿 X 轴一分为三变成 `3` 个，再沿 Y 轴变成 `9` 个，最后沿 Z 轴变成 `27` 个，一次性完成 `3×3×3` 范围挖掘：

```hex
hexcasting:get_caster
hexcasting:entity_pos/eye
hexcasting:get_caster
hexcasting:get_entity_look
hexcasting:raycast // 获取中心方块坐标
hexcasting:singleton // 装进单元素列表 [P]
{
  hexcasting:duplicate
  hexcasting:duplicate
  hexcasting:const/vec/px
  hexcasting:add
  hexcasting:rotate_reverse
  hexcasting:const/vec/nx
  hexcasting:add
}
hexcasting:swap
hexcasting:for_each // X 轴一分为三（1 → 3）
{
  hexcasting:duplicate
  hexcasting:duplicate
  hexcasting:const/vec/py
  hexcasting:add
  hexcasting:rotate_reverse
  hexcasting:const/vec/ny
  hexcasting:add
}
hexcasting:swap
hexcasting:for_each // Y 轴一分为三（3 → 9）
{
  hexcasting:duplicate
  hexcasting:duplicate
  hexcasting:const/vec/pz
  hexcasting:add
  hexcasting:rotate_reverse
  hexcasting:const/vec/nz
  hexcasting:add
}
hexcasting:swap
hexcasting:for_each // Z 轴一分为三（9 → 27）
{
  hexcasting:break_block
}
hexcasting:swap
hexcasting:for_each // 破坏全部 27 个方块
簿记员之策略: v // 丢掉最后的空列表
```

~如果你打算在生存里用这个法术，记得多带点紫水晶，27 个方块加起来也只需要三份多一点的紫水晶粉，性价比其实很高。~

## 提前终止：卡戎之策略

在 :book[hexcasting:patterns/meta|元运行] 里还有一枚很常用的图案叫 :pat[hexcasting:halt]（**卡戎之策略**）。

它的作用是终止当前尚未执行的图案，直到撞上最近的一道施法边界为止。如果当前处于最外层（没有任何边界），就会直接结束整次施法并清空栈；如果处在赫尔墨斯之策略运行的列表或托特之策略内部，它就只会跳出当前这一层，外层后面的图案依然会继续运行。

这里就用到了前面提到的那个区别：如果想在条件不满足时直接中断外层法术，**不能**把卡戎之策略包进列表 :iota[[:pat[hexcasting:halt]]] 里再交给赫尔墨斯之策略——因为执行列表会新建一道施法边界，卡戎之策略刚执行就撞在自己的边界上，只跳出了那个单元素列表，外层法术还是会照常往下跑。

正确的做法是用 :pat[hexcasting:escape]（考察）把卡戎之策略作为**单个图案 Iota** 压入栈顶，再交给占卜师之提整和赫尔墨斯之策略；真分支则直接用 :pat[hexcasting:empty_list]（空无之精思）压入空列表即可：

```hex
hexcasting:get_caster
hexcasting:entity_pos/eye
hexcasting:get_caster
hexcasting:get_entity_look
hexcasting:raycast
hexcasting:duplicate
hexcasting:bool_coerce
hexcasting:empty_list // 真分支：空列表，什么也不做，继续往下执行
\
hexcasting:halt // 假分支：单个图案 Iota，赫尔墨斯执行它时不会新建边界
hexcasting:if
hexcasting:eval // 若未命中，直接终止整段咒术
hexcasting:break_block // 命中时照常平铺在后面执行
```

以未命中方块为例，完整栈推演如下（到第 12 步即终止，后面的 :pat[hexcasting:break_block] 不会执行）：

```hextrace
step: hexcasting:get_caster | 意识之精思：压入施法者实体
stack:
+ entity:施法者
---
step: hexcasting:entity_pos/eye | 指南针之纯化：实体 → 眼部坐标
stack:
+ vec:{10.5, 65.62, -4.5}
---
step: hexcasting:get_caster | 意识之精思：再次压入施法者实体
stack:
+ entity:施法者
vec:{10.5, 65.62, -4.5}
---
step: hexcasting:get_entity_look | 照准仪之纯化：实体 → 视线方向
stack:
+ vec:{0.0, 0.85, 0.52}
vec:{10.5, 65.62, -4.5}
---
step: hexcasting:raycast | 弓箭手之馏化：未命中方块，返回 Null
stack:
+ null
---
step: hexcasting:duplicate | 双子之分解：复制一份用于判断
stack:
+ null
null
---
step: hexcasting:bool_coerce | 占卜师之纯化：Null 转为 False
stack:
+ false
null
---
step: hexcasting:empty_list | 空无之精思：压入空列表作为真分支
stack:
+ []
false
null
---
step: hexcasting:escape | 考察：标记下一枚图案被转义
stack:
[]
false
null
---
step: hexcasting:halt | 卡戎之策略：作为单个图案 Iota 入栈（未执行）
stack:
+ :pat[hexcasting:halt]
[]
false
null
---
step: hexcasting:if | 占卜师之提整：条件为 False，留下单个卡戎图案 Iota
stack:
+ :pat[hexcasting:halt]
null
---
step: hexcasting:eval | 赫尔墨斯之策略：执行单个图案（不建边界），直接终止整段咒术并清栈
stack:
```

需要注意一个关于 :pat[hexcasting:escape]（考察）的常见坑点：上面这种写法直接在法杖上画没问题，但如果你想把整段法术套上 `( ... )` 打包存进法术书或施法物品，括号里的考察依然会生效并被消耗掉，不会留在列表里——结果打包出来会变成一枚没被转义的裸卡戎。要想在 `( ... )` 里保留一枚考察，需要写成连续两枚考察再接卡戎，用第一枚考察把第二枚考察本身转义进列表，当然，使用深思:pat[hexcasting:runtime_escape] 或者 弱考察 :pat[hexflow:weak_escape] 要简单和方便的多。

## 结语

本章教程到此结束。读者可以试着给上面的 `3×3×3` 挖掘加上防空挥检查，或者把它写进造物里当一把范围矿镐来用。

下一章我们将介绍渡鸦之思、哨卫，以及一些在实战中更进一步的控制与施法技巧。

谢谢您的阅读。