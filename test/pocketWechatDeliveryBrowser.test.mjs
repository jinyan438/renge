import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";
import { emptyPocketState, makePocketContact, pocketStorageKey } from "../src/pocketPhoneState.ts";
import { fixtureWechatTurn } from "./pocketPhoneInnerFixture.mjs";

const root = await mkdtemp(join(tmpdir(), "renge-wechat-delivery-"));
const id = "delivery-fixture";
const key = pocketStorageKey(id);
const requests = [];
const errors = [];
let server, browser, page;
let texts = ["刚经过那家花店", "今天的花开了"];
let fail = false;
try {
  await mkdir(".runtime", { recursive: true });
  server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });
  const now = new Date().toISOString();
  const initialTime = "2025-05-05T01:00:00.000Z";
  const provider = { id: "fixture", name: "测试", apiBaseUrl: "http://127.0.0.1:1/v1", apiKey: "fixture", apiType: "chat-completions", modelId: "fixture", models: ["fixture"], updatedAt: now };
  const contact = makePocketContact({ name: "小荷", personality: "黏人，爱分享", avatar: "/touxiang/9.png", greeting: "早安", sourceLabel: "朋友" });
  const phoneState = { ...emptyPocketState(), contacts: [contact], wechatClock: { initialTime, initialRealTime: Date.parse(now) } };
  const data = {
    version: 1, chatMode: "ai", activeProviderId: provider.id, providers: [provider], userProfile: { nickname: "小月", bio: "", avatarImage: "" },
    chatSessions: [{ id, title: "微信测试", mode: "ai", workspaceKey: "default", workspaceName: "默认工作区", messages: [], createdAt: now, updatedAt: now, pocketPhone: phoneState }],
  };
  assert.ok((await fetch(`${server.url}/api/app-data`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data }) })).ok);
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, timezoneId: "Asia/Shanghai" });
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/chat/completions", async route => {
    requests.push(route.request().postDataJSON().request.messages);
    if (fail) return route.fulfill({ status: 503, json: { error: "测试失败" } });
    const content = fixtureWechatTurn(JSON.stringify({ texts }), requests.length);
    await route.fulfill({ json: { choices: [{ message: { content } }] } });
  });
  await page.route("**/api/pi/chat", route => route.fulfill({ contentType: "text/event-stream", body: [
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", content: "当前时间：2025年5月7日中午12:30。" }, finish_reason: null }] })}`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}`, "data: [DONE]", "",
  ].join("\n\n") }));
  const phone = page.locator(".pocket-panel");
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  const button = (name, parent = phone) => parent.getByRole("button", { name, exact: true });
  const send = phone.locator(".pocket-send");
  const input = phone.locator(".pocket-composer textarea");
  const menu = phone.getByRole("dialog", { name: "消息操作" });
  async function action(text, name) {
    await phone.locator(".pocket-message-bubble").filter({ hasText: text }).last().click({ button: "right" });
    await button(name, menu).click();
  }
  async function open() {
    await button("打开Agent Chat", page).click();
    const maximize = button("最大化窗口", page);
    if (await maximize.isVisible()) await maximize.click();
    const expand = button("展开右侧栏", page);
    if (await expand.isVisible()) await expand.click();
    await button("手机", page).click();
    await button("打开微信").waitFor();
  }
  await page.goto(server.url);
  await open();
  await button("打开日历").click();
  await phone.getByLabel("跳转日期").fill("2025-05-06");
  await phone.getByLabel("跳转时间").fill("13:00");
  await button("跳转到选定时间").click();
  await phone.locator(".pocket-island.has-notice").filter({ hasText: texts[0] }).waitFor();
  assert.equal((await read()).contacts[0].messages.length, 2);
  assert.match(requests[0][0].content, /本次是主动发消息/);
  await button("回到手机桌面").click();
  await phone.locator(".pocket-icon-wechat .pocket-unread").filter({ hasText: "2" }).waitFor();
  assert.equal((await read()).contacts[0].proactive.count, 1);
  await phone.screenshot({ path: ".runtime/pocket-incoming.png", animations: "disabled" });
  await button("打开微信").click();
  assert.equal(await phone.locator(".pocket-contact-row .pocket-unread").textContent(), "2");
  await button("返回右侧工具").click();
  assert.equal(await button("手机", page).locator(".pocket-unread").textContent(), "2");
  await page.reload();
  await open();
  await phone.locator(".pocket-island.has-notice").click();
  await send.waitFor();
  assert.equal(await send.textContent(), "收回复");
  assert.equal((await read()).contacts[0].messages.some(message => message.unread), false);
  assert.equal(requests.length, 1);
  const first = phone.locator(".pocket-message-bubble").filter({ hasText: texts[0] });
  await first.hover();
  await page.mouse.down();
  await menu.waitFor();
  await page.mouse.up();
  await phone.screenshot({ path: ".runtime/pocket-bubble-menu.png", animations: "disabled" });
  await button("加入收藏", menu).click();
  await action(texts[1], "引用回复");
  await input.fill("给我带一束");
  await send.click();
  await action("给我带一束", "编辑文本");
  await menu.locator("textarea").fill("带一束白色的吧");
  await button("保存", menu).click();
  texts = ["白色百合", "很好看"];
  await send.click();
  await phone.getByText("很好看", { exact: true }).waitFor();
  assert.match(JSON.stringify(requests.at(-1)), /引用 小荷：今天的花开了/);
  assert.equal((await read()).contacts[0].innerHistory.length, 2);
  fail = true;
  await action("白色百合", "重说");
  await phone.getByText("测试失败", { exact: true }).waitFor();
  assert.equal((await read()).contacts[0].messages.at(-1).content, "很好看");
  fail = false;
  texts = ["好，白色桔梗怎么样？"];
  await button("重试回复").click();
  await phone.getByText(texts[0], { exact: true }).waitFor();
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /白色百合|很好看/);
  assert.match(JSON.stringify(requests.at(-1)), /带一束白色的吧/);
  assert.equal((await read()).contacts[0].innerHistory.length, 2);
  assert.equal(await page.locator(".chat-message").filter({ hasText: "白色百合" }).count(), 0);
  await phone.locator(".pocket-wechat-header .pocket-avatar-button").click();
  await phone.getByRole("tab", { name: "心路历程" }).click();
  assert.equal(await phone.locator(".pocket-inner-history li").count(), 2);
  await phone.screenshot({ path: ".runtime/pocket-heart-history.png", animations: "disabled" });
  await phone.getByRole("tab", { name: "底色" }).click();
  const cycle = phone.getByRole("switch", { name: "生理周期" });
  assert.equal(await cycle.isChecked(), true);
  assert.match(await phone.locator("#pocket-emotion-cycle-month").inputValue(), /^(0[1-9]|1[0-2])$/);
  assert.match(await phone.locator("#pocket-emotion-cycle-day").inputValue(), /^(0[1-9]|[12]\d|3[01])$/);
  await phone.locator("#pocket-emotion-cycle-month").selectOption("05");
  await phone.locator("#pocket-emotion-cycle-day").selectOption("04");
  await cycle.uncheck();
  assert.equal(await phone.locator("#pocket-emotion-cycle-month").count(), 0);
  assert.equal(await phone.locator("#pocket-emotion-cycle-day").count(), 0);
  assert.equal((await read()).contacts[0].emotionProfile.cycleStart, "05-04");
  await button("关闭内心独白").click();
  await input.fill("发错了");
  await send.click();
  await action("发错了", "撤回");
  await action("撤回了一条消息", "删除");
  assert.equal((await read()).contacts[0].messages.at(-1).content, texts[0]);
  // Empty send after a reply is a continuation. Compare the actual payloads
  // before and after another user turn, including the private state and time.
  const prior = (await read()).contacts[0];
  const priorReply = prior.messages.at(-1).content;
  const priorThought = prior.innerHistory.at(-1).content;
  const answered = requests.at(-1);
  assert.match(answered[0].content, /本次是回复消息/);
  assert.equal(await send.getAttribute("title"), "让对方接着说");
  texts = ["那我就让店员包起来啦"];
  await send.click();
  await phone.getByText(texts[0], { exact: true }).waitFor();
  const continuation = requests.at(-1);
  assert.match(continuation[0].content, /本次是接着说/);
  assert.doesNotMatch(JSON.stringify(continuation), /主动发来一条|本次是主动发消息|待回复消息的任务索引|发错了/);
  assert.equal(continuation.filter(m => m.content.includes("【微信生成任务")).length, 1);
  const continuedHistory = continuation.slice(1, -1);
  assert.ok(continuedHistory.some(m => m.role === "user" && m.content.includes("带一束白色的吧")));
  assert.ok(continuedHistory.some(m => m.role === "assistant" && m.content === priorReply));
  assert.ok(continuedHistory.some(m => m.content.includes(priorThought) && /内心独白.*13:00/.test(m.content)));
  assert.match(continuation.at(-1).content, /最后一条角色消息的微信时间为.*13:00.*当前微信时间为.*13:00.*对方没有发新消息/);
  const continued = (await read()).contacts[0];
  assert.equal(continued.messages.length, prior.messages.length + 1);
  assert.equal(continued.messages.at(-1).role, "assistant");
  assert.deepEqual(continued.proactive, prior.proactive);
  const followUp = "好，记得带回来";
  await input.fill(followUp);
  await send.click();
  texts = ["嗯，刚刚包好了"];
  await send.click();
  await phone.getByText(texts[0], { exact: true }).waitFor();
  const next = requests.at(-1);
  assert.match(next[0].content, /本次是回复消息/);
  assert.match(next.at(-1).content, /回应本轮待回复的消息/);
  assert.doesNotMatch(next.at(-1).content, /对方没有发新消息/);
  assert.deepEqual(next.slice(1, -1).filter(m => !m.content.includes("内心独白")), [
    ...continuedHistory.filter(m => !m.content.includes("内心独白")),
    { role: "assistant", content: continued.messages.at(-1).content },
    { role: "user", content: followUp },
  ]);
  assert.ok(next.some(m => m.content.includes(continued.innerHistory.at(-1).content)));
  await action("刚经过那家花店", "删除");
  await button("返回微信列表").click();
  await button("我").click();
  await button("收藏").click();
  assert.equal(await phone.locator(".pocket-favorite p").textContent(), "刚经过那家花店");
  await button("取消收藏").click();
  assert.equal((await read()).favorites.length, 0);
  await button("返回右侧工具").click();
  texts = ["这次在后台发来"];
  await page.getByPlaceholder("输入消息，可粘贴图片", { exact: true }).fill("进入下一段剧情");
  await button("发送", page).click();
  await button("手机", page).locator(".pocket-unread").waitFor();
  assert.equal((await read()).contacts[0].messages.at(-1).content, texts[0]);
  assert.equal((await read()).contacts[0].proactive.count, 1);
  assert.match(requests.at(-1)[0].content, /本次是主动发消息/);
  assert.match(requests.at(-1).at(-1).content, /当前微信时间为.*12:30/);
  assert.deepEqual(errors, []);
  console.log("PASS: calendar and background story delivery, pacing, unread sync, menus, safe regeneration, quotes, favorites, cycle and history");
} catch (error) {
  if (page) await page.screenshot({ path: ".runtime/pocket-delivery-failure.png" });
  throw error;
} finally {
  await browser?.close();
  server?.server.closeAllConnections();
  if (server) await new Promise(resolve => server.server.close(resolve));
  assert.ok(root.startsWith(join(tmpdir(), "renge-wechat-delivery-")));
  await rm(root, { recursive: true, force: true });
}
