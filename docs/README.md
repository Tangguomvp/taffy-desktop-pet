# 文档索引

按"想了解什么"排，不按写作顺序。

## 想改动作

| 文档 | 讲什么 |
| --- | --- |
| [FINGERS.md](FINGERS.md) | 手指形状（握拳/剪刀手/并指），怎么加一个新手型 |
| [WRIST.md](WRIST.md) | 手掌朝哪（腕部朝向），怎么让掌心朝观众/贴脸 |
| [FINGER-IK.md](FINGER-IK.md) | 指尖目标（手指 IK）、跨手相遇点、比心为什么下线 |
| [ACTION-FADE.md](ACTION-FADE.md) | 动作被打断时的淡出（crossfade） |
| [IDLE.md](IDLE.md) | 待机微动作：空闲时自己动一下 |
| [SLEEP.md](SLEEP.md) | 打瞌睡 / 睡觉：多久没理她会困、闭眼、低头 |
| [COMPANION.md](COMPANION.md) | 视线跟随 / 缩放 / 不透明度 / 热键 / 声音 / AI 状态接口 |

## 想改观感

| 文档 | 讲什么 |
| --- | --- |
| [SECONDARY-MOTION.md](SECONDARY-MOTION.md) | 头发的弹簧次级运动 |
| [SIZE.md](SIZE.md) | 桌宠尺寸档位 |
| [RENDER-PERF.md](RENDER-PERF.md) | 渲染性能（30/60fps 策略） |

## 想保证不坏

| 文档 | 讲什么 |
| --- | --- |
| [RIG-CHECK.md](RIG-CHECK.md) | 四层自检：骨架 / 手部 / morph / 贴图 + 材质 |
| [UNIMATE.md](UNIMATE.md) | 当年调研"用生成模型做动作"的结论（为什么没走那条路） |

## 维护纪律

- **不要在文档里写死测试总条数**。它每加一个断言就过期一次，改起来还容易漏。
  写"包含哪几组"就够了。
- 改了动作清单 / 手位 / 测试文件，顺手看一眼 [README](../README.md) 的动作表和
  本索引里的链接是否还对得上——项目里有 `npm run verify` 兜底，但文档没人兜。

## 一条命令全验

`npm test` 之后跑：

`npm run verify` —— 依次跑 unit test + 六个带断言的 QA（fade / wrist / idle / sleep / rig / companion），
任一失败即退出非 0。

**每个 QA 失败会自动重试一次**：这些脚本要连续开 Electron 窗口，机器忙的时候偶尔会
有一次假失败。但单元测试不重试（确定性），两次都挂才算真失败，并且会明确报出是哪一步。

截图类的 `qa:pet`（13 个动作全身截图）单独跑，它只出图不做断言。
