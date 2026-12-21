import { DAY_CHOICES, DAY_SWITCHES } from "./day-options.mjs";
import { mountWishes } from "./daily-wishes.mjs";
import { FOCUS_KEY, readFocus, focusView } from "./day-clock.mjs";

export function setupDaySettings(root, save) {
  const byId = id => root.querySelector("#"+id);
  const choose = (id,label) => '<label class="row"><span>'+label+'</span><select id="'+id+'"></select></label>';
  const command = (id,name,cmd) => '<button type="button" id="'+id+'" data-day="'+cmd+'">'+name+'</button>';
  const block = (id,title,content) => '<div class="dayBlock" data-option="'+id+'">' +
    '<label class="row"><strong>'+title+'</strong><input type="checkbox" role="switch" id="'+id+'"></label>' +
    '<div class="dayControls">'+content+'</div></div>';
  root.innerHTML = `
    <div class="dayHeading"><h2 id="dayTitle">日常小屋</h2><span>和小菲过好每一天</span></div>
    ${block("dailyWishes","每日心愿",choose("wishLevel","今日目标") + '<div id="dailyCard"></div>')}
    ${block("magicDraw","画给小菲", choose("drawLevel","识别难度") +
      '<p class="hint">在桌宠窗口里按住左键，一笔画出爱心、圆圈或五角星，小菲会用动作回应你。</p>' +
      command("tryDraw","开始画画","day-draw"))}
    ${block("waveHello","挥手打招呼",choose("waveSense","挥手灵敏度") +
      '<p class="hint">她站着休息时，在头顶上方的空白处来回挥动鼠标，不用按键。</p>' +
      command("tryWave","试试招手","day-wave"))}
    ${block("petCamera","小菲拍立得",choose("photoPose","拍照动作")+choose("photoStyle","照片样式") +
      '<p class="hint">只拍小菲和她的装扮。选「当前动作」可以捕捉坐姿，照片保存到你选择的位置。</p>' +
      command("tryPhoto","拍一张照片","day-photo"))}
    ${block("focusTimer","专注陪伴",choose("focusLength","每轮时长") +
      '<div class="focusStatus"><span id="focusText"></span><progress max="100" id="focusBar" aria-label="本轮专注进度"></progress></div>' +
      '<div class="dayButtons">'+command("toggleFocus","开始专注","day-focus")+command("stopFocus","结束本轮","day-stop")+'</div>' +
      '<p class="hint">专注中暂停主动来访、自动散步和休息提醒。调整时长从下一轮生效。</p>')}
    ${block("breakReminder","休息提醒",choose("breakEvery","间隔")+choose("breakKind","提醒内容")+
      '<p class="hint">只在小菲空闲时轻声提醒，不弹系统通知。忙时错过多条，也只提醒一次。</p>' +
      command("tryBreak","预览提醒","day-break"))}
    <p class="hint" role="status" id="dayNotice"></p>
  `;
  const updateWishes = mountWishes(byId("dailyCard"));
  function change(event) {
    const el = event.target;
    save({[el.id]:el.type === "checkbox" ? el.checked : el.value}, byId("dayNotice"));
  }
  for (const id of DAY_SWITCHES) byId(id).onchange = change;
  for (const [key, choices] of Object.entries(DAY_CHOICES)) {
    const select = byId(key);
    for (const [value, label] of Object.entries(choices)) select.add(new Option(label, value));
    select.onchange = change;
  }
  for (const btn of root.querySelectorAll("[data-day]")) {
    btn.onclick = () => window.pet.petCommand(btn.dataset.day);
  }
  let timer = readFocus();
  function clock() {
    const view = focusView(timer);
    byId("focusText").textContent = (view.active ? (view.paused ? "已暂停 " : "剩余 ") + view.label + " · " : "") +
      "今天完成 " + view.today + " 轮";
    byId("focusBar").hidden = !view.active;
    byId("focusBar").value = view.percent;
    byId("toggleFocus").textContent = !view.active ? "开始专注" : view.paused ? "继续专注" : "暂停专注";
    byId("stopFocus").hidden = !view.active;
  }
  window.addEventListener("storage", event => {
    if (event.key === FOCUS_KEY || event.key === null) {
      timer = readFocus();
      clock();
    }
  });
  let lastDay = new Date().toDateString();
  setInterval(() => {
    if (document.hidden) return;
    const today = new Date().toDateString();
    if (timer.end || lastDay !== today) clock();
    lastDay = today;
  }, 500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) clock(); });
  return options => {
    for (const id of DAY_SWITCHES) {
      const enabled = options[id];
      byId(id).checked = enabled;
      const group = byId(id).closest(".dayBlock");
      for (const el of group.querySelectorAll("select,[data-day]")) el.disabled = !enabled;
    }
    for (const name of Object.keys(DAY_CHOICES)) byId(name).value = options[name];
    byId("dayNotice").textContent = "";
    updateWishes(options);
    clock();
  };
}
