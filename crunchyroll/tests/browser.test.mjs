import test from "node:test";
import assert from "node:assert/strict";
import { browser, transform, source, ASS } from "./load-userscript.mjs";

function fixture(config = {}) {
  const gm = JSON.stringify(config.gm || { skipIntro: false, skipCredits: false, autoNext: false });
  return `<!doctype html><html><head><style>#player-container{position:relative;width:640px;height:360px;background:black}video{width:100%;height:100%}</style></head><body>
  <input id="input"><textarea></textarea><div contenteditable="true"><span id="editable">輸入</span></div>
  <div id="player-container"><video></video><button aria-label="跳過片頭" aria-hidden="true">跳過片頭</button><button aria-label="跳過片尾名單" aria-hidden="true">跳過片尾名單</button><button data-testid="next-episode-button">下一集</button><button data-testid="play-pause-button">播放／暫停</button></div>
  <script>
  window.F = { media:{currentTime:12,duration:100,paused:true,ended:false,seeking:false,readyState:4},skipIntro:0,skipCredits:0,next:0,sourceChanges:[],clock:0,fetches:0,menus:new Map(),nextId:1,gm:${gm},audio:{language:'ja-JP',role:'main'},switchDelay:0 };
  const F=window.F;
  F.decorateVideo=()=>{const v=document.querySelector('video');for(const k of Object.keys(F.media))Object.defineProperty(v,k,{configurable:true,get:()=>F.media[k],set:x=>F.media[k]=x});};F.decorateVideo();
  const original={language:'zh-HK',role:2,format:2,displayName:'中文 (繁體)',videoUrl:new URL('https://vod.crunchyrollcdn.com/zh.mpd')};
  const ext={...original,format:1,videoUrl:new URL('https://vod.crunchyrollcdn.com/clean.mpd'),externalTextUrl:new URL('https://vod.crunchyrollcdn.com/zh.ass')};
  const model={id:'TEST1',manifest:{stitchedElements:[{textTracks:[original,ext]}]}};
  const engine={_activeVideoModel:model,_activeTextTrack:original,_textTrackVideoSwitchInProgress:false,activeAudioTrack$:{subscribe(fn){fn(F.audio);return {unsubscribe(){}}}},setTextTrack(t){F.sourceChanges.push(t.videoUrl.pathname);if(F.switchDelay){engine._textTrackVideoSwitchInProgress=true;const version=(F.switchVersion||0)+1;F.switchVersion=version;setTimeout(()=>{if(F.switchVersion!==version)return;engine._activeTextTrack=t;engine._textTrackVideoSwitchInProgress=false;},F.switchDelay);}else{engine._activeTextTrack=t;}}};
  const tracks={_currentTextTrack:original};
  const annotations=[{id:'intro',type:'SKIP_EVENT',subtype:'intro',localizedLabel:'跳過片頭',start:10,end:20},{id:'credits',type:'SKIP_EVENT',subtype:'credits',localizedLabel:'跳過片尾名單',start:90,end:100}];
  const desktop={_katamariPlayer:{playerOrchestrator:{_mediaEngine:engine,tracksOrchestrator:tracks}},_viewModels:{skipEventVM:{_annotations:annotations},nextEpisodeVM:{_nextEpisodeGuid:'TEST2',loadNextEpisode(){F.next++}}}};
  document.querySelector('#player-container').__reactFiber$fixture={return:{stateNode:{player:desktop}}};
  Object.assign(F,{engine,model,tracks,annotations,desktop,original,ext});
  document.querySelector('[aria-label="跳過片頭"]').onclick=()=>{F.skipIntro++;if(!F.skipStalls)F.media.currentTime=20};
  document.querySelector('[aria-label="跳過片尾名單"]').onclick=()=>{F.skipCredits++;if(!F.skipStalls)F.media.currentTime=F.creditLanding??100};
  document.querySelector('[data-testid="next-episode-button"]').onclick=()=>{F.next++};
  document.querySelector('[data-testid="play-pause-button"]').onclick=()=>{F.media.paused=!F.media.paused};
  F.select=(lang)=>{const t={...original,language:lang,displayName:lang,videoUrl:new URL('https://vod.crunchyrollcdn.com/'+lang+'.mpd')};const e={...ext,language:lang};model.manifest.stitchedElements[0].textTracks=[t,e];tracks._currentTextTrack=t;engine._activeTextTrack=t;};
  window.TEST_GM={get:(k,d)=>F.gm??d,set:(k,v)=>{F.gm=v},register:(label,callback)=>{const id=F.nextId++;F.menus.set(id,{label,callback});return id},unregister:id=>F.menus.delete(id),open:(url,opts)=>{F.opened={url,opts}}};
  </script></body></html>`;
}

let b;
test.before(async () => {
  b = await browser();
});
test.after(async () => {
  await b?.close();
});
async function setup(config = {}) {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await p.route("https://www.crunchyroll.com/**", (r) =>
    r.fulfill({ contentType: "text/html", body: fixture(config) }),
  );
  await p.route("https://vod.crunchyrollcdn.com/**", async (r) => {
    if (config.fetchDelay) await new Promise((r) => setTimeout(r, config.fetchDelay));
    await r
      .fulfill({
        status: config.fetchStatus || 200,
        contentType: "text/plain",
        body: ASS,
        headers: { "Access-Control-Allow-Origin": "*" },
      })
      .catch(() => {});
  });
  await p.goto("https://www.crunchyroll.com/zh-tw/watch/TEST1/test");
  await p.addScriptTag({ content: transform() });
  await p.evaluate(() => {
    window.E = CR_TEST.createEnhancer({
      win: window,
      gm: TEST_GM,
      now: () => F.clock,
      snapshot: () => (F.snapshotMissing ? null : CR_TEST.readSnapshot(window)),
    });
    E.start();
  });
  return { p, close: () => ctx.close() };
}
async function ready(p) {
  await p.waitForFunction(() => E.getState().subtitle?.status === "ready");
}

test("實際 React adapter 辨識音訊與字幕；選單不累積、贊助僅點擊才開啟", async () => {
  const { p, close } = await setup();
  try {
    assert.equal(await p.evaluate(() => CR_TEST.readSnapshot(window).audio.language), "ja-JP");
    const labels = await p.evaluate(() => [...F.menus.values()].map((x) => x.label));
    assert.equal(labels.length, 8);
    assert.equal(labels.at(-1), "贊助");
    assert.equal(await p.evaluate(() => F.opened), undefined);
    await p.evaluate(() => {
      [...F.menus.values()][0].callback();
      [...F.menus.values()][0].callback();
    });
    assert.equal(await p.evaluate(() => F.menus.size), 8);
    await p.evaluate(() => [...F.menus.values()].at(-1).callback());
    assert.deepEqual(await p.evaluate(() => F.opened), {
      url: "https://p.ecpay.com.tw/599195F",
      opts: { active: true },
    });
  } finally {
    await close();
  }
});

test("片頭官方淡出按鈕仍依時間跳過，殘留按鈕不重點", async () => {
  const { p, close } = await setup({ gm: { skipIntro: true, skipCredits: false, autoNext: false } });
  try {
    assert.equal(await p.evaluate(() => F.skipIntro), 1);
    await p.evaluate(() => {
      F.clock = 10000;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.skipIntro), 1);
    assert.equal(await p.evaluate(() => F.media.currentTime), 20);
  } finally {
    await close();
  }
});

test("跳過片尾卡在結尾：不靠 ended 或 timeupdate，補查下一集並有限重試", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: true, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.media.currentTime = 92;
      E.tick();
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.skipCredits), 1);
    assert.equal(await p.evaluate(() => F.next), 1);
    await p.evaluate(() => {
      for (const t of [4000, 8000, 12000, 16000]) {
        F.clock = t;
        E.tick();
      }
    });
    assert.equal(await p.evaluate(() => F.next), 3);
  } finally {
    await close();
  }
});

test("片尾後仍有劇情不提前換集，暫停在結尾不自行換集", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: true, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.creditLanding = 98;
      F.media.currentTime = 92;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 0);
    await p.evaluate(() => {
      F.clock = 16000;
      F.media.currentTime = 99.8;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 0);
    await p.evaluate(() => {
      F.media.paused = false;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 1);
  } finally {
    await close();
  }
});

test("DOM 控制項卸載仍可呼叫已驗證的下一集 VM；缺少下一集不連點", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: false, autoNext: true } });
  try {
    await p.evaluate(() => {
      document.querySelector('[data-testid="next-episode-button"]').remove();
      F.media.currentTime = 99.7;
      F.media.paused = false;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 1);
    await p.evaluate(() => {
      F.desktop._viewModels.nextEpisodeVM._nextEpisodeGuid = undefined;
      F.clock = 5000;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 1);
  } finally {
    await close();
  }
});

test("字幕偏移可儲存、正向校時、歸零還原來源，字幕文字不作 HTML", async () => {
  const { p, close } = await setup();
  try {
    await p.evaluate(() => {
      F.media.currentTime = 10;
      E.adjustOffset(100);
    });
    await ready(p);
    assert.equal(await p.locator("#crunchyroll-enhancer-subtitles").innerText(), "");
    await p.evaluate(() => {
      F.media.currentTime = 10.2;
      E.tick();
    });
    assert.match(await p.locator("#crunchyroll-enhancer-subtitles").innerText(), /第一句/);
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem(E.getState().subtitle.key))), {
      offsetMs: 100,
    });
    await p.evaluate(() => {
      F.media.currentTime = 12.2;
      E.tick();
    });
    assert.equal(await p.locator("#crunchyroll-enhancer-subtitles img").count(), 0);
    assert.match(await p.locator("#crunchyroll-enhancer-subtitles").innerText(), /<img/);
    await p.evaluate(() => E.adjustOffset("reset"));
    assert.equal(await p.locator("#crunchyroll-enhancer-subtitles").count(), 0);
    assert.equal(await p.evaluate(() => F.engine._activeTextTrack.videoUrl.pathname), "/zh.mpd");
    assert.equal(await p.evaluate(() => localStorage.length), 0);
  } finally {
    await close();
  }
});

test("載入既存偏移成功後吐司；切換字幕／音訊／影片不誤套", async () => {
  const { p, close } = await setup();
  try {
    await p.evaluate(() => {
      const k = E.getState().subtitle.key;
      E.stop();
      localStorage.setItem(k, JSON.stringify({ offsetMs: -300 }));
      window.E = CR_TEST.createEnhancer({ win: window, gm: TEST_GM, now: () => F.clock });
      E.start();
    });
    await ready(p);
    assert.match(await p.locator("#crunchyroll-enhancer-toast").innerText(), /已套用本集.*提前 0.3 秒/);
    await p.evaluate(() => {
      F.select("en-US");
      E.tick();
    });
    assert.equal(await p.evaluate(() => E.getState().subtitle.offset), 0);
    await p.evaluate(() => {
      F.audio = { language: "en-US", role: "dub" };
      E.tick();
    });
    assert.equal(await p.evaluate(() => E.getState().subtitle.offset), 0);
    await p.evaluate(() => {
      history.pushState({}, "", "/watch/TEST2/test");
      E.tick();
    });
    assert.equal(await p.evaluate(() => E.getState().subtitle), null);
    assert.equal(await p.locator("#crunchyroll-enhancer-subtitles").count(), 0);
  } finally {
    await close();
  }
});

test("字幕請求尚未完成時換語系／離頁，過期結果不換來源", async () => {
  const { p, close } = await setup({ fetchDelay: 400 });
  try {
    await p.evaluate(() => {
      E.adjustOffset(100);
      F.select("en-US");
      E.tick();
    });
    await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => F.sourceChanges.length), 0);
    assert.equal(await p.evaluate(() => E.getState().subtitle.offset), 0);
    await p.evaluate(() => {
      E.adjustOffset(100);
      history.pushState({}, "", "/browse");
      E.tick();
    });
    await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => F.sourceChanges.length), 0);
  } finally {
    await close();
  }
});

test("來源切換途中重設，最後回到官方影像", async () => {
  const { p, close } = await setup();
  try {
    await p.evaluate(() => {
      F.switchDelay = 300;
      E.adjustOffset(100);
    });
    await p.waitForFunction(() => E.getState().subtitle?.status === "switching");
    await p.evaluate(() => E.adjustOffset("reset"));
    await p.waitForTimeout(400);
    assert.equal(await p.evaluate(() => F.engine._activeTextTrack.videoUrl.pathname), "/zh.mpd");
    assert.equal(await p.locator("#crunchyroll-enhancer-subtitles").count(), 0);
  } finally {
    await close();
  }
});

test("字幕下載失敗不換影像、不顯示已套用成功，儲存偏移仍保留", async () => {
  const { p, close } = await setup({ fetchStatus: 403 });
  try {
    await p.evaluate(() => E.adjustOffset(100));
    await p.waitForFunction(() => E.getState().subtitle.status === "failed");
    assert.equal(await p.evaluate(() => F.sourceChanges.length), 0);
    assert.match(await p.locator("#crunchyroll-enhancer-toast").innerText(), /未能套用/);
    assert.equal(await p.evaluate(() => localStorage.length), 1);
  } finally {
    await close();
  }
});

test("快捷鍵輸入保護與跨分頁 storage 更新", async () => {
  const { p, close } = await setup();
  try {
    await p.locator("#input").focus();
    await p.keyboard.press("]");
    assert.equal(await p.evaluate(() => E.getState().subtitle.offset), 0);
    await p.locator("#editable").click();
    await p.keyboard.press("]");
    assert.equal(await p.evaluate(() => E.getState().subtitle.offset), 0);
    await p.evaluate(() => document.activeElement.blur());
    await p.keyboard.press("]");
    await ready(p);
    assert.equal(await p.evaluate(() => E.getState().subtitle.offset), 100);
    await p.evaluate(() => {
      const key = E.getState().subtitle.key;
      localStorage.setItem(key, JSON.stringify({ offsetMs: 500 }));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    await p.waitForFunction(() => E.getState().subtitle?.offset === 500);
  } finally {
    await close();
  }
});

test("音軌或字幕來源在請求期間改變，即使尚未 tick 也不套用舊字幕", async () => {
  for (const change of ["audio", "source"]) {
    const { p, close } = await setup({ fetchDelay: 50 });
    try {
      await p.evaluate((change) => {
        E.adjustOffset(100);
        if (change === "audio") F.audio = { language: "en-US", role: "dub" };
        else F.ext.videoUrl = new URL("https://vod.crunchyrollcdn.com/new-clean.mpd");
      }, change);
      await p.waitForTimeout(500);
      const changes = await p.evaluate(() => F.sourceChanges);
      if (change === "audio") assert.equal(changes.length, 0);
      else assert.ok(changes.every((path) => path === "/new-clean.mpd"));
    } finally {
      await close();
    }
  }
});

test("短暫失去快照或同集重建播放器，不重設換集間隔與三次上限", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: false, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.media.currentTime = 99.8;
      F.media.paused = false;
      E.tick();
      for (let i = 0; i < 5; i++) {
        F.snapshotMissing = true;
        E.tick();
        F.snapshotMissing = false;
        E.tick();
      }
    });
    assert.equal(await p.evaluate(() => F.next), 1);
    await p.evaluate(() => {
      for (const t of [4000, 8000, 12000, 16000]) {
        F.clock = t;
        F.snapshotMissing = true;
        E.tick();
        F.snapshotMissing = false;
        E.tick();
      }
    });
    assert.equal(await p.evaluate(() => F.next), 3);
    await p.evaluate(() => {
      const v = document.querySelector("video");
      v.replaceWith(v.cloneNode());
      F.decorateVideo();
      F.engine._activeVideoModel = { ...F.model };
      F.clock = 20000;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 3);
  } finally {
    await close();
  }
});

test("官方跳片尾 seek 卡住，但註記目標是結尾時，兩秒後救回換集", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: true, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.skipStalls = true;
      F.media.currentTime = 92;
      F.media.seeking = true;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 0);
    await p.evaluate(() => {
      F.clock = 2000;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 1);
  } finally {
    await close();
  }
});

test("片尾註記後還有彩蛋，seek 卡住也不以結尾救回條件跳過彩蛋", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: true, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.annotations[1].end = 95;
      F.skipStalls = true;
      F.media.currentTime = 92;
      F.media.seeking = true;
      E.tick();
      F.clock = 3000;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 0);
  } finally {
    await close();
  }
});

test("正常播放後停在結尾但 ended 未送出，補查仍能換集", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: false, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.media.currentTime = 97;
      F.media.paused = false;
      E.tick();
      F.clock = 1000;
      F.media.currentTime = 99.85;
      F.media.paused = true;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 1);
  } finally {
    await close();
  }
});

test("使用者親自按暫停，即使近期播放且靠近結尾也不換集", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: false, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.media.currentTime = 97;
      F.media.paused = false;
      E.tick();
    });
    await p.locator('[data-testid="play-pause-button"]').click();
    await p.evaluate(() => {
      F.clock = 1000;
      F.media.currentTime = 99.85;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 0);
  } finally {
    await close();
  }
});

test("按住暫停按鈕跨過補查週期再放開，仍保留手動暫停意圖", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: false, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.media.currentTime = 97;
      F.media.paused = false;
      E.tick();
    });
    const box = await p.locator('[data-testid="play-pause-button"]').boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.waitForTimeout(400);
    await p.mouse.up();
    await p.evaluate(() => {
      F.clock = 1000;
      F.media.currentTime = 99.85;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.media.paused), true);
    assert.equal(await p.evaluate(() => F.next), 0);
  } finally {
    await close();
  }
});

test("正式 bootstrap 的 bfcache 模擬生命週期不累積選單，離頁確實釋放", async () => {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  try {
    await p.route("https://www.crunchyroll.com/**", (r) => r.fulfill({ contentType: "text/html", body: fixture() }));
    await p.goto("https://www.crunchyroll.com/watch/TEST1/test");
    await p.addScriptTag({
      content: `window.unsafeWindow=window;
      window.GM_getValue=TEST_GM.get;window.GM_setValue=TEST_GM.set;
      window.GM_registerMenuCommand=TEST_GM.register;window.GM_unregisterMenuCommand=TEST_GM.unregister;
      window.GM_openInTab=TEST_GM.open;`,
    });
    await p.addScriptTag({ content: source() });
    assert.equal(await p.evaluate(() => F.menus.size), 8);
    await p.evaluate(() => {
      for (let i = 0; i < 3; i++) {
        window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      }
    });
    assert.equal(await p.evaluate(() => F.menus.size), 8);
    assert.equal(await p.evaluate(() => document.documentElement.getAttribute("data-crunchyroll-enhancer")), "1");
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
    assert.equal(await p.evaluate(() => F.menus.size), 0);
    assert.equal(await p.evaluate(() => document.documentElement.hasAttribute("data-crunchyroll-enhancer")), false);
  } finally {
    await ctx.close();
  }
});

test("非近期播放的暫停不觸發救援換集", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: false, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.media.currentTime = 97;
      F.media.paused = false;
      E.tick();
      F.clock = 6000;
      F.media.currentTime = 99.85;
      F.media.paused = true;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 0);
  } finally {
    await close();
  }
});

test("跳片尾後倒退到片尾之前，取消原本的結尾 seek 救援", async () => {
  const { p, close } = await setup({ gm: { skipIntro: false, skipCredits: true, autoNext: true } });
  try {
    await p.evaluate(() => {
      F.skipStalls = true;
      F.media.currentTime = 92;
      F.media.seeking = true;
      E.tick();
      F.media.currentTime = 80;
      F.clock = 3000;
      E.tick();
    });
    assert.equal(await p.evaluate(() => F.next), 0);
  } finally {
    await close();
  }
});

test("localStorage 拒絕寫入時不變更校正，不干擾影片", async () => {
  const { p, close } = await setup();
  try {
    await p.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new Error("拒絕");
      };
      E.adjustOffset(100);
    });
    assert.equal(await p.evaluate(() => E.getState().subtitle.offset), 0);
    assert.equal(await p.evaluate(() => F.sourceChanges.length), 0);
    assert.match(await p.locator("#crunchyroll-enhancer-toast").innerText(), /儲存失敗/);
  } finally {
    await close();
  }
});
