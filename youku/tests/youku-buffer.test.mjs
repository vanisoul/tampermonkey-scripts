// 優酷緩衝調整 2.0.0：對應 SPEC「測試策略」1–9。執行：node --test youku/tests/
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  boot,
  createDocument,
  createClock,
  el,
  makeConfig,
  makeCore,
  makeVideoPlayer,
  readSource,
  USERSCRIPT_PATH,
  TEST_MARKER,
} from "./harness.mjs";

const SCRIPT = fileURLToPath(USERSCRIPT_PATH);

describe("靜態檢查與 metadata（驗收 1、4）", () => {
  test("node --check 通過", () => {
    execFileSync(process.execPath, ["--check", SCRIPT]);
  });

  test("metadata 符合 SPEC", () => {
    const src = readSource();
    const meta = src.slice(src.indexOf("// ==UserScript=="), src.indexOf("// ==/UserScript==") + 18);
    const field = (name) => [...meta.matchAll(new RegExp(`^// @${name}\\s+(.+)$`, "gm"))].map((m) => m[1].trim());
    assert.deepEqual(field("name"), ["優酷緩衝調整"]);
    assert.deepEqual(field("namespace"), ["https://github.com/vanisoul/tampermonkey-typescript"]);
    assert.deepEqual(field("version"), ["2.1.0"]);
    assert.deepEqual(field("description"), ["調整優酷播放器緩衝時間（預設 250 秒）；尚未實站測試，待訂閱後驗證"]);
    assert.deepEqual(field("author"), ["Vanisoul"]);
    assert.deepEqual(field("match"), ["https://v.youku.com/*"]);
    assert.deepEqual(field("run-at"), ["document-idle"]);
    assert.match(meta, /^\/\/ @noframes\s*$/m);
    assert.deepEqual(field("license"), ["MIT"]);
    assert.deepEqual(field("grant").sort(), [
      "GM_getValue",
      "GM_openInTab",
      "GM_registerMenuCommand",
      "GM_setValue",
      "GM_unregisterMenuCommand",
      "unsafeWindow",
    ]);
    const history = field("updateHistory");
    assert.equal(history[0], "1.0.0 (2024-02-14) 建立 youku BufferTime Change");
    assert.match(history[1], /^2\.0\.0 \(2026-12-05\) 改寫為原生 JS/);
  });

  test("沒有 alert、onPlaying、React／MUI、import／export；只有一個 TEST_EXPORTS 標記", () => {
    const src = readSource();
    assert.doesNotMatch(src, /\balert\s*\(/);
    assert.doesNotMatch(src, /onPlaying/);
    assert.doesNotMatch(src, /React|@mui|createRoot|require\(/);
    assert.doesNotMatch(src, /^\s*(import|export)\s/m);
    assert.equal(src.split(TEST_MARKER).length, 2);
  });
});

describe("1. 播放核心候選", () => {
  test("只有 _core：寫入並讀取", () => {
    const cfg = makeConfig();
    const core = makeCore({ configs: [cfg], bufferLength: 12.34 });
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core }) } });
    assert.deepEqual(cfg.values, { maxBufferLength: 250, maxDecodeBufferLength: 250 });
    env.press();
    assert.equal(env.toastText(), "目前緩衝：12.3 秒（設定 250 秒）");
  });

  test("只有 _proxy.player：寫入並讀取", () => {
    const cfg = makeConfig();
    const proxyPlayer = makeCore({ configs: [cfg], bufferLength: 5 });
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ proxyPlayer }) } });
    assert.deepEqual(cfg.values, { maxBufferLength: 250, maxDecodeBufferLength: 250 });
    env.press();
    assert.equal(env.toastText(), "目前緩衝：5.0 秒（設定 250 秒）");
  });

  test("兩者是同一物件：每個屬性只寫一次", () => {
    const cfg = makeConfig();
    const core = makeCore({ configs: [cfg] });
    // 計算每輪走訪幾次，避免「值相同不寫入」掩蓋去重失效。
    const controller = core.mainController;
    let visits = 0;
    Object.defineProperty(core, "mainController", { get: () => (visits++, controller) });
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core, proxyPlayer: core }) } });
    assert.deepEqual(cfg.writes, { maxBufferLength: 1, maxDecodeBufferLength: 1 });
    assert.equal(visits, 1);
    env.clock.tick(3000);
    assert.equal(visits, 4);
  });

  test("兩者是不同物件：兩邊都寫入；讀緩衝量時 _core 優先", () => {
    const a = makeConfig();
    const b = makeConfig();
    const core = makeCore({ configs: [a], bufferLength: 42.46 });
    const proxyPlayer = makeCore({ configs: [b], bufferLength: 7 });
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core, proxyPlayer }) } });
    assert.deepEqual(a.values, { maxBufferLength: 250, maxDecodeBufferLength: 250 });
    assert.deepEqual(b.values, { maxBufferLength: 250, maxDecodeBufferLength: 250 });
    env.press();
    assert.equal(env.toastText(), "目前緩衝：42.5 秒（設定 250 秒）");
  });

  test("_core 讀不到緩衝量時改用 _proxy.player", () => {
    const core = makeCore({});
    const proxyPlayer = makeCore({ bufferLength: 3.06 });
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core, proxyPlayer }) } });
    env.press();
    assert.equal(env.toastText(), "目前緩衝：3.1 秒（設定 250 秒）");
  });

  test("兩者都沒有：不丟例外，提示讀不到緩衝資訊", () => {
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({}) } });
    env.clock.tick(5000);
    env.press();
    assert.equal(env.toastText(), "讀不到緩衝資訊（播放器結構可能已改版）");
  });

  test("沒有 videoPlayer：提示找不到播放器", () => {
    const env = boot();
    env.press();
    assert.equal(env.toastText(), "找不到優酷播放器");
  });

  test("播放器屬性丟例外時不中斷輪詢", () => {
    const uw = {};
    Object.defineProperty(uw, "videoPlayer", {
      configurable: true,
      get() {
        throw new Error("boom");
      },
    });
    const env = boot({ unsafeWindow: uw });
    env.clock.tick(3000);
    const throwing = { context: { core: { get _core() { throw new Error("x"); }, _proxy: { player: makeCore({}) } } } };
    Object.defineProperty(uw, "videoPlayer", { value: throwing });
    env.clock.tick(3000);
    assert.equal(throwing.context.core._proxy.player.mainController.timelineList[0].config.maxBufferLength, 250);
    assert.equal(env.clock.intervals.size, 1);
  });

  test("bufferLength 不是有限數值時視為讀不到", () => {
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ bufferLength: NaN }) }) } });
    env.press();
    assert.equal(env.toastText(), "讀不到緩衝資訊（播放器結構可能已改版）");
  });
});

describe("2. 播放器晚出現", () => {
  test("第 N 秒才出現時，下一輪會套用", () => {
    const uw = {};
    const env = boot({ unsafeWindow: uw });
    env.clock.tick(7000);
    const cfg = makeConfig();
    uw.videoPlayer = makeVideoPlayer({ core: makeCore({ configs: [cfg] }) });
    assert.equal(cfg.values.maxBufferLength, 90);
    env.clock.tick(1000);
    assert.deepEqual(cfg.values, { maxBufferLength: 250, maxDecodeBufferLength: 250 });
  });

  test("找不到播放器時不提示、不寫 console", () => {
    const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
    const calls = [];
    for (const k of Object.keys(original)) console[k] = (...a) => calls.push([k, a]);
    try {
      const env = boot();
      env.clock.tick(10000);
      assert.equal(env.toastHost(), null);
    } finally {
      Object.assign(console, original);
    }
    assert.deepEqual(calls, []);
  });
});

describe("3. timeline 被換掉／config 被重設", () => {
  test("timeline 陣列換新、config 重設成 90／30，暫停中也會在下一輪補回", () => {
    const cfg = makeConfig();
    const core = makeCore({ configs: [cfg] });
    const vp = makeVideoPlayer({ core });
    assert.equal(vp.context.core.state, "paused");
    const env = boot({ unsafeWindow: { videoPlayer: vp } });
    assert.equal(cfg.values.maxBufferLength, 250);

    cfg.config.maxBufferLength = 90;
    cfg.config.maxDecodeBufferLength = 30;
    env.clock.tick(1000);
    assert.deepEqual(cfg.values, { maxBufferLength: 250, maxDecodeBufferLength: 250 });

    const fresh = makeConfig();
    core.mainController.timelineList = [{ config: fresh.config }, { config: makeConfig().config }];
    env.clock.tick(1000);
    assert.deepEqual(fresh.values, { maxBufferLength: 250, maxDecodeBufferLength: 250 });
  });
});

describe("4. 不新增屬性、相同值不寫入", () => {
  test("屬性不存在時不新增；空 config、非陣列 timeline 略過", () => {
    const only = makeConfig({ maxBufferLength: 90 });
    const core = makeCore({ configs: [only] });
    core.mainController.timelineList.push({ config: {} }, { config: null }, null);
    boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core }) } });
    assert.equal(only.values.maxBufferLength, 250);
    assert.equal("maxDecodeBufferLength" in only.config, false);
    assert.deepEqual(Object.keys(core.mainController.timelineList[1].config), []);

    const weird = makeCore({});
    weird.mainController.timelineList = { 0: { config: makeConfig().config }, length: 1 };
    boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core: weird }) } });
    assert.equal(weird.mainController.timelineList[0].config.maxBufferLength, 90);

    // 可迭代但不是陣列（Set、產生器）也要略過，確保檢查的是 Array.isArray 而不是真值。
    const setCfg = makeConfig();
    const genCfg = makeConfig();
    const setCore = makeCore({});
    setCore.mainController.timelineList = new Set([{ config: setCfg.config }]);
    const genCore = makeCore({});
    genCore.mainController.timelineList = (function* () {
      yield { config: genCfg.config };
    })();
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core: setCore, proxyPlayer: genCore }) } });
    env.clock.tick(3000);
    assert.deepEqual(setCfg.writes, { maxBufferLength: 0, maxDecodeBufferLength: 0 });
    assert.deepEqual(genCfg.writes, { maxBufferLength: 0, maxDecodeBufferLength: 0 });
  });

  test("值已相同時不寫入（setter 計數）", () => {
    const cfg = makeConfig();
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ configs: [cfg] }) }) } });
    env.clock.tick(10000);
    assert.deepEqual(cfg.writes, { maxBufferLength: 1, maxDecodeBufferLength: 1 });
  });
});

describe("5. onPlaying", () => {
  test("不被替換，也不被呼叫", () => {
    let called = 0;
    const onPlaying = () => called++;
    const vp = makeVideoPlayer({ core: makeCore({}), onPlaying });
    vp.context.core.state = "playing";
    const env = boot({ unsafeWindow: { videoPlayer: vp } });
    env.clock.tick(30000);
    env.press();
    assert.equal(vp._player.onPlaying, onPlaying);
    assert.equal(called, 0);
  });
});

describe("6. 快捷鍵", () => {
  const setup = () => boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ bufferLength: 42.46 }) }) } });

  test("keydown 監聽在 capture 階段，觸發時不攔截事件", () => {
    const env = setup();
    const keydown = env.document.listeners.filter((l) => l.type === "keydown");
    assert.equal(keydown.length, 1);
    assert.equal(keydown[0].options, true);
    const event = env.press({ key: "v" });
    assert.equal(env.toastText(), "目前緩衝：42.5 秒（設定 250 秒）");
    assert.equal(event.defaultPrevented, false);
    assert.equal(event.propagationStopped, false);
  });

  test("V、Shift+V 會觸發", () => {
    for (const init of [{ key: "V" }, { key: "V", shiftKey: true }]) {
      const env = setup();
      env.press(init);
      assert.equal(env.toastText(), "目前緩衝：42.5 秒（設定 250 秒）", JSON.stringify(init));
    }
  });

  test("可編輯元素內、修飾鍵、IME、repeat、沒有 key 都忽略", () => {
    const cases = [
      (d) => ({ target: el(d, "input") }),
      (d) => ({ target: el(d, "textarea") }),
      (d) => ({ target: el(d, "select") }),
      (d) => ({ target: el(d, "span", {}, el(d, "div", { contenteditable: "true" })) }),
      (d) => ({ target: el(d, "div", { contenteditable: "" }) }),
      (d) => ({ target: el(d, "div", { isContentEditable: true }) }),
      (d) => ({ target: el(d, "div", { role: "textbox" }) }),
      (d) => {
        // Shadow DOM 內的輸入框：target 被重新指定成 host，composedPath 才有 input。
        const host = el(d, "div");
        const input = d.createElement("input");
        return { target: host, composedPath: () => [input, host, d.body, d.documentElement] };
      },
      () => ({ ctrlKey: true }),
      () => ({ altKey: true }),
      () => ({ metaKey: true }),
      () => ({ isComposing: true }),
      () => ({ keyCode: 229 }),
      () => ({ repeat: true }),
      () => ({ key: undefined }),
      () => ({ key: 86 }),
      () => ({ key: "b" }),
    ];
    for (const make of cases) {
      const env = setup();
      const init = make(env.document);
      env.press(init);
      assert.equal(env.toastHost(), null, `應忽略：${Object.keys(init).join(",")}`);
    }
  });

  test("contenteditable=false 不視為可編輯", () => {
    const env = setup();
    env.press({ target: el(env.document, "div", { contenteditable: "false" }) });
    assert.notEqual(env.toastHost(), null);
  });
});

describe("7. 選單與設定", () => {
  const bufferCases = (input) => {
    const cfg = makeConfig();
    const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ configs: [cfg] }) }) }, prompts: [input] });
    env.gm.clickMenu(0);
    return { env, cfg };
  };

  test("初始選單文字與順序", () => {
    const env = boot();
    assert.deepEqual(env.gm.menuTexts(), ["設定Buffer時間（目前 250 秒）", "設定查看目前 video buffer 按鈕（目前 v）", "贊助"]);
    assert.equal(env.gm.log.register.length, 3);
  });

  for (const [input, value] of [["250", 250], [" 250 ", 250], ["10", 10], ["1800", 1800]]) {
    test(`bufferTime 接受 ${JSON.stringify(input)}`, () => {
      const { env, cfg } = bufferCases(input);
      assert.deepEqual(env.gm.log.set, [["bufferTime", value]]);
      assert.equal(cfg.values.maxBufferLength, value, "立即套用");
      assert.equal(env.toastText(), `已設定Buffer時間為 ${value} 秒`);
      assert.equal(env.gm.menuTexts()[0], `設定Buffer時間（目前 ${value} 秒）`);
    });
  }

  for (const input of ["9", "1801", "0x64", "1e2", "250.0", "12abc", "-5", "   "]) {
    test(`bufferTime 拒絕 ${JSON.stringify(input)}`, () => {
      const { env } = bufferCases(input);
      assert.deepEqual(env.gm.log.set, []);
      assert.equal(env.toastText(), "請輸入 10–1800 的整數");
      assert.equal(env.gm.log.register.length, 3);
    });
  }

  for (const input of [null, ""]) {
    test(`bufferTime 取消／空字串（${JSON.stringify(input)}）不變更也不提示`, () => {
      const { env } = bufferCases(input);
      assert.deepEqual(env.gm.log.set, []);
      assert.equal(env.toastHost(), null);
      assert.equal(env.gm.log.unregister.length, 0);
    });
  }

  test("prompt 預設值帶入已存的值", () => {
    const env = boot({ gmValues: { bufferTime: 3600, key: "k" }, prompts: [null, null] });
    env.gm.clickMenu(0);
    env.gm.clickMenu(1);
    assert.equal(env.promptCalls[0].def, "3600");
    assert.equal(env.promptCalls[1].def, "k");
  });

  for (const [input, value] of [["v", "v"], [" Q ", "Q"], ["😀", "😀"]]) {
    test(`key 接受 ${JSON.stringify(input)}`, () => {
      const env = boot({ unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ bufferLength: 1 }) }) }, prompts: [input] });
      env.gm.clickMenu(1);
      assert.deepEqual(env.gm.log.set, [["key", value]]);
      assert.equal(env.toastText(), `已設定觸發鍵為 ${value}`);
      assert.equal(env.gm.menuTexts()[1], `設定查看目前 video buffer 按鈕（目前 ${value}）`);
      env.clock.tick(5000);
      env.press({ key: value.toLowerCase() });
      assert.equal(env.toastText(), "目前緩衝：1.0 秒（設定 250 秒）");
    });
  }

  for (const input of ["ab", "   ", "😀😀"]) {
    test(`key 拒絕 ${JSON.stringify(input)}`, () => {
      const env = boot({ prompts: [input] });
      env.gm.clickMenu(1);
      assert.deepEqual(env.gm.log.set, []);
      assert.equal(env.toastText(), "只能輸入一個字");
    });
  }

  for (const stored of [" ", 5, "ab", null]) {
    test(`已存的 key ${JSON.stringify(stored)} 無效：改用 v、不改寫、選單標示`, () => {
      const env = boot({
        gmValues: { key: stored },
        unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ bufferLength: 2 }) }) },
        prompts: [null],
      });
      assert.equal(env.gm.menuTexts()[1], "設定查看目前 video buffer 按鈕（目前 v（已存的值無效））");
      env.press({ key: "v" });
      assert.equal(env.toastText(), "目前緩衝：2.0 秒（設定 250 秒）");
      env.gm.clickMenu(1);
      assert.equal(env.promptCalls[0].def, "v");
      assert.deepEqual(env.gm.log.set, []);
      assert.equal(env.gm.store.get("key"), stored);
    });
  }

  test("舊 GM 值能讀取；3600、5 原樣套用且不被改寫", () => {
    for (const stored of [3600, 5]) {
      const cfg = makeConfig();
      const env = boot({
        gmValues: { bufferTime: stored, key: "b" },
        unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ configs: [cfg], bufferLength: 1 }) }) },
      });
      env.clock.tick(5000);
      assert.deepEqual(cfg.values, { maxBufferLength: stored, maxDecodeBufferLength: stored });
      assert.deepEqual(env.gm.log.set, []);
      assert.equal(env.gm.menuTexts()[0], `設定Buffer時間（目前 ${stored} 秒）`);
      env.press({ key: "B" });
      assert.equal(env.toastText(), `目前緩衝：1.0 秒（設定 ${stored} 秒）`);
    }
  });

  test("已存的 0、負數、非數字：不套用、不改寫、選單與快捷鍵有說明", () => {
    for (const stored of [0, -5, "abc", NaN]) {
      const cfg = makeConfig();
      const env = boot({
        gmValues: { bufferTime: stored },
        unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ configs: [cfg], bufferLength: 4 }) }) },
      });
      env.clock.tick(5000);
      assert.deepEqual(cfg.writes, { maxBufferLength: 0, maxDecodeBufferLength: 0 });
      assert.deepEqual(env.gm.log.set, []);
      assert.match(env.gm.menuTexts()[0], /（無效，未套用）/);
      env.press();
      assert.match(env.toastText(), /；目前設定值無效，未套用$/);
      assert.doesNotMatch(env.toastText(), /（設定 /, "無效時不要寫成像已套用的「設定 N 秒」");
    }
    const str = boot({
      gmValues: { bufferTime: "300" },
      unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ bufferLength: 4 }) }) },
    });
    str.press();
    assert.equal(str.toastText(), '目前緩衝：4.0 秒（已存的設定值 "300"）；目前設定值無效，未套用');
    const zero = boot({
      gmValues: { bufferTime: 0 },
      unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ bufferLength: 4 }) }) },
    });
    zero.press();
    assert.equal(zero.toastText(), "目前緩衝：4.0 秒（已存的設定值 0）；目前設定值無效，未套用");
    const env = boot({ gmValues: { bufferTime: 0 } });
    env.press();
    assert.equal(env.toastText(), "找不到優酷播放器；目前設定值無效，未套用");
  });

  test("選單 API 丟例外時，仍會存檔、立即套用並顯示吐司", () => {
    const cfg = makeConfig();
    const env = boot({
      unsafeWindow: { videoPlayer: makeVideoPlayer({ core: makeCore({ configs: [cfg], bufferLength: 1 }) }) },
      prompts: ["300", "k"],
    });
    env.gm.failRegister = true;
    env.gm.GM_unregisterMenuCommand = () => {
      throw new Error("unregister failed");
    };
    env.context.GM_unregisterMenuCommand = env.gm.GM_unregisterMenuCommand;
    env.gm.clickMenu(0);
    assert.deepEqual(env.gm.log.set, [["bufferTime", 300]]);
    assert.equal(cfg.values.maxBufferLength, 300, "立即套用，不等下一輪");
    assert.equal(env.toastText(), "已設定Buffer時間為 300 秒");
    env.gm.clickMenu(1);
    assert.deepEqual(env.gm.log.set.at(-1), ["key", "k"]);
    assert.equal(env.toastText(), "已設定觸發鍵為 k");
    env.clock.tick(5000);
    env.press({ key: "k" });
    assert.equal(env.toastText(), "目前緩衝：1.0 秒（設定 300 秒）");
    assert.equal(env.clock.intervals.size, 1);
  });

  test("改值後正好 3 次取消、3 次註冊，順序不變", () => {
    const env = boot({ prompts: ["300", "k"] });
    const firstIds = env.gm.log.register.map((r) => r.id);
    env.gm.clickMenu(0);
    assert.deepEqual(env.gm.log.unregister, firstIds);
    assert.equal(env.gm.log.register.length, 6);
    assert.deepEqual(env.gm.menuTexts(), ["設定Buffer時間（目前 300 秒）", "設定查看目前 video buffer 按鈕（目前 v）", "贊助"]);
    env.gm.clickMenu(1);
    assert.equal(env.gm.log.unregister.length, 6);
    assert.equal(env.gm.log.register.length, 9);
    assert.deepEqual(env.gm.menuTexts(), ["設定Buffer時間（目前 300 秒）", "設定查看目前 video buffer 按鈕（目前 k）", "贊助"]);
  });
});

describe("吐司", () => {
  test("Shadow DOM、屬性與 3 秒後消失（不留空元素）", () => {
    const env = boot();
    env.press();
    const host = env.toastHost();
    assert.equal(host.parentNode, env.document.body);
    assert.equal(host.getAttribute("role"), "status");
    assert.equal(host.getAttribute("aria-live"), "polite");
    const expected = {
      all: "initial",
      position: "fixed",
      left: "0",
      right: "0",
      display: "flex",
      "justify-content": "center",
      "z-index": "2147483647",
      "pointer-events": "none",
    };
    for (const [name, value] of Object.entries(expected)) {
      assert.equal(host.style.getPropertyValue(name), value, name);
      assert.equal(host.style.getPropertyPriority(name), "important", name);
    }
    assert.equal(host.style.props.has("transform"), false, "不用 transform 置中，避免寬度被限制在 50vw");
    assert.equal([...host.style.props.keys()][0], "all", "all: initial 必須最先設定");
    env.clock.tick(2999);
    assert.notEqual(env.toastHost(), null);
    env.clock.tick(1);
    assert.equal(env.toastHost(), null);
    assert.equal(env.document.body.childNodes.length, 0);
  });

  test("全螢幕時掛到全螢幕元素，fullscreenchange 時搬移；<video> 全螢幕改掛 body", () => {
    const env = boot();
    const full = el(env.document, "div");
    env.document.fullscreenElement = full;
    env.press();
    assert.equal(env.toastHost().parentNode, full);
    env.document.fullscreenElement = null;
    env.document.dispatch("fullscreenchange", {});
    assert.equal(env.toastHost().parentNode, env.document.body);

    env.document.fullscreenElement = el(env.document, "video");
    env.document.dispatch("fullscreenchange", {});
    assert.equal(env.toastHost().parentNode, env.document.body);
  });

  test("新吐司取代舊的，只有一個 host", () => {
    const env = boot({ prompts: ["ab"] });
    env.press();
    env.gm.clickMenu(1);
    assert.equal(env.toastText(), "只能輸入一個字");
    assert.equal(env.document.body.childNodes.length, 1);
  });
});

describe("8. 長時間模擬", () => {
  test("180 個週期、連續吐司：interval 1 個、timeout 最多 1 個、選單與 listener 不增加", () => {
    const vp = makeVideoPlayer({ core: makeCore({ bufferLength: 10 }) });
    const env = boot({ unsafeWindow: { videoPlayer: vp } });
    const listenerCount = env.document.listeners.length;
    for (let i = 0; i < 180; i++) {
      if (i % 2 === 0) env.press();
      if (i % 30 === 0) {
        const core = vp.context.core._core;
        core.mainController.timelineList = [{ config: makeConfig().config }];
      }
      env.clock.tick(1000);
    }
    assert.equal(env.clock.stats.intervalsCreated, 1);
    assert.equal(env.clock.intervals.size, 1);
    assert.equal(env.clock.stats.maxPendingTimeouts, 1);
    assert.ok(env.clock.timeouts.size <= 1);
    assert.equal(env.gm.log.register.length, 3);
    assert.equal(env.gm.log.unregister.length, 0);
    assert.equal(env.document.listeners.length, listenerCount);
    assert.deepEqual(env.document.listeners.map((l) => l.type).sort(), ["fullscreenchange", "keydown"]);
    assert.equal(env.alerts.length, 0);
    assert.ok(env.document.body.childNodes.length <= 1);
  });
});

describe("9. 重複注入", () => {
  test("第二次執行直接結束，沒有第二個 interval、listener 或選單", () => {
    const env = boot();
    env.reinject();
    assert.equal(env.clock.stats.intervalsCreated, 1);
    assert.equal(env.document.listeners.length, 2);
    assert.equal(env.gm.log.register.length, 3);
    const flag = Symbol.for("vanisoul.youku-buffer");
    assert.equal(env.unsafeWindow[flag], true);
    assert.equal(Object.getOwnPropertyDescriptor(env.unsafeWindow, flag).enumerable, false);
  });

  test("不同沙盒共用同一個 unsafeWindow 時也只啟動一次", () => {
    const uw = {};
    const document = createDocument();
    const clock = createClock();
    const first = boot({ unsafeWindow: uw, document, clock });
    boot({ unsafeWindow: uw, document, clock });
    assert.equal(clock.stats.intervalsCreated, 1);
    assert.equal(document.listeners.length, 2);
    assert.equal(first.gm.log.register.length, 3);
  });
});

describe("純函式", () => {
  test("parseBufferInput／parseShortcutInput／formatBufferLength", () => {
    const { exports: x } = boot();
    assert.equal(x.parseBufferInput(" 0250 "), 250);
    assert.equal(x.parseBufferInput("１００"), null);
    assert.equal(x.parseShortcutInput("👍🏽"), null);
    assert.equal(x.parseShortcutInput(5), null);
    assert.equal(x.formatBufferLength(0.05), "0.1");
    assert.equal(x.formatBufferLength(42.44), "42.4");
  });
});
