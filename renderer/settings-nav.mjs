const icons = {
  pet:"M3 5h18v12H3z M8 21h8 M12 17v4 M9 10h.1 M15 10h.1 M10 13q2 1.8 4 0",
  heart:"M12 21C9 18 2 13.5 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 5.5-7 10-10 13Z",
  play:"M9 7h6c3-2 5-1 6 4l1 5c.4 3-2 4-4 2l-3-3H9l-3 3c-2 2-4.4 1-4-2l1-5c1-5 3-6 6-4Z M5 11h4 M7 9v4 M15 12h.2 M18 10h.2",
  sun:"M7 12a5 5 0 1 1 10 0 5 5 0 1 1-10 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.4 1.4 M17.6 17.6 19 19 M5 19l1.4-1.4 M17.6 6.4 19 5",
  chat:"M8 19H5l-3 2 1.2-5A9 9 0 0 1 2 12a10 8.5 0 1 1 20 0c0 5-5 9-10 8.5L8 19Z M7 12h.1 M12 12h.1 M17 12h.1",
  info:"M2 12a10 10 0 1 0 20 0 10 10 0 0 0-20 0 M12 8h.1 M11 11h1v5h1",
  find:"M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0 M15 15l6 6",
  dress:"M8 3 2 6l2 6 3-1v10h10V11l3 1 2-6-6-3c-1 4-7 4-8 0Z",
  spark:"M10 3c1 7 2 8 8 9-6 1-7 2-8 9-1-7-2-8-8-9 6-1 7-2 8-9Z M19 2v6M16 5h6 M20 16v4 M18 18h4",
};

// 搜索仅匹配内置的设置名称和别名，不读取聊天、密钥、命令、回忆内容。
const items = [
  ["alwaysOnTop","始终置顶","前台 窗口"],["sizes","大小预设","很小 尺寸 大小档位"],
  ["scale","缩放","放大 缩小 大小 比例"],["opacity","不透明度","透明度 半透明"],
  ["gaze","视线跟随鼠标","眼睛 注视"],["walkMode","待机散步","自动走动 走路"],
  ["autoStart","开机自启","开机启动"],["soundMuted","静音","关闭声音"],
  ["soundVolume","音量","声音 音效 大小"],["soundVoice","语音台词","说话 声音"],
  ["outfits","换装","衣柜 衣服 穿搭 导入"],["actions","动作展示","动作预览 舞蹈 比心"],
  ["handHold","牵手散步","悬停 伸手 散步 牵手等待"],["autoSeat","空闲时坐下","坐姿 任务栏 晃脚 晃腿 小凳子"],
  ["touchZones","分区触摸","脸颊 摸头 手掌 击掌 鼻尖 触摸范围"],
  ["personality","性格与情绪","黏人 温柔 害羞 活泼 慵懒 情绪表现"],
  ["memories","本地长期记忆","记录 隐私 里程碑"],["memoryBook","小菲的回忆册","导出回忆 清空回忆 重播"],
  ["play","游乐屋","游戏 亲密度 小鱼干 喂食"],
  ["gamesEnabled","启用小游戏","玩法设置 总开关"],
  ["difficultyRow","游戏难度","挑战 轻松 标准"],["visitMode","主动撒娇","跑过来 来访"],
  ["visitPace","撒娇频率","黏人"],["hugPace","主动求抱抱","抱抱 拥抱"],["bondCling","亲密度越高越黏人","联动"],
  ["tryPat","试试求摸头","摸摸头"],["tryFish","试试讨鱼干","小鱼干"],["kissPace","抱完送飞吻","亲亲"],
  ["eyeRub","困了揉揉眼睛","睡觉 揉眼 打瞌睡 睡眠"],
  ["dailyWishes","每日心愿","每日目标 集章 贴纸 连续天数 打卡"],
  ["magicDraw","画给小菲","画画 画心 星星 画板 圆圈 识别难度"],["waveHello","挥手打招呼","灵敏度 招手"],
  ["petCamera","拍照（小菲拍立得）","照片 透明背景 比心 樱花 星夜 相机"],
  ["focusTimer","专注陪伴","专注计时 番茄钟 暂停 结束 时长"],["breakReminder","休息提醒","喝水 伸展 舒展 间隔 远处"],
  ["apiKey","对话密钥","聊天 DeepSeek API Key"],["agentDetails","AI 状态接口","连接 编程 Codex curl 令牌"],
  ["keys","常用操作","快捷键 显示 隐藏"],["checkUpdate","版本更新","检查更新 安装"],["credit","关于小菲","作者 借物 模型"],
];
const byId = id => document.getElementById(id);
export function setupNavigation() {
  const main = byId("settingsView");
  const nav = [...document.querySelectorAll("nav a")];
  const pages = [...main.querySelectorAll("section")];
  const input = byId("find"), list = byId("matches");
  const font = byId("uiFont");
  // 从选项的静态标签补齐子设置，便于直达“拍照动作”“触摸范围”和单个游戏。
  const entries = [...items];
  for (const node of main.querySelectorAll("label select, input[data-game]")) {
    if (items.some(([id]) => id === node.id)) continue;
    const label = node.closest("label");
    const text = node.dataset.game ? label.textContent : label.querySelector("span")?.textContent;
    if (node.id && text) entries.push([node.id,text.trim(),node.dataset.game ? "小游戏" : ""]);
  }
  const index = entries.map(([id,label,extra]) => {
    const target = byId(id), page = target.closest("section");
    return { target, page, category:page.querySelector("h2").textContent, label, keywords:(label+" "+extra).toLowerCase() };
  });
  let selected = -1, timer, spot, spotTimer;
  for (const i of document.querySelectorAll("[data-icon]")) {
    i.setAttribute("aria-hidden","true");
    i.innerHTML = '<svg viewBox="0 0 24 24"><path d="'+icons[i.dataset.icon]+'"/></svg>';
  }
  function status(text, failed = false) {
    const el = byId("saveStatus");
    clearTimeout(timer);
    el.textContent = text;
    el.classList.toggle("error",failed);
    el.hidden = false;
    timer = setTimeout(() => { el.hidden = true; },failed ? 4100 : 1550);
  }
  function resize(size) {
    font.value = ["15","17","19"].includes(size) ? size : "15";
    document.documentElement.style.fontSize = font.value+"px";
    document.documentElement.toggleAttribute("data-large",font.value !== "15");
  }
  try { resize(localStorage.getItem("taffy-settings-font")); } catch { resize("15"); }
  font.onchange = () => {
    resize(font.value);
    try { localStorage.setItem("taffy-settings-font",font.value); status("字号已保存"); }
    catch { status("本次已调整，未能保存字号",true); }
  };
  function closeSearch() {
    list.hidden = true;
    input.setAttribute("aria-expanded","false");
    input.removeAttribute("aria-activedescendant");
    selected = -1;
  }
  function mark(el) {
    if (spot) spot.classList.remove("spotlight");
    clearTimeout(spotTimer);
    spot = el.closest(".row, #gameToggles label") || el;
    spot.classList.add("spotlight");
    spotTimer = setTimeout(() => spot.classList.remove("spotlight"),2100);
  }
  function reveal(node) {
    if (node.tagName === "DETAILS") node.open = true;
    if (node.closest("#visitOptions[hidden]")) {
      node = byId("visitMode");
      status("先开启主动撒娇，再调整这项设置。");
    }
    if (node.closest("#gamePreferences[hidden]")) {
      node = byId("gamesEnabled");
      status("先开启小游戏，再调整这项设置。");
    }
    if (node.disabled) {
      const parent = node.closest(".companionPrefs,.dayBlock");
      const control = parent?.querySelector("input[role=switch],select");
      if (control && !control.disabled) {
        node = control;
        status(node.tagName === "SELECT" ? "先选择一种性格，再调节情绪表现。" : "先打开这个开关，再调整下面的选项。");
      }
    }
    const focus = node.matches("input,button,select") ? node : node.querySelector("summary,button,input,select");
    focus?.focus({preventScroll:true});
    node.scrollIntoView({block:node.tagName === "DETAILS" ? "start" : "center"});
    mark(node);
  }
  function show(id, target) {
    const page = pages.find(p => p.id === id) || pages[0];
    closeSearch();
    input.value = "";
    for (const p of pages) p.hidden = p !== page;
    for (const a of nav) {
      if (a.hash === "#"+page.id) a.setAttribute("aria-current","page");
      else a.removeAttribute("aria-current");
    }
    history.replaceState(null,"","#"+page.id);
    main.scrollTop = 0;
    page.focus({preventScroll:true});
    if (target) reveal(target);
  }
  for (const a of nav) a.onclick = event => {
    event.preventDefault();
    show(a.hash.slice(1));
  };
  const place = () => {
    const r = byId("finder").getBoundingClientRect();
    const width = Math.min(350,innerWidth-20);
    Object.assign(list.style,{ left:Math.max(10,Math.min(innerWidth-width-10,r.left))+"px",
      width:width+"px",top:r.bottom+6+"px",maxHeight:Math.min(390,innerHeight-r.bottom-18)+"px" });
  };
  function choose(index) {
    if (!list.querySelector("button")) return;
    const buttons = [...list.children];
    selected = (index+buttons.length)%buttons.length;
    buttons.forEach((btn,i)=>btn.setAttribute("aria-selected",String(i===selected)));
    input.setAttribute("aria-activedescendant",buttons[selected].id);
    buttons[selected].scrollIntoView({block:"nearest"});
  }
  function filter() {
    closeSearch();
    const q = input.value.toLowerCase().trim();
    if (!q) return;
    list.replaceChildren();
    const words = q.split(/\s+/);
    const matches = index.map(({target,page,category,label,keywords}) => {
      const full = keywords+" "+category.toLowerCase();
      if (!words.every(word => full.includes(word))) return null;
      const rank = label.toLowerCase().includes(q) ? 0 : words.every(word => keywords.includes(word)) ? 1 : 2;
      return {target, page, category, label, rank};
    }).filter(Boolean).sort((a,b)=>a.rank-b.rank);
    const rows = matches[0]?.rank < 2 ? matches.filter(row => row.rank < 2) : matches;
    for (const {target, page, category, label} of rows) {
      const option = document.createElement("button");
      option.id = "match-"+target.id;
      option.setAttribute("role","option");
      option.tabIndex = -1;
      option.textContent = label;
      const meta = document.createElement("small");
      meta.textContent = category;
      option.append(meta);
      option.onclick = () => show(page.id,target);
      list.append(option);
    }
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.textContent = "没找到匹配项，试试“拍照”或“声音”。";
      list.append(empty);
    }
    place();
    list.hidden = false;
    input.setAttribute("aria-expanded","true");
    choose(0);
  }
  input.oninput = filter;
  input.onfocus = filter;
  input.onclick = () => { if (list.hidden) filter(); };
  document.addEventListener("pointerdown",e => { if (!byId("finder").contains(e.target)) closeSearch(); });
  window.addEventListener("resize",place);
  document.addEventListener("keydown",e => {
    if (e.isComposing) return;
    if (e.ctrlKey && e.key.toLowerCase()==="f") {
      e.preventDefault(); input.focus(); input.select(); return;
    }
    if (list.hidden) return;
    if (e.key==="Tab") { closeSearch(); return; }
    if (e.key==="Escape") { e.preventDefault(); closeSearch(); input.value=""; return; }
    if (e.key==="ArrowDown" || e.key==="ArrowUp") {
      e.preventDefault(); choose(selected+(e.key==="ArrowDown"?1:-1));
    } else if (e.key==="Enter" && selected>=0) {
      e.preventDefault(); list.children[selected].click();
    }
  });
  byId("companionOptions").querySelector('a[href="#memoryBook"]').onclick = e => {
    e.preventDefault();
    reveal(byId("memoryBook"));
  };
  const hash = location.hash.slice(1);
  show(hash === "memoryBook" ? "companionOptions" : hash,hash === "memoryBook" ? byId(hash) : null);
  window.pet.onPlaySettings?.(section => show((section || "play")+"Options"));
  return status;
}
