import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";
import { emptyPocketState, makePocketContact, pocketStorageKey } from "../src/pocketPhoneState.ts";
import { fixtureWechatTurn } from "./pocketPhoneInnerFixture.mjs";

const root = await mkdtemp(join(tmpdir(), "renge-character-life-"));
const sessionId = "character-life-fixture";
const key = pocketStorageKey(sessionId);
const realStart = new Date(2025, 4, 6, 10, 0, 0).getTime();
const initialTime = new Date(2025, 4, 6, 10, 0, 0).toISOString();
const errors = [];
const phoneRequests = [];
let server; let browser; let page;
let lifeRun = 0;

function makeLifeJson(run) {
  if (run === 1) {
    return JSON.stringify({
      scheduleSummary: "早班理花、午后外送、晚上看书",
      schedule: [
        { startTime: "07:40", endTime: "08:30", title: "吃早餐", location: "家里", detail: "喝豆浆吃包子" },
        { startTime: "09:00", endTime: "12:00", title: "修剪香槟玫瑰", location: "北街花店", detail: "早市刚到的鲜花" },
        { startTime: "12:30", endTime: "13:30", title: "吃午饭", location: "巷口面馆", detail: "番茄鸡蛋面" },
        { startTime: "14:00", endTime: "18:00", title: "外送婚礼花束", location: "南城礼堂", detail: "三点前送达" },
      ],
      currentActivity: { status: "修剪香槟玫瑰", location: "北街花店" },
      episodes: [
        {
          time: "09:45",
          title: "早市玫瑰到货",
          location: "北街花店",
          activity: "整理花桶",
          story: "早市送来三大桶带露水的香槟玫瑰，奶糖和阿禾忙了一阵，顺手发了张照片到朋友圈。",
          mood: "充实",
        },
      ],
      phone: {
        contacts: [{
          name: "阿禾（同事）",
          nickname: "禾禾",
          gender: "女",
          personality: "花店早班同事，性格爽朗",
          avatarIndex: 2,
          time: "09:50",
          messages: [
            { from: "ta", text: "今天玫瑰超新鲜" },
            { from: "them", text: "我刚闻到香味了！" },
          ],
        }],
        groups: [],
        notes: [{ title: "早班待办清单", body: "- 给玫瑰换水\n- 确认丝带库存", time: "09:55" }],
        searches: [{ query: "香槟玫瑰怎么醒花", note: "深水醒花四小时", time: "09:52" }],
        moment: { text: "早上的玫瑰还带着露水。", pic: "木桌上的香槟玫瑰", location: "北街花店", visibility: "public", time: "09:58" },
      },
      innerMonologue: "花店一大早就香喷喷的，心情真好。",
      hormones: { dopamine: 62, serotonin: 66, endorphins: 50, oxytocin: 55, cortisol: 20, norepinephrine: 34, gaba: 58, sexHormones: 46, thyroid: 62 },
      bodyDelta: { stamina: -6, sleepiness: 2, hunger: 5, health: 0 },
      trigger: "早市花材很新鲜",
    });
  }
  return JSON.stringify({
    scheduleSummary: "午后外送、傍晚收摊",
    schedule: [
      { startTime: "07:40", endTime: "08:30", title: "吃早餐", location: "家里", detail: "喝豆浆吃包子" },
      { startTime: "14:00", endTime: "18:00", title: "咖啡馆小憩", location: "街角咖啡", detail: "送完花束歇口气" },
    ],
    currentActivity: { status: "喝冰美式歇口气", location: "街角咖啡" },
    episodes: [
      {
        time: "14:30",
        title: "送完花束歇脚",
        location: "街角咖啡",
        activity: "喝冰美式",
        story: "下午把婚礼花束送到礼堂后，奶糖热得不行，钻进街角咖啡点了一杯冰美式歇一会儿。",
        mood: "惬意",
      },
    ],
    proactiveToUser: {
      time: "14:40",
      texts: ["刚送完花束，我在街角咖啡歇口气呢"],
    },
    phone: {
      contacts: [{
        name: "小月（user）",
        personality: "真实用户",
        messages: [{ from: "them", text: "绝不该出现的代回" }],
      }],
      groups: [],
      notes: [],
      searches: [],
      moment: null,
    },
    innerMonologue: "下午终于能喘口气了，有点想问问小月在干嘛。",
    hormones: { dopamine: 60, serotonin: 70, endorphins: 56, oxytocin: 60, cortisol: 16, norepinephrine: 28, gaba: 64, sexHormones: 46, thyroid: 56 },
    bodyDelta: { stamina: -10, sleepiness: 6, hunger: 12, health: 0 },
    trigger: "外送结束喝到冰咖啡",
  });
}

try {
  await mkdir(".runtime", { recursive: true });
  server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });
  const now = new Date(realStart).toISOString();
  const provider = { id: "fixture", name: "测试", apiBaseUrl: "http://127.0.0.1:1/v1", apiKey: "fixture-key", apiType: "chat-completions", modelId: "fixture", models: ["fixture"], updatedAt: now };
  const owner = {
    ...makePocketContact({ name: "奶糖", gender: "female", avatar: "/touxiang/9.png", personality: "在北街花店工作，温柔细腻，黏人爱分享", greeting: "", sourceLabel: "自定义" }),
    wechatCreatedAt: new Date(realStart - 2 * 3600_000).toISOString(),
    emotionProfile: { sleepTime: "23:30", wakeTime: "07:30", proactiveLevel: 2 },
  };
  const state = {
    ...emptyPocketState(),
    contacts: [owner],
    wechatClock: { initialTime, initialRealTime: realStart },
  };
  const seed = {
    version: 1,
    chatMode: "ai",
    activeProviderId: provider.id,
    providers: [provider],
    userProfile: { nickname: "小月", bio: "喜欢画画", avatarImage: "/touxiang/20.png" },
    chatSessions: [{ id: sessionId, title: "角色日常测试", mode: "ai", workspaceKey: "default", workspaceName: "默认工作区", messages: [], createdAt: now, updatedAt: now, pocketPhone: state }],
  };
  assert.ok((await fetch(`${server.url}/api/app-data`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: seed }) })).ok);

  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, timezoneId: "Asia/Shanghai" });
  page.setDefaultTimeout(15000);
  await page.clock.setFixedTime(realStart);
  page.on("pageerror", error => errors.push(error.message));

  await page.route("**/api/chat/completions", async route => {
    const body = route.request().postDataJSON();
    phoneRequests.push(body);
    const lastPrompt = body.request.messages.at(-1).content;
    let output;
    if (lastPrompt.includes("角色自主生活生成任务")) {
      lifeRun += 1;
      output = makeLifeJson(lifeRun);
    } else {
      output = fixtureWechatTurn("刚送完花束，我在街角咖啡歇口气呢", phoneRequests.length);
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ choices: [{ message: { role: "assistant", content: output } }] }) });
  });

  const phone = page.locator(".pocket-panel");
  const read = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  const button = (name, parent = phone) => parent.getByRole("button", { name, exact: true });

  await page.goto(server.url);
  await button("打开Agent Chat", page).click();
  const maximize = button("最大化窗口", page);
  if (await maximize.isVisible()) await maximize.click();
  const expand = button("展开右侧栏", page);
  if (await expand.isVisible()) await expand.click();
  await button("手机", page).click();

  // Open TA's phone -> Daily Life
  await button("打开ta的手机").click();
  await button("查看奶糖的手机").click();
  await button("打开日常").click();

  const autoSwitch = phone.getByRole("switch", { name: "自动推进日常" });
  assert.equal(await autoSwitch.getAttribute("aria-checked"), "false");
  await autoSwitch.click();
  assert.equal((await read()).settings.lifeAuto, true);

  await button("演绎今日动态").click();
  await phone.locator(".pocket-life-episode").filter({ hasText: "早市玫瑰到货" }).waitFor();
  assert.ok(await phone.locator(".pocket-life-hero").filter({ hasText: "修剪香槟玫瑰" }).isVisible());

  // Switch to Schedule tab and back
  await phone.getByRole("tab", { name: "作息表" }).click();
  await phone.locator(".pocket-life-slot").filter({ hasText: "修剪香槟玫瑰" }).waitFor();
  await phone.screenshot({ path: ".runtime/pocket-life-schedule.png", animations: "disabled" });
  await phone.getByRole("tab", { name: "时间轴" }).click();
  await phone.screenshot({ path: ".runtime/pocket-life-timeline.png", animations: "disabled" });

  // Narrow layout overflow check
  assert.equal(await phone.locator(".pocket-life-body").evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);

  // Trace jump: chat -> browser -> note -> moment
  await phone.locator(".pocket-life-trace.is-chat").click();
  await phone.getByText("我刚闻到香味了！", { exact: true }).waitFor();
  await button("返回微信列表").click();
  await button("回到手机桌面").click();
  await button("打开日常").click();

  await phone.locator(".pocket-life-trace.is-browser").click();
  await phone.getByText("香槟玫瑰怎么醒花", { exact: true }).waitFor();
  await button("返回手机桌面").click();
  await button("打开日常").click();

  await phone.locator(".pocket-life-trace.is-note").click();
  await phone.getByText("早班待办清单", { exact: true }).waitFor();
  await button("返回手机桌面").click();
  await button("打开日常").click();

  await phone.locator(".pocket-life-trace.is-moment").click();
  await phone.getByText("早上的玫瑰还带着露水。", { exact: true }).waitFor();
  await button("返回微信").click();
  await phone.locator(".pocket-life-episode").filter({ hasText: "早市玫瑰到货" }).waitFor();

  // Calendar forward jump automatically runs autonomous life update then chains proactive chat
  await button("返回手机桌面").click();
  await button("选择其他角色").click();
  await phone.locator(".pocket-owner-live").filter({ hasText: "北街花店 · 修剪香槟玫瑰" }).waitFor();
  await button("返回手机桌面").click();

  await button("打开日历").click();
  await phone.getByLabel("跳转时间", { exact: true }).fill("15:00");
  await button("跳转到选定时间").click();
  await phone.locator(".pocket-calendar-feedback").waitFor();

  // Wait for life update + unilateral proactive message (no second proactive call needed)
  await phone.locator(".pocket-island.has-notice").filter({ hasText: "街角咖啡" }).waitFor();
  const savedAfterJump = await read();
  assert.equal(savedAfterJump.characterPhones[owner.id].life.episodes.length, 2);
  assert.equal(savedAfterJump.characterPhones[owner.id].life.currentActivity.location, "街角咖啡");
  assert.ok(lifeRun >= 2);
  // Protagonist must never be duplicated in character's phone contacts or replied to automatically.
  const ownerNpcs = savedAfterJump.characterPhones[owner.id].contacts;
  assert.equal(ownerNpcs.some(c => c.name.includes("小月")), false);
  assert.equal(savedAfterJump.contacts[0].messages.some(m => m.content.includes("绝不该出现的代回")), false);
  assert.equal(savedAfterJump.contacts[0].messages.filter(m => m.role === "assistant").length, 1);
  assert.equal(savedAfterJump.contacts[0].messages.filter(m => m.role === "user").length, 0);

  // Inner dialog shows live life status pill
  await phone.locator(".pocket-island.has-notice").click();
  await phone.locator(".pocket-wechat-header .pocket-avatar-button").click();
  await phone.locator(".pocket-inner-life-pill").filter({ hasText: "街角咖啡 · 喝冰美式歇口气" }).waitFor();
  await button("关闭内心独白").click();

  // Main timeline renders daily life records and supports reverse-sync delete
  const mainLifeBubble = page.locator(".chat-message").filter({ hasText: "送完花束歇脚" }).first();
  await mainLifeBubble.waitFor();
  const moreBtn = mainLifeBubble.locator(".chat-message-more");
  await moreBtn.scrollIntoViewIfNeeded();
  await moreBtn.click();
  await page.locator(".chat-message-menu").getByRole("button", { name: "删除", exact: true }).click();
  await page.waitForFunction(({ k, id }) => JSON.parse(localStorage.getItem(k)).characterPhones[id].life.episodes.length === 1, { k: key, id: owner.id });

  assert.deepEqual(errors, []);
  console.log("PASS: character autonomous life view, schedule/timeline, trace jumps, calendar auto-advance chained proactive chat, inner live pill, main timeline reverse sync");
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: ".runtime/pocket-life-failure.png" });
  throw error;
} finally {
  await browser?.close();
  server?.server.closeAllConnections();
  if (server) await new Promise(resolve => server.server.close(resolve));
  assert.ok(root.startsWith(join(tmpdir(), "renge-character-life-")));
  await rm(root, { recursive: true, force: true });
}
