// Run with playwright-core on NODE_PATH and Chrome installed.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const url = pathToFileURL(path.join(__dirname, "../ui/index.html")).href;
const publicRoom = {id: "one", name: "Reeve ABC123", locked: false};
const privateRoom = {id: "two", name: "Reeve DEF456", locked: true};
async function run(browser, mobile) {
  const page = await browser.newPage({
    viewport: mobile ? {width: 360, height: 640} : {width: 1060, height: 770},
    hasTouch: mobile, reducedMotion: mobile ? "no-preference" : "reduce",
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {
    window.sent = [];
    window.chrome.webview = {postMessage: msg => sent.push(JSON.parse(msg)), addEventListener() {}};
  });
  await page.goto(url);
  const click = selector => mobile ? page.tap(selector) : page.click(selector);
  const emit = data => page.evaluate(data => receive(data), data);
  const state = (role, rooms = [], channel = -1, counts = []) => emit({
    type: "state", scope: role, platform: mobile ? "Android" : "Windows",
    role, rooms, sources: [], count: 3, permission: true, clock: 0,
    surround: {channel, status: channel >= 0 ? "Connected" : "Off", counts},
  });
  const shown = () => page.locator("#nearbyAlert").evaluate(el => !el.inert);
  const sent = op => page.evaluate(op => window.sent.filter(x => x.op === op), op);
  await state("local");
  await state("local", [publicRoom]);
  assert(await shown());
  await page.waitForTimeout(360);
  if (process.env.REEVED_SHOTS) await page.screenshot({path: path.join(process.env.REEVED_SHOTS, "alert-" + mobile + ".png")});
  await click("#nearbyDismiss");
  await state("local");
  await state("local", [publicRoom]);
  assert(!await shown(), "repeated listing");
  await state("local", [privateRoom, publicRoom]);
  await click("#nearbyJoin");
  assert(await page.isVisible("#modal"));
  assert.equal((await sent("join")).length, 0);
  await page.fill("#pin", "1234");
  await click("#confirm");
  assert.deepEqual((await sent("join")).at(-1), {op:"join", value:"two", code:"1234"});
  await state("joining", [{id:"three",name:"Other"}]);
  await state("guest", [{id:"four",name:"Guest"}], 4);
  assert(!await shown());
  await page.evaluate(() => tabs("surround"));
  const speaker = msg => emit({type:"video", msg});
  await speaker("speaker-at 1234567890abcdef Windows 0");
  await speaker("speaker-at abcdef1234567890 Android 0");
  await click('[data-channel="0"]');
  await state("guest", [], 4);
  assert.equal(await page.locator("#channelName").textContent(), "Front left");
  assert.equal(await page.locator("#channelDevices li").count(), 2);
  assert.equal(await page.locator('[aria-pressed=true][data-channel]').getAttribute("data-channel"), "4");
  assert.equal((await sent("speaker")).length, 0);
  await speaker("speaker-off 1234567890abcdef");
  assert(!((await page.textContent("#channelDevices")).includes("ABCDEF")));
  await click('[data-channel="5"]');
  assert.match(await page.textContent("#channelDevices"), /No connected/);
  await click('[data-channel="4"]');
  assert.match(await page.textContent("#channelDevices"), /This device/);
  await click('[data-channel="0"]');
  await page.waitForTimeout(400);
  if (process.env.REEVED_SHOTS) await page.screenshot({path: path.join(process.env.REEVED_SHOTS, "map-" + mobile + ".png")});
  await click("#useChannel");
  assert.deepEqual((await sent("speaker")).map(x => x.value), ["0"]);
  await state("guest", [], 0);
  assert.equal(await page.locator('[aria-pressed=true][data-channel]').getAttribute("data-channel"), "0");
  await state("host", [{id:"five", name:"Host"}], 2);
  const peer = (id,msg) => emit({type:"request",id,msg});
  await peer("1","device 1234567890abcdef 3 0 Android 3");
  await peer("2","device 1234567890abcdef 3 0 Android 3");
  await peer("1","device-left");
  await click('[data-channel="3"]');
  assert.equal(await page.locator("#channelDevices li").count(), 1);
  assert.match(await page.textContent("#channelDevices"), /ABCDEF/);
  assert(!await shown());
  await state("local", [{id:"five", name:"Host"}]);
  assert(!await shown());
  const fresh = {...publicRoom, name:"Reeve FFFFFF"};
  await state("local", [fresh]);
  assert(await shown());
  await click("#nearbyJoin");
  assert.deepEqual((await sent("join")).at(-1), {op:"join",value:"one",code:""});
  await state("local", [{id:"x", name:"X"}, {id:"y", name:"Y"}]);
  assert.equal(await page.textContent("#nearbyJoin"), "View");
  await click("#nearbyJoin");
  assert(await page.isVisible("#sessions"));
  await state("local", [{id:"z",name:"Expired"}]);
  await state("local");
  assert(!await shown());
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log(mobile ? "Phone touch" : "Desktop reduced motion", "speaker inspection, reassignment, reconnect and discovery passed");
  await page.close();
}
(async () => {
  const browser = await chromium.launch({channel:"chrome"});
  try { for (const mobile of [true,false]) await run(browser,mobile); }
  finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
