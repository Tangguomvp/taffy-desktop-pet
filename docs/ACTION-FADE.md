# 动作打断时的淡出（crossfade）

## 问题：动作"自然播完"不跳，"中途被打断"才跳

`motion.mjs` 顶部有个约定：**每条离散动作曲线在 p=0 和 p=1 都精确归零**。
所以动作从头播到尾，接回待机是连续的。

但打断是另一回事。原来的 `clearDiscreteActions()` 直接把名字清掉：

```js
gesture.name = "";
bodyAct.name = "";
```

下一帧曲线按"没有动作"算，输出从**当前值**直接变成 0。动作越夸张（转圈张臂
`armOpen≈1`、跳舞双手叉腰、招手手举在脸侧），那一帧的落差越大——就是"啪"地弹回去。

动作菜单里点新动作、拖她、连点两下转圈，全都走这条路径。

## 做法：冻结"上一帧的真实输出"，再按 smoothstep 衰减

`renderer/fade.mjs`，三个要点：

**1. 冻结的是输出，不是进度。**
打断瞬间把曲线在**当前进度**上采一帧 (`capture()`)，之后每帧只是乘一个衰减权重。
所以淡出期间手是从"当时那个位置"平滑收回 base，而不是把没做完的动作倒着播一遍
（倒播会出现"手先往回缩再放下"这种鬼畜画面）。

**2. 权重用 smoothstep，两端导数为 0。**
`w = 1 - smoothstep(elapsed / 0.18)`。接上和脱开都没有速度突变，接缝处不会"顿一下"。

**3. 加性通道和 IK 通道要分开处理。**
- 头/躯干/腿/脚的旋转是**相加**的：残影乘权重后直接加（`addMotion` / `scaleMotion`）。
- 手臂是 **IK 权重混合**的：残影不能"先乘权重再 lerp"（会变成 w²），必须拿原始
  `weight` 当混合级权重，交给 `arm-ik.mjs` 的 `blendArmStages` 按顺序叠。

手臂融合链现在是四级：

```
基础姿态 → 身体动作手位(handW) → 手势 IK(gEnv) → 被打断动作的残影(w)
```

**残影永远放最后**：权重为 1 时合成结果精确等于打断前最后一帧画出来的姿态
（这条有测试：`tests/arm-ik.test.mjs` 的 "a residual at full weight reproduces
the last drawn pose exactly"）。之后权重衰减，平滑退回下面几级算出来的姿态。

没有残影时，这条链与原来的 `mix(base, body, gesture)` 完全等价——行为不变。

## 代码位置

| 文件 | 改动 |
| --- | --- |
| `renderer/fade.mjs` | **新增**。`createActionFade` / `addMotion` / `scaleMotion` / `smoothstep`，纯函数无依赖 |
| `renderer/arm-ik.mjs` | 新增 `blendArmStages(base, stages, side, which)` |
| `renderer/pet.js` | `captureInterruptedActions`（打断时采样冻结）、`withFade`（采样结果并残影）、手臂改成 stage 链、`isBusyFrame` 计入 `actionFade.active`、`globalThis.__petDebug` 只读 QA 钩子 |
| `tests/fade.test.mjs` | **新增** 12 条 |
| `tests/arm-ik.test.mjs` | **新增** 10 条 |
| `tools/qa-fade.js` | **新增**。真实渲染层里打断 5 组动作，逐帧量骨骼角度 |

四个槽位各自独立淡出：`gesture` / `body` / `spin` / `stomp`。
转圈的 `turns` 不冻结——朝向本来由 `updateSpin` 的 yaw 指数衰减自己收回，两边各管各的。

## 调参

```js
// pet.js
const actionFade = createActionFade();              // 默认 0.18s
const actionFade = createActionFade({ fadeSeconds: 0.24 });  // 更慢更柔
```

0.18s 是通用 crossfade 的常见值。行程大的切换（跳舞 → 招手要走 ~2 rad）单帧仍会有
~0.2 rad 的位移，觉得"抽"就调到 0.24~0.28；太慢会和下一个动作撞在一起，不要超过 0.3。

## 验证

单元测试：

```
npm test          # 含 fade 12 条 + 手臂混合 10 条（总数看输出，别写死）
```

真实渲染层（隐藏窗口，逐帧读骨骼旋转）：

```
npm run qa:fade
```

它跑 5 组打断：dance→wave、wave→dance、bow→tilt、spin→nod、tilt→wave，每组检查：

1. **打断时确实捕获到了**旧动作（槽位和动作名都对）——接不上会直接报"淡出层没接上"
2. **残留持续 ≥ 4 帧**——一帧就没说明没生效
3. **单帧最大位移 ≤ 总行程的 25%**——硬切是 100%（一帧走完），0.18s 淡出理论值约 14%

实测（`perFrame / gap`）：

| 场景 | 总行程 gap | 单帧最大 | 占比 | 残留帧数 |
| --- | --- | --- | --- | --- |
| dance → wave | 2.03 rad | 0.34 | 17% | 10 |
| wave → dance | 1.20 rad | 0.09 | 8% | 11 |
| bow → tilt | 0.30 rad | 0.05 | 16% | 10 |
| spin → nod | 1.56 rad | 0.18 | 12% | 10 |
| tilt → wave | 0.25 rad | 0.03 | 11% | 10 |

## 没覆盖到的

- `renderer/preview_actions.html` / studio 页面没有接：它们一次只播一个动作、点击是
  "选中"不是"打断"，不存在这个跳变。真要接，`pose.mjs` 里有同构的 blend 链。
- 走路有自己的 `walker.blend` 过渡（`updateWalking`），和这套无关。
- 淡出期间 `isBusyFrame` 返回 true，会跑满 60fps 跑完那 0.18 秒。
