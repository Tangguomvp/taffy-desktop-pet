import test from "node:test";
import assert from "node:assert/strict";
import { GAME_IDS, chooseGame, enabledGames, playOptions, playPatch } from "../renderer/play-options.mjs";
import { advance, parseSave, earned, totalGames } from "../renderer/play-state.mjs";

test("首次使用保留全部入口，偏好只接受已知游戏和合法档位", () => {
  assert.deepEqual(enabledGames(playOptions()), GAME_IDS);
  assert.deepEqual(playOptions({ gamesEnabled: 0, hiddenGames: "rps", gameDifficulty: "__proto__", visitPace: 3 }),
    playOptions());
  assert.deepEqual(playPatch({ hiddenGames: ["rhythm", "rps", "rhythm", "__proto__"], gameDifficulty: "hard",
    unrelated: "unrelated", visitPace: "quiet" }),
    { hiddenGames: ["rps", "rhythm"], gameDifficulty: "hard", visitPace: "quiet" });
  assert.deepEqual(playPatch({ hiddenGames: [false], gameDifficulty: ["hard"] }), {});
});

test("旧设置保留撒娇节奏和游戏选择，默认偶尔求抱、回吻、困时揉眼并随亲密度更黏人", () => {
  const prefs = playOptions({ visitPace: "quiet", hiddenGames: ["stars"] });
  assert.equal(prefs.visitPace, "quiet");
  assert.deepEqual(prefs.hiddenGames, ["stars"]);
  assert.equal(prefs.hugPace, "normal");
  assert.equal(prefs.kissPace, "normal");
  assert.equal(prefs.eyeRub, true);
  assert.equal(prefs.bondCling, true);
});

test("求抱、飞吻、揉眼和亲密度联动可独立保存，关闭小游戏不会重置它们", () => {
  const off = { hugPace: "off", kissPace: "off", eyeRub: false, bondCling: false };
  assert.deepEqual(playPatch(off), off);
  const changed = playPatch({ hugPace: "often", gamesEnabled: false });
  assert.deepEqual(playOptions({ ...off, ...changed }),
    { ...playOptions(), ...off, gamesEnabled: false, hugPace: "often" });
  assert.deepEqual(playPatch({ kissPace: "often", hugPace: "normal", eyeRub: true }),
    { kissPace: "often", hugPace: "normal", eyeRub: true });
  assert.deepEqual(playPatch({ hugPace: "quiet", kissPace: "__proto__", eyeRub: "false", bondCling: 0 }), {});
  assert.deepEqual(playPatch({ hugPace: ["normal"], kissPace: ["off"], visitPace: "off" }), {});
});

test("总开关与单项分开，随机只挑当前可玩的项目，避免连续抽到同一款", () => {
  const prefs = playOptions({ gamesEnabled: false, hiddenGames: ["memory", "rps", "stars"] });
  assert.deepEqual(enabledGames(prefs), []);
  assert.equal(chooseGame(prefs), null);
  prefs.gamesEnabled = true;
  assert.deepEqual(enabledGames(prefs), ["fishing", "rhythm"]);
  assert.equal(chooseGame(prefs, null, () => .99), "rhythm");
  assert.equal(chooseGame(prefs, "rhythm", () => .99), "fishing");
  prefs.hiddenGames.push("rhythm");
  assert.equal(chooseGame(prefs, "fishing"), "fishing");
  prefs.hiddenGames.push("fishing");
  assert.equal(chooseGame(prefs), null);
});

test("旧版进度升级后保留亲密度、库存、三款纪录和已得徽章", () => {
  const old = { bond: 45, snacks: 2, pats: 6, feeds: 5, stars: { plays: 7, wins: 2, best: 30 },
    memory: { plays: 2, wins: 1, best: 60 }, rps: { plays: 1, wins: 1, best: 2 } };
  const next = parseSave(JSON.stringify(old));
  for (const [key, value] of Object.entries(old)) assert.deepEqual(next[key], value);
  assert.equal(earned(next).length, 8);
  assert.equal(totalGames(next), 10);
  assert.equal(next.rhythm.plays, 0);
  assert.equal(next.fishing.plays, 0);
  const updated = advance(next, "rhythm", { won: true, score: 28 });
  assert.deepEqual(updated.badges.map(b => b[0]), ["rhythm"]);
  assert.equal(totalGames(updated.state), 11);
  assert.equal(updated.state.rhythm.best, 28);
});

test("选玩任意三款也能获得全能玩家，设置变化不会重置或重复发放", () => {
  let state = parseSave();
  for (const key of ["stars", "fishing", "rhythm"]) state = advance(state, key, { won: false }).state;
  assert.deepEqual(earned(state).map(b => b[0]), ["game"]);
  assert.deepEqual(advance(state, "memory", { won: false }).badges, []);
});
