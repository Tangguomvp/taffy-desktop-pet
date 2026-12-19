# 骨架自检（换装一致性）

## 为什么单独做这件事

腕部朝向、手指形状、手指 IK **全靠按骨名找骨**。换装、导入官方 2.0 / 兔女郎模型时，
只要名字对不上，这些功能会**静默失效**——不报错、不崩，就是手不动了。

这是整套实现里唯一"坏了也不吭声"的地方，所以单独钉一层。

## 需要哪些骨

写在 `arm-ik.mjs` 的 `HAND_RIG_REQUIRED` 里，是数据不是逻辑：

| 功能 | 需要 | 兜底 |
| --- | --- | --- |
| 腕部朝向 | 手首、手指方向、拇指根 | 手首D / 手首；手先 / 中指先 / 中指３；親指１ / 親指０ |
| 手指形状 | 五指各三节 | 关节名同时认全角和半角数字（`人指１` / `人指1`） |

**一个值得知道的耦合**：腕部的"手指方向"拿 `中指３` 当兜底，而 `中指３` 本身
也是手指关节。所以它一丢是**两层同时坏**。这个关系有专门的测试钉着
（`the fingertip fallback is also a finger joint, so losing it breaks both`）。

## 两层检查

### 1. 运行时：绑定模型就检

`pet.js` 的 `bindMesh` 里：

```js
handFrames = measureHandFrames(mesh);
handRig = checkRig(mesh.skeleton.bones.map((b) => b.name));
if (handRig.warnings.length) console.info(...);   // 次要骨缺失，效果打折
if (!handRig.ok) console.warn(...);                // 核心骨缺失 / 手部失效
```

日志长这样：

```
taffy: 骨架不全，以下功能会失效 ——
  核心骨缺失：头（頭）
  L 手指功能失效（缺 index:左人指１/左人指２/左人指３）
```

结果也挂在 `__petDebug().rig` 上，QA 脚本能直接读。

### 2. 离线：把每个模型过一遍

```
npm run qa:rig
```

输出：

```
1883（默认）   骨 385  核心 OK  手部 OK  头发  91
女仆 maid     骨 385  核心 OK  手部 OK  头发  91
...
模型数 5，全部通过：是
```

做法：`renderer/rig-probe.html?pmx=<相对路径>` 加载指定 PMX，导出骨名，
`tools/qa-rig.js` 逐个跑并对结果下断言。**换成真模型，不是读配置。**

**导入官方 2.0 / 兔女郎之后，记得也跑一遍**——把它们那一行加进
`tools/qa-rig.js` 的 `MODELS` 即可。

## 核心骨清单

`CORE_RIG_REQUIRED`（`arm-ik.mjs`），分两档：

| 档 | 骨 | 缺了会怎样 |
| --- | --- | --- |
| **critical** | 头、上半身、センター、左右腕D、左右ひじD、左右足（可别名）、左右ひざ（可别名） | 对应通道整条失效，动作明显坏掉 |
| optional | 首、下半身、左右肩D、左右足首 | 效果打折（脖子不跟、髋不发力、脚踝不滚），但动作不散 |

**要求表必须和 `pet.js` 里实际的查找写法一致。** 腕/ひじ是精确找 `右腕D`（`bone(...)`，
没有别名兜底），腿是 `boneAny(...)` 有别名。检查要是顺手给腕骨加别名，就会出现
"检查过了但代码照样失效"——这条有专门的测试钉着
（`arm bones require the exact D bone`）。

## 表情 morph 自检

morph（MMD 的「モーフ」）是脸部的形变通道：眨眼、口型、各种情绪表情全靠它。
它和骨骼是**两套命名空间**，缺了同样会静默失效——脸不动，但不报错。

### 基础 morph（模型无关，`BASE_MORPH_GROUPS`）

| 组 | 判据 | 档 |
| --- | --- | --- |
| 眨眼 | `まばたき` / `眨眼` / `blink` 任一 | **critical** |
| 口型 | `口`、`あ`〜`お` 各一条 | optional |
| 视线 | `上` / `下` | optional |

### 情绪 morph（`emotionMorphGroups`）

直接由 `EMOTIONS` 表生成：**每个表情的 morph 都要齐**（allOf），
少一个那个表情就不完整。全部是 optional——缺表情只是观感打折，不该拦启动。

### 顺带修好了一条误导人的旧日志

原来是把一堆 morph 名揉成一个集合再报缺：

```
taffy missing morphs ["眨眼", "blink", "口"]
```

看起来像“眨眼坏了”，其实只是**别名没用上**（模型用的是 `まばたき`），真正缺的只有 `口`。
现在分组之后：

```
taffy: 表情 morph 不全（效果打折） ——
  口型（口）（缺 口）
```

眨眼是 OK 的，一眼就能看出来。

### 覆盖范围

| 检查 | 谁做 | 覆盖 |
| --- | --- | --- |
| 基础 morph | `qa:rig`（探针页） | **每个模型**都过一遍 |
| 情绪 morph | 运行时 `bindMesh` | 只在启动那个模型上检（`EMOTIONS` 在 pet.js 里，探针页拿不到） |

情绪那部分没进 `qa:rig` 是个已知缺口：5 套衣服共用同一份 morph 表（都是 68 个），
所以实际风险很低；如果以后要补，把 `EMOTIONS` 搬到一个共享模块就行。

## 贴图自检

换装 / 导入模型时，贴图路径对不上会变成**白模**（或透明黑块）——不报错，控制台干净，
但一眼就不对。这类问题最难查，所以单独做一层。

两路信号一起看：

| 信号 | 抓什么 |
| --- | --- |
| `textureReport` | 声明了贴图（`map`）但 `map.image` 是空的 |
| `trackLoadErrors` | `LoadingManager.onError` 报出来的失败 URL（去重） |

没有贴图的材质（纯色）单独列成 `untextured`，**不算失败**——MMD 里合法。

### 踩到的两个坑（都写进测试了）

**① 不能用 width/height 判「有没有坏」。**
第一版拿 `naturalWidth > 0` 当判据，结果 5 个模型的材质**全部**被误判成坏贴图。
原因：图还没解码完时 `naturalWidth` 就是 0，但它其实已经加载成功了。
判据必须是 `Boolean(map.image)`。

**② 贴图是异步的，模型回调不等于贴图到齐。**
MMDLoader 是「材质先建好、图后到」，`load` 回调触发时图片请求可能还在飞。
所以判定前要先等 `texturesSettled(materials)`（最多等 6 秒；等不到就按当时状态判，
宁可报错也不要静默）。

## 材质参数自检

只判两件**无歧义**的事，不做观感判断：

| 判据 | 结论 |
| --- | --- |
| `opacity` 不是 0..1 的有限数 | **硬失败**（渲染直接坏） |
| `visible === false` 或 `opacity < 0.02` | 报警但**不算失败**（看不见≠坏） |

透明度、描边、发光「好不好看」这种没有客观判据的，**不做检查**——那只能靠出图对比，
假装能验反而会制造噪音。

### 实测发现

换装模型里确实有一批**默认隐藏的备用部件**：

```
女仆 maid   ... 隐形 5   (CltohRoll / Decorate / BowknotUP-SG / BowknotDown / Crack-NoLine)
护士 nurse  ... 隐形 7   (再 + SkirtFront-SG / SkirtBack-SG)
```

这些材质 `opacity` 就是 0，是备选装饰件，属于正常。所以它们只出现在
「材质可能看不见」的提示行里，**不影响 RESULT**。

## 结果怎么读

全部挂在 `__petDebug().rig` 上：

```js
{
  ok: true,                       // 核心骨 + 手部骨没有硬伤
  core: { ok, missingCritical, missingOptional },
  hand: { ok, sides, problems },
  morph: { ok, missingCritical, missingOptional },
  texture: { ok, loadOk, total, textured, broken, untextured, failedUrls },
  material: { ok, total, unreadable, invisible },
  problems: [],                   // 致命：核心骨缺失 / 手部失效
  warnings: [],                   // 打折：次要骨缺失
}
```

## 没覆盖到的

- 头发骨：只统计数量（缺了次级运动不生效），不判失败。
- 材质参数只做了「opacity 合法 / 是否可见」两条；描边粗细、发光强度这类**观感参数**没有客观判据，不做。
