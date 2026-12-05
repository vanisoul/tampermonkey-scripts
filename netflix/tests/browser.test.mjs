import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchBrowser, openFake, SETTINGS_KEY } from "./fake-netflix.mjs";

// 瀏覽器測試：本機 Chromium＋page.route 假頁面＋GM 替身＋Playwright 假時鐘。
// 不連線 Netflix，也不等同 Tampermonkey 實機安裝與登入實測（見 SPEC §10.3）。
let browser;
before(async () => {
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
});

const ALL_ON = { skipEnabled: true, autoNextEnabled: true, speedEnabled: true };

async function withFake(options, run) {
  const fake = await openFake(browser, options);
  try {
    await run(fake);
    assert.deepEqual(fake.errors, [], "頁面不得出現未處理例外");
    assert.equal(await fake.eval(() => T.currentTimeWrites + T.seekCalls), 0, "不得寫 currentTime 或 seek");
  } finally {
    await fake.page.close();
  }
}

/** 先換 URL、後換 video 的完整換集。 */
async function switchEpisode(fake, movieId) {
  await fake.eval((id) => T.navigate(id), String(movieId));
  await fake.tick(50);
  await fake.eval((id) => T.episode(id), String(movieId));
  await fake.tick(100);
}

test("A6 非 /watch/ 頁不改速不點擊；/watch/ 頁兩個可見非主影片時不用 fallback #4", async () => {
  await withFake({ path: "/browse", settings: { ...ALL_ON, defaultSpeed: 2 } }, async (fake) => {
    await fake.eval(() => {
      for (const uia of [
        "player-skip-intro",
        "player-skip-recap",
        "player-skip-preplay",
        "next-episode-seamless-button-draining",
        "next-episode-seamless-button",
      ]) {
        T.button(uia);
      }
      T.fire("playing");
      T.fire("loadedmetadata");
    });
    await fake.tick(1000);
    assert.equal(await fake.rate(), 1);
    assert.deepEqual(await fake.eval(() => T.clicks), []);
    assert.deepEqual(await fake.eval(() => T.rateCalls()), []);
    assert.deepEqual(await fake.eval(() => T.toasts), []);
  });

  const bare = ({ count, extra }) => {
    for (let index = 0; index < count; index += 1) T.makeVideo(document.getElementById("layout"));
    if (extra === "preview") {
      const wrap = document.createElement("div");
      wrap.className = "preview-video";
      document.getElementById("layout").appendChild(wrap);
      T.makeVideo(wrap);
    }
  };
  await withFake({ build: "none", before: bare, beforeArg: { count: 2 } }, async (fake) => {
    await fake.tick(500);
    const rates = await fake.eval(() => [...document.querySelectorAll("video")].map((video) => video.playbackRate));
    assert.deepEqual(rates, [1, 1]);
    assert.deepEqual(await fake.eval(() => T.toasts), []);
  });
  // 對照：唯一可見影片（預覽影片不算）時才使用 fallback #4。
  await withFake({ build: "none", before: bare, beforeArg: { count: 1, extra: "preview" } }, async (fake) => {
    await fake.tick(500);
    const rates = await fake.eval(() => [...document.querySelectorAll("video")].map((video) => video.playbackRate));
    assert.deepEqual(rates, [1.5, 1]);
  });
});

test("A7 /watch/1 套用 1.5x，依 movie id 挑 session，套用期間連續事件只呼叫一次 API", async () => {
  await withFake({ sessions: ["2"] }, async (fake) => {
    assert.equal(await fake.rate(), 1.5);
    assert.deepEqual(await fake.eval(() => T.rateCalls("1")), [1.5]);
    assert.deepEqual(await fake.eval(() => T.rateCalls("2")), [], "預載的另一個 session 不被呼叫");
    assert.deepEqual(await fake.eval(() => T.speedToasts()), ["播放速度 1.5x"]);
  });
  // readyState 0 載入，之後連續 loadedmetadata、playing、loadedmetadata。
  await withFake({ sessions: ["2"], before: () => T.video().setReady(0) }, async (fake) => {
    await fake.tick(200);
    assert.equal(await fake.rate(), 1);
    assert.deepEqual(await fake.eval(() => T.rateCalls()), []);
    await fake.eval(() => {
      T.video().setReady(1);
      T.fire("loadedmetadata");
      T.fire("playing");
      T.fire("loadedmetadata");
    });
    await fake.tick(500);
    assert.equal(await fake.rate(), 1.5);
    assert.deepEqual(await fake.eval(() => T.rateCalls()), [1.5]);
  });
  // API 不生效時套用進行中（250 ms 等待）：事件不另起流程。
  await withFake(
    {
      before: () => {
        T.video().setReady(0);
        T.mode.noop = true;
      },
    },
    async (fake) => {
      await fake.eval(() => {
        T.video().setReady(1);
        T.fire("loadedmetadata");
        T.fire("playing");
        T.fire("loadedmetadata");
        T.fire("playing");
      });
      await fake.tick(100);
      assert.deepEqual(await fake.eval(() => T.rateCalls()), [1.5]);
      assert.equal(await fake.rate(), 1);
      await fake.tick(300);
      assert.equal(await fake.rate(), 1.5);
      assert.deepEqual(await fake.eval(() => T.rateCalls()), [1.5]);
      assert.deepEqual(await fake.eval(() => T.speedToasts()), ["播放速度 1.5x"]);
    },
  );
});

test("A8 >2x：API 先設 2 再直接寫目標；晚到的 2 在 250 ms 補寫；補寫後再被改回走退避", async () => {
  for (const speed of [3, 5]) {
    await withFake({ settings: { defaultSpeed: speed } }, async (fake) => {
      assert.deepEqual(await fake.eval(() => T.rateCalls("1")), [2]);
      await fake.tick(2000);
      assert.equal(await fake.rate(), speed);
      assert.deepEqual(await fake.eval(() => T.rateCalls()), [2], "中間值 2 不被判為改回");
      assert.equal(await fake.eval(() => T.session(1).internal), 2);
      assert.deepEqual(await fake.eval(() => T.speedToasts()), [`播放速度 ${speed}x`]);
    });
  }
  await withFake(
    {
      settings: { defaultSpeed: 3 },
      before: () => {
        T.mode.lateMs = 100;
      },
      inject: false,
    },
    async (fake) => {
      await fake.inject();
      await fake.tick(100);
      assert.equal(await fake.rate(), 2, "假 Cadmium 在 100 ms 晚一步寫回 2");
      await fake.tick(150);
      assert.equal(await fake.rate(), 3, "250 ms 檢查後補寫回 3");
      await fake.eval(() => {
        T.mode.lateMs = 0;
      });
      await fake.tick(450);
      // 補寫後約 500 ms：假 Cadmium 再改回 2 → 播放器改回 → 200 ms 退避重套。
      await fake.eval(() => {
        T.video().playbackRate = 2;
      });
      await fake.tick(100);
      assert.equal(await fake.rate(), 2);
      await fake.tick(500);
      assert.equal(await fake.rate(), 3);
      assert.deepEqual(await fake.eval(() => T.rateCalls()), [2, 2]);
      assert.deepEqual(await fake.eval(() => T.speedToasts()), ["播放速度 3x"]);
    },
  );
});

test("A9 API 拋錯、找不到相符 session、兩次檢查都未生效時改直接寫元素", async () => {
  await withFake(
    {
      before: () => {
        T.mode.throwError = true;
      },
    },
    async (fake) => {
      assert.equal(await fake.rate(), 1.5);
      assert.deepEqual(await fake.eval(() => T.rateCalls()), [1.5]);
    },
  );
  await withFake(
    {
      build: "none",
      before: () => {
        T.buildPlayer();
        T.makeVideo();
        T.addSession("999");
      },
    },
    async (fake) => {
      assert.equal(await fake.rate(), 1.5);
      assert.deepEqual(await fake.eval(() => T.rateCalls()), []);
    },
  );
  await withFake(
    {
      before: () => {
        T.mode.noop = true;
      },
      inject: false,
    },
    async (fake) => {
      await fake.inject();
      assert.equal(await fake.rate(), 1);
      await fake.tick(250);
      assert.equal(await fake.rate(), 1.5);
      assert.deepEqual(await fake.eval(() => T.rateCalls()), [1.5]);
      assert.deepEqual(await fake.eval(() => T.speedToasts()), ["播放速度 1.5x"]);
    },
  );
  await withFake(
    {
      settings: { defaultSpeed: 3 },
      before: () => {
        T.mode.throwError = true;
      },
    },
    async (fake) => {
      await fake.tick(300);
      assert.equal(await fake.rate(), 3);
    },
  );
});

test("A10(a) 先換 URL、後換 video：舊影片過渡中不套用，新影片套用，速度吐司 1 則", async () => {
  await withFake({ sessions: ["2"] }, async (fake) => {
    await fake.tick(3500);
    await fake.eval(() => T.navigate(2));
    await fake.tick(100);
    await fake.eval(() => T.revert(1));
    await fake.tick(1000);
    assert.equal(await fake.rate(), 1, "過渡中不套用舊影片");
    await fake.eval(() => T.episode(2));
    await fake.tick(200);
    assert.equal(await fake.rate(), 1.5);
    assert.deepEqual(await fake.eval(() => T.rateCalls("2")), [1.5]);
    assert.deepEqual(await fake.eval(() => T.speedToasts()), ["播放速度 1.5x", "播放速度 1.5x"]);
  });
});

test("A10(b) 先換 video、後換 URL：新 id session 收到 API 同步，不計改回、不跳吐司", async () => {
  for (const [speed, expected] of [
    [1.5, 1.5],
    [3, 2],
  ]) {
    await withFake({ settings: { defaultSpeed: speed }, sessions: ["2"] }, async (fake) => {
      await fake.tick(3500);
      const oldVid = await fake.eval(() => T.video().dataset.vid);
      await fake.eval(() => {
        const old = T.video();
        T.episode(2);
        window.oldVideo = old;
      });
      await fake.tick(400);
      assert.equal(await fake.rate(), speed);
      assert.deepEqual(await fake.eval(() => T.rateCalls("2")), []);
      await fake.eval(() => T.navigate(2));
      await fake.tick(600);
      assert.deepEqual(await fake.eval(() => T.rateCalls("2")), [expected]);
      assert.equal(await fake.rate(), speed);
      // 已移除的舊影片被改回時不重套。
      await fake.eval(() => {
        window.oldVideo.playbackRate = 1;
      });
      await fake.tick(1000);
      assert.equal(await fake.eval(() => window.oldVideo.playbackRate), 1);
      await fake.tick(5000);
      assert.deepEqual(await fake.eval(() => T.rateCalls("2")), [expected], "不計入改回、不重複同步");
      assert.equal(await fake.rate(), speed);
      assert.deepEqual(await fake.eval(() => T.speedToasts()), [`播放速度 ${speed}x`, `播放速度 ${speed}x`]);
      const oldWrites = await fake.eval(
        ({ vid, rate }) =>
          T.rateLog.filter((item) => item.video === vid && item.rate === rate && item.at > Date.now() - 6500),
        { vid: oldVid, rate: speed },
      );
      assert.deepEqual(oldWrites, [], "舊影片在換集後不被套用");
    });
  }
});

test("A10(c) 只換 URL 3 秒未換 video：過渡中不點下一集，逾時後同 video 新情境套用並保留已點下一集", async () => {
  // c1：過渡期間不點下一集；3 秒後在原 video 建立新情境並套用，速度吐司 1 則。
  await withFake({}, async (fake) => {
    await fake.tick(3500);
    await fake.eval(() => T.navigate(2));
    await fake.tick(100);
    await fake.eval(() => {
      T.revert(1);
      T.button("next-episode-seamless-button-draining");
    });
    await fake.tick(2500);
    assert.equal(await fake.eval(() => T.clickCount("next-episode-seamless-button-draining")), 0);
    assert.equal(await fake.rate(), 1);
    await fake.tick(600);
    assert.equal(await fake.rate(), 1.5);
    assert.deepEqual(await fake.eval(() => T.speedToasts()), ["播放速度 1.5x", "播放速度 1.5x"]);
  });
  // c2：原情境已點過下一集，逾時後新情境（同 video）不再點。
  await withFake({}, async (fake) => {
    await fake.tick(3500);
    await fake.eval(() => T.button("next-episode-seamless-button-draining"));
    await fake.tick(100);
    assert.equal(await fake.eval(() => T.clickCount("next-episode-seamless-button-draining")), 1);
    await fake.tick(4500);
    await fake.eval(() => T.navigate(2));
    await fake.tick(100);
    await fake.eval(() => T.button("next-episode-seamless-button"));
    await fake.tick(8000);
    assert.equal(await fake.eval(() => T.clicks.length), 1);
  });
});

test("A10(d) 舊 video 已移除或 readyState 為 0 時，ratechange 不重套", async () => {
  await withFake({ sessions: ["2"] }, async (fake) => {
    await fake.tick(1500);
    await fake.eval(() => {
      T.video().setReady(0);
      T.revert(1);
    });
    await fake.tick(5000);
    assert.equal(await fake.rate(), 1);
    await fake.eval(() => T.video().setReady(4));
    await switchEpisode(fake, 2);
    assert.equal(await fake.rate(), 1.5);
    await fake.eval(() => {
      const removed = T.videos.get("1");
      removed.playbackRate = 1;
      T.fire("ratechange", removed);
      T.fire("playing", removed);
    });
    await fake.tick(3000);
    assert.equal(await fake.eval(() => T.videos.get("1").playbackRate), 1);
  });
});

test("A10(e) 同一 video、同一 watch id emptied 後保留手動改速；之後換 URL 不帶入手動（§12.3）", async () => {
  await withFake({ sessions: ["2"] }, async (fake) => {
    await fake.tick(1500);
    await fake.page.click('[data-uia="playback-speed-item"][data-rate="1"]');
    await fake.tick(500);
    assert.equal(await fake.rate(), 1);
    await fake.eval(() => T.fire("emptied"));
    await fake.tick(100);
    await fake.eval(() => {
      T.fire("loadedmetadata");
      T.fire("playing");
    });
    await fake.tick(3000);
    assert.equal(await fake.rate(), 1, "emptied 後同一集仍尊重手動");
    // 同一元素先 emptied、3 秒內換 URL：手動標記不得帶進新一集。
    await fake.eval(() => T.fire("emptied"));
    await fake.tick(100);
    await fake.eval(() => T.navigate(2));
    await fake.tick(500);
    assert.equal(await fake.rate(), 1.5);
  });
});

test("A11 原生速度選項 trusted 點擊為手動改速，本集不改回、換集恢復；點容器不算", async () => {
  await withFake({ sessions: ["2"] }, async (fake) => {
    await fake.tick(1500);
    await fake.page.click('[data-uia="playback-speed-item"][data-rate="1"]');
    await fake.tick(100);
    assert.equal(await fake.rate(), 1);
    await fake.eval(() => {
      T.fire("playing");
      T.fire("loadedmetadata");
    });
    await fake.tick(5000);
    assert.equal(await fake.rate(), 1);
    assert.deepEqual(await fake.eval(() => T.rateCalls("1")), [1.5]);
    await switchEpisode(fake, 2);
    assert.equal(await fake.rate(), 1.5);
  });
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    await fake.page.click('[data-uia="playback-speed"]', { position: { x: 3, y: 3 } });
    await fake.eval(() => T.revert(1));
    await fake.tick(1000);
    assert.equal(await fake.rate(), 1.5, "點選單容器其他位置不算手動意圖");
  });
});

test("A12(a) 連續改回依 200/400/800/1600/3200 ms 退避，第 6 次放棄並只提示一次", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    for (const expected of [200, 400, 800, 1600, 3200]) {
      await fake.eval(() => T.revert(1));
      let elapsed = 0;
      while ((await fake.rate()) !== 1.5 && elapsed < 5000) {
        await fake.tick(25);
        elapsed += 25;
      }
      assert.ok(Math.abs(elapsed - expected) <= 50, `預期約 ${expected} ms，實際 ${elapsed} ms`);
    }
    await fake.eval(() => T.revert(1));
    await fake.tick(8000);
    assert.equal(await fake.rate(), 1);
    await fake.eval(() => T.revert(1.25));
    await fake.tick(8000);
    assert.equal(await fake.rate(), 1.25);
    assert.deepEqual(await fake.eval(() => T.toastTexts().filter((text) => text === "速度持續被改回，本集停止調整")), [
      "速度持續被改回，本集停止調整",
    ]);
    assert.equal((await fake.eval(() => T.rateCalls())).length, 6);
  });
});

test("A12(b) 每 11 秒改回一次共 10 次：每次重套、不放棄", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    for (let index = 0; index < 10; index += 1) {
      await fake.eval(() => T.revert(1));
      await fake.tick(400, 50);
      assert.equal(await fake.rate(), 1.5, `第 ${index + 1} 次改回後重套`);
      await fake.tick(10600, 200);
    }
    assert.deepEqual(await fake.eval(() => T.toastTexts().filter((text) => text.startsWith("速度持續"))), []);
    assert.equal((await fake.eval(() => T.rateCalls())).length, 11);
  });
});

test("A12(c) 每次重套後 2 秒改回：計數累加，第 6 次放棄並提示一次", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    for (let index = 0; index < 5; index += 1) {
      await fake.eval(() => T.revert(1));
      let elapsed = 0;
      while ((await fake.rate()) !== 1.5 && elapsed < 5000) {
        await fake.tick(50);
        elapsed += 50;
      }
      assert.equal(await fake.rate(), 1.5);
      await fake.tick(2000, 100);
    }
    await fake.eval(() => T.revert(1));
    await fake.tick(8000, 100);
    assert.equal(await fake.rate(), 1);
    assert.deepEqual(await fake.eval(() => T.toastTexts().filter((text) => text.startsWith("速度持續"))), [
      "速度持續被改回，本集停止調整",
    ]);
  });
});

test("A13 關閉速度控制恢復 1x 且換集不改速；重新開啟直接套用預設值、不先寫 1x", async () => {
  await withFake({ sessions: ["2", "3"] }, async (fake) => {
    await fake.tick(1500);
    await fake.eval(() => T.menu(2));
    await fake.tick(100);
    assert.equal(await fake.rate(), 1);
    assert.equal(await fake.eval(() => T.toastTexts().at(-1)), "播放速度控制：關（已恢復 1x）");
    await switchEpisode(fake, 2);
    await fake.eval(() => {
      T.fire("playing");
      T.video().playbackRate = 1.25;
    });
    await fake.tick(2000);
    assert.equal(await fake.rate(), 1.25);
    assert.deepEqual(await fake.eval(() => T.rateCalls("2")), []);
    await fake.eval(() => {
      T.video().playbackRate = 1;
    });
    await fake.tick(100);
    const from = await fake.eval(() => T.rateLog.length);
    await fake.eval(() => T.menu(2));
    await fake.tick(500);
    assert.equal(await fake.rate(), 1.5);
    assert.deepEqual(await fake.eval((n) => T.rateLog.slice(n).map((item) => item.rate), from), [1.5]);
    assert.equal(await fake.eval(() => T.toastTexts().at(-1)), "播放速度控制：開");
    assert.deepEqual(await fake.eval(() => T.speedToasts()), ["播放速度 1.5x"]);
  });
  await withFake({ settings: { defaultSpeed: 1.5 }, path: "/browse", build: "none" }, async (fake) => {
    await fake.eval(() => T.menu(2));
    assert.equal(await fake.eval(() => T.toastTexts().at(-1)), "播放速度控制：關");
  });
});

test("A14 選單「播放速度」前進一段並立即套用（即使曾手動改速），只顯示選單吐司；關閉中只存設定", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    await fake.page.click('[data-uia="playback-speed-item"][data-rate="1"]');
    await fake.tick(500);
    assert.equal(await fake.rate(), 1);
    const from = await fake.eval(() => T.toasts.length);
    await fake.eval(() => T.menu(3));
    await fake.tick(500);
    assert.equal(await fake.rate(), 1.75);
    assert.deepEqual(await fake.eval((n) => T.toastTexts().slice(n), from), ["預設播放速度：1.75x"]);
    assert.equal(await fake.eval(() => T.labels()[3]), "播放速度：1.75x");
    await fake.eval(() => T.menu(2));
    await fake.tick(500);
    assert.equal(await fake.rate(), 1);
    await fake.eval(() => T.menu(3));
    await fake.tick(500);
    assert.equal(await fake.rate(), 1);
    assert.equal(await fake.eval(() => T.toastTexts().at(-1)), "預設播放速度：2x（速度控制關閉中）");
    assert.deepEqual(await fake.eval((key) => T.store[key], SETTINGS_KEY), {
      skipEnabled: true,
      autoNextEnabled: true,
      speedEnabled: false,
      defaultSpeed: 2,
    });
  });
});

test("A15、A33 一般流程中不寫 currentTime／不 seek，主控台沒有 log/info/debug", async () => {
  await withFake({ sessions: ["2"] }, async (fake) => {
    await fake.eval(() => T.button("player-skip-intro"));
    await fake.tick(3500);
    await fake.eval(() => T.button("next-episode-seamless-button-draining"));
    await fake.tick(100);
    await switchEpisode(fake, 2);
    await fake.eval(() => T.revert(1));
    await fake.tick(1000);
    for (const index of [0, 1, 3, 2, 2]) await fake.eval((i) => T.menu(i), index);
    await fake.tick(3000);
    assert.equal(await fake.eval(() => T.currentTimeWrites), 0);
    assert.equal(await fake.eval(() => T.seekCalls), 0);
    assert.ok((await fake.eval(() => T.clicks.length)) === 2);
    assert.deepEqual(
      fake.consoleMessages.filter((message) => ["log", "info", "debug"].includes(message.type)),
      [],
    );
    assert.deepEqual(fake.consoleMessages, []);
  });
});

test("A16 跳過簡介／前情提要／預告各點一次並提示；重複渲染不重點；display 變可見經 timeupdate 補掃；aria-hidden 與關閉時不點", async () => {
  await withFake({}, async (fake) => {
    await fake.eval(() => T.button("player-skip-intro"));
    await fake.tick(100);
    for (let index = 0; index < 20; index += 1) {
      await fake.eval(() => document.getElementById("controls").appendChild(document.createElement("span")));
      await fake.tick(150);
    }
    assert.equal(await fake.eval(() => T.clickCount("player-skip-intro")), 1);
    await fake.eval(() => T.button("player-skip-recap"));
    await fake.tick(100);
    await fake.eval(() => T.button("player-skip-preplay"));
    await fake.tick(100);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-recap")), 1);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-preplay")), 1);
    assert.deepEqual(await fake.eval(() => T.toastTexts().filter((text) => text.startsWith("已跳過"))), [
      "已跳過簡介",
      "已跳過前情提要",
      "已跳過預告",
    ]);
    await fake.tick(2100);
    // display:none → 可見（只改 style，不觸發 attributeFilter）後由 timeupdate 補掃。
    await fake.eval(() => {
      for (const node of document.querySelectorAll('[data-uia^="player-skip"]')) node.remove();
      window.hiddenIntro = T.button("player-skip-intro", { style: "display:none" });
    });
    await fake.tick(200);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-intro")), 1);
    await fake.eval(() => {
      window.hiddenIntro.style.display = "";
    });
    await fake.tick(200);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-intro")), 1, "只改 style 不觸發掃描");
    await fake.eval(() => T.fire("timeupdate"));
    await fake.tick(50);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-intro")), 2);
    await fake.eval(() => T.button("player-skip-recap", { "aria-hidden": "true" }));
    await fake.tick(500);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-recap")), 1);
    await fake.eval(() => T.menu(0));
    await fake.eval(() => T.button("player-skip-preplay"));
    await fake.tick(500);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-preplay")), 1);
  });
  await withFake({ settings: { skipEnabled: false } }, async (fake) => {
    await fake.eval(() => T.button("player-skip-intro"));
    await fake.tick(500);
    assert.equal(await fake.eval(() => T.clicks.length), 0);
  });
});

test("A17 draining 出現即點；同情境不再點；點擊後立刻換 URL 不點（N3）；新情境 4 秒鎖後可再點", async () => {
  await withFake({ sessions: ["2", "3"] }, async (fake) => {
    await fake.tick(3500);
    await fake.eval(() => T.button("next-episode-seamless-button-draining"));
    await fake.tick(50);
    assert.equal(await fake.eval(() => T.clickCount("next-episode-seamless-button-draining")), 1);
    assert.equal(await fake.eval(() => T.toastTexts().at(-1)), "已前往下一集");
    await fake.tick(5000);
    await fake.eval(() => {
      document.querySelector('[data-uia="next-episode-seamless-button-draining"]').remove();
      T.button("next-episode-seamless-button");
    });
    await fake.tick(1000);
    assert.equal(await fake.eval(() => T.clicks.length), 1, "同情境不再點無後綴按鈕");
  });
  await withFake({ sessions: ["2"] }, async (fake) => {
    await fake.eval(() => T.button("next-episode-seamless-button-draining"));
    await fake.tick(50);
    assert.equal(await fake.eval(() => T.clicks.length), 1);
    // 點擊後立刻換 URL，舊 video 與按鈕仍在。
    await fake.eval(() => {
      T.navigate(2);
      T.button("next-episode-seamless-button");
    });
    await fake.tick(1000);
    assert.equal(await fake.eval(() => T.clicks.length), 1);
    // 1 秒後新情境出現，但 4 秒鎖未過仍不點。
    await fake.eval(() => {
      T.episode(2);
      for (const node of document.querySelectorAll("#controls button")) node.remove();
      T.button("next-episode-seamless-button-draining");
    });
    await fake.tick(2500);
    assert.equal(await fake.eval(() => T.clicks.length), 1, "N3：4 秒內不點");
    await fake.tick(800);
    await fake.eval(() => T.fire("timeupdate"));
    await fake.tick(50);
    assert.equal(await fake.eval(() => T.clicks.length), 2, "新情境鎖過後經 timeupdate 掃描點一次");
    assert.deepEqual(await fake.eval(() => T.toastTexts().filter((text) => text === "已前往下一集").length), 2);
  });
  await withFake({ settings: { autoNextEnabled: false } }, async (fake) => {
    await fake.eval(() => T.button("next-episode-seamless-button"));
    await fake.tick(500);
    assert.equal(await fake.eval(() => T.clicks.length), 0);
  });
});

test("A18 draining 與無後綴按鈕同時存在時一次掃描只點一顆", async () => {
  await withFake({}, async (fake) => {
    await fake.eval(() => {
      T.button("next-episode-seamless-button");
      T.button("next-episode-seamless-button-draining");
    });
    await fake.tick(6000);
    assert.deepEqual(await fake.eval(() => T.clicks.map((item) => item.uia)), [
      "next-episode-seamless-button-draining",
    ]);
  });
});

test("A19 吐司約 2 秒、在 shadow root、pointer-events none、不搶焦點、下方按鈕可點、最多 3 則", async () => {
  await withFake({ inject: false }, async (fake) => {
    await fake.eval(() => {
      const input = document.createElement("input");
      input.id = "focus-me";
      document.body.appendChild(input);
      input.focus();
      const under = document.createElement("button");
      under.id = "under";
      under.style.cssText = "position:fixed;right:30px;bottom:76px;width:120px;height:30px;z-index:1";
      under.addEventListener("click", () => T.clicks.push({ uia: "under", at: Date.now() }));
      document.body.appendChild(under);
    });
    await fake.inject();
    assert.deepEqual(await fake.eval(() => T.liveToasts()), ["播放速度 1.5x"]);
    const info = await fake.eval(() => {
      const host = document.querySelector("[data-netflix-enhancer-toast]");
      const toast = host.shadowRoot.querySelector(".toast");
      const list = host.shadowRoot.querySelector(".list");
      return {
        parent: host.parentNode === document.documentElement,
        hostPointer: getComputedStyle(host).pointerEvents,
        toastPointer: getComputedStyle(toast).pointerEvents,
        live: list.getAttribute("aria-live"),
        lightDomToasts: document.querySelectorAll(".toast").length,
        active: document.activeElement.id,
      };
    });
    assert.deepEqual(info, {
      parent: true,
      hostPointer: "none",
      toastPointer: "none",
      live: "polite",
      lightDomToasts: 0,
      active: "focus-me",
    });
    const box = await fake.page.locator("#under").boundingBox();
    await fake.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await fake.eval(() => T.clickCount("under")), 1, "吐司下方按鈕仍可點");
    await fake.eval(() => document.getElementById("focus-me").focus());
    await fake.tick(1900);
    assert.equal((await fake.eval(() => T.liveToasts())).length, 1);
    await fake.tick(200);
    assert.deepEqual(await fake.eval(() => T.liveToasts()), []);
    await fake.eval(() => T.button("player-skip-intro"));
    await fake.tick(50);
    await fake.eval(() => T.button("next-episode-seamless-button"));
    await fake.tick(50);
    await fake.eval(() => {
      T.menu(0);
      T.menu(1);
    });
    assert.deepEqual(await fake.eval(() => T.liveToasts()), [
      "已前往下一集",
      "跳過簡介／前情提要／預告：關",
      "自動下一集：關",
    ]);
    assert.equal(await fake.eval(() => document.activeElement.id), "focus-me");
  });
});

test("A20 選單 5 項順序；變更後取消全部並依序重建一次，未變更不重建", async () => {
  await withFake({ settings: {} }, async (fake) => {
    assert.deepEqual(await fake.eval(() => T.registrations), [
      "跳過簡介／前情提要／預告：開",
      "自動下一集：開",
      "播放速度控制：開",
      "播放速度：1x",
      "贊助",
    ]);
    await fake.eval(() => T.menu(1));
    assert.deepEqual(await fake.eval(() => T.unregistered), [1, 2, 3, 4, 5]);
    assert.deepEqual(await fake.eval(() => T.labels()), [
      "跳過簡介／前情提要／預告：開",
      "自動下一集：關",
      "播放速度控制：開",
      "播放速度：1x",
      "贊助",
    ]);
    await fake.eval((key) => T.remote(T.store[key]), SETTINGS_KEY);
    await fake.tick(100);
    assert.equal((await fake.eval(() => T.registrations)).length, 10);
  });
});

test("A21 其他分頁寫入（remote）：設定、選單與速度同步，不顯示吐司", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    const toastCount = await fake.eval(() => T.toasts.length);
    await fake.eval(() => T.remote({ skipEnabled: true, autoNextEnabled: true, speedEnabled: true, defaultSpeed: 2 }));
    await fake.tick(500);
    assert.equal(await fake.rate(), 2);
    assert.equal(await fake.eval(() => T.labels()[3]), "播放速度：2x");
    await fake.eval(() =>
      T.remote({ skipEnabled: false, autoNextEnabled: true, speedEnabled: false, defaultSpeed: 2 }),
    );
    await fake.tick(500);
    assert.equal(await fake.rate(), 1);
    await fake.eval(() => T.button("player-skip-intro"));
    await fake.tick(200);
    assert.equal(await fake.eval(() => T.clicks.length), 0);
    await fake.eval(() => T.remote({ skipEnabled: false, autoNextEnabled: true, speedEnabled: true, defaultSpeed: 2 }));
    await fake.tick(500);
    assert.equal(await fake.rate(), 2);
    assert.equal(await fake.eval(() => T.toasts.length), toastCount, "其他分頁同步不顯示吐司");
    // 本分頁寫入時以最新儲存值合併，不覆蓋其他分頁剛寫入的欄位。
    await fake.eval((key) => {
      T.store[key] = { ...T.store[key], autoNextEnabled: false };
    }, SETTINGS_KEY);
    await fake.eval(() => T.menu(0));
    assert.deepEqual(await fake.eval((key) => T.store[key], SETTINGS_KEY), {
      skipEnabled: true,
      autoNextEnabled: false,
      speedEnabled: true,
      defaultSpeed: 2,
    });
  });
});

test("A22 1000 次 DOM 變動在同一 frame 合併為 1 次掃描，沒有 setInterval", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(200);
    const before = await fake.eval(() => T.mainQueries);
    await fake.eval(async () => {
      const controls = document.getElementById("controls");
      for (let index = 0; index < 1000; index += 1) {
        controls.appendChild(document.createElement("i"));
        if (index % 10 === 0) await Promise.resolve();
      }
    });
    await fake.tick(16, 16);
    assert.equal((await fake.eval(() => T.mainQueries)) - before, 1);
    assert.equal(await fake.eval(() => T.setIntervalCalls), 0);
  });
});

test("A24 預設 3x 時以原生選單點 1x：Cadmium 內部 2→1 觸發 ratechange，本集維持 1x，換集恢復 3x", async () => {
  await withFake({ settings: { defaultSpeed: 3 }, sessions: ["2"] }, async (fake) => {
    await fake.tick(1500);
    assert.equal(await fake.eval(() => T.session(1).internal), 2);
    await fake.page.click('[data-uia="playback-speed-item"][data-rate="1"]');
    await fake.tick(100);
    assert.equal(await fake.eval(() => T.session(1).internal), 1);
    assert.equal(await fake.rate(), 1);
    await fake.tick(5000);
    assert.equal(await fake.rate(), 1);
    await switchEpisode(fake, 2);
    await fake.tick(300);
    assert.equal(await fake.rate(), 3);
  });
});

test("A25 watch-credits 與 interrupt-autoplay-continue 不點", async () => {
  await withFake({}, async (fake) => {
    await fake.eval(() => {
      T.button("watch-credits-seamless-button");
      T.button("interrupt-autoplay-continue");
    });
    await fake.tick(6000);
    assert.equal(await fake.eval(() => T.clicks.length), 0);
  });
});

test("A26 unsafeWindow own keys 不變；假 API 收到的參數都是 number", async () => {
  await withFake({ inject: false, sessions: ["2"] }, async (fake) => {
    const before = await fake.eval(() => Object.getOwnPropertyNames(window).sort());
    await fake.inject();
    await fake.tick(1500);
    await fake.eval(() => T.revert(1));
    await fake.tick(1000);
    await switchEpisode(fake, 2);
    await fake.eval(() => {
      T.menu(3);
      T.menu(3);
      T.menu(3);
      T.menu(2);
    });
    await fake.tick(1000);
    const afterKeys = await fake.eval(() => Object.getOwnPropertyNames(window).sort());
    assert.deepEqual(afterKeys, before);
    const calls = await fake.eval(() =>
      T.apiCalls.map((call) => ({ method: call.method, types: call.args.map((arg) => typeof arg) })),
    );
    assert.ok(calls.some((call) => call.method === "setPlaybackRate"));
    for (const call of calls) for (const type of call.types) assert.equal(type, "number", `${call.method} 參數型別`);
  });
});

test("A27 手動意圖監聽器不攔截：頁面 Space／Enter keydown 照常收到，defaultPrevented 為 false", async () => {
  await withFake({}, async (fake) => {
    await fake.eval(() => {
      window.keyLog = [];
      for (const target of [window, document]) {
        target.addEventListener("keydown", (event) => window.keyLog.push([event.key, event.defaultPrevented]));
      }
    });
    await fake.page.focus('[data-uia="playback-speed-item"][data-rate="1.25"]');
    await fake.page.keyboard.press("Space");
    await fake.page.keyboard.press("Enter");
    await fake.page.focus("body");
    await fake.page.keyboard.press("Space");
    assert.deepEqual(await fake.eval(() => window.keyLog), [
      [" ", false],
      [" ", false],
      ["Enter", false],
      ["Enter", false],
      [" ", false],
      [" ", false],
    ]);
  });
});

test("A28 SPA 切到 /browse 後，舊 video 的 ratechange/playing/loadedmetadata 不重套", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    await fake.eval(() => T.navigatePath("/browse"));
    await fake.eval(() => {
      T.revert(1);
      T.fire("playing");
      T.fire("loadedmetadata");
    });
    await fake.tick(5000);
    assert.equal(await fake.rate(), 1);
    assert.deepEqual(await fake.eval(() => T.rateCalls()), [1.5]);
  });
});

test("A29 3x 時關閉速度控制且 API setPlaybackRate(1) 不生效：250 ms 後直接寫回 1x", async () => {
  await withFake({ settings: { defaultSpeed: 3 } }, async (fake) => {
    await fake.tick(1500);
    await fake.eval(() => {
      T.mode.noop = true;
      T.menu(2);
    });
    assert.equal(await fake.rate(), 3);
    assert.deepEqual(await fake.eval(() => T.rateCalls()), [2, 1]);
    await fake.tick(200);
    assert.equal(await fake.rate(), 3);
    await fake.tick(100);
    assert.equal(await fake.rate(), 1);
    assert.equal(await fake.eval(() => T.toastTexts().at(-1)), "播放速度控制：關（已恢復 1x）");
  });
});

test("A30 document.hidden 時 DOM 變動經 setTimeout 路徑掃描並點擊跳過", async () => {
  await withFake(
    {
      inject: false,
      before: () => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        window.rafCalls = 0;
        window.requestAnimationFrame = () => {
          window.rafCalls += 1;
          return 0;
        };
      },
    },
    async (fake) => {
      await fake.inject();
      await fake.eval(() => T.button("player-skip-intro"));
      await fake.tick(10, 5);
      assert.equal(await fake.eval(() => T.clickCount("player-skip-intro")), 1);
      assert.equal(await fake.eval(() => window.rafCalls), 0);
      assert.equal(await fake.rate(), 1.5);
    },
  );
});

// 假頁面中 Chromium 不一定送出 fullscreenchange，因此以替換 document.fullscreenElement＋合成事件驗證監聽路徑（T316 M2）。
test("A31 全螢幕時吐司 host 移進 fullscreenElement，離開後移回 documentElement", async () => {
  await withFake({}, async (fake) => {
    await fake.eval(() => {
      window.fakeFullscreen = null;
      Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => window.fakeFullscreen });
    });
    const hostParent = () =>
      fake.eval(() => {
        const parent = document.querySelector("[data-netflix-enhancer-toast]").parentNode;
        return parent === document.documentElement ? "html" : parent.className;
      });
    assert.equal(await hostParent(), "html");
    const toastCount = await fake.eval(() => T.toasts.length);
    await fake.eval(() => {
      window.fakeFullscreen = document.querySelector(".watch-video");
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    assert.equal(await hostParent(), "watch-video", "進入全螢幕時由 fullscreenchange 移動 host");
    await fake.eval(() => {
      window.fakeFullscreen = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    assert.equal(await hostParent(), "html", "離開全螢幕時移回 documentElement");
    assert.equal(await fake.eval(() => T.toasts.length), toastCount, "移動 host 不依賴新吐司");
    // fullscreenElement 等於 documentElement 時不移動。
    await fake.eval(() => {
      window.fakeFullscreen = document.documentElement;
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    assert.equal(await hostParent(), "html");
    // 全螢幕中顯示新吐司也在 fullscreenElement 內。
    await fake.eval(() => {
      window.fakeFullscreen = document.querySelector(".watch-video");
      document.dispatchEvent(new Event("fullscreenchange"));
      T.menu(0);
    });
    assert.equal(await hostParent(), "watch-video");
    assert.deepEqual(await fake.eval(() => T.liveToasts().at(-1)), "跳過簡介／前情提要／預告：關");
  });
});

test("A32 對原生速度選項按 Enter（trusted keydown）也判定為手動改速", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    await fake.page.focus('[data-uia="playback-speed-item"][data-rate="1"]');
    await fake.page.keyboard.press("Enter");
    await fake.tick(100);
    assert.equal(await fake.rate(), 1);
    await fake.tick(5000);
    assert.equal(await fake.rate(), 1);
    assert.deepEqual(await fake.eval(() => T.rateCalls()), [1.5]);
  });
  // 對照：非選項元素上的 Enter 不算意圖。
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    await fake.page.focus("body");
    await fake.page.keyboard.press("Enter");
    await fake.eval(() => T.revert(1));
    await fake.tick(1000);
    assert.equal(await fake.rate(), 1.5);
  });
});

test("M1 套用後 250 ms 內 trusted 點原生速度選項：本集維持手動速度（>2x 與 ≤2x）", async () => {
  await withFake({ settings: { defaultSpeed: 3 }, sessions: ["2"] }, async (fake) => {
    assert.equal(await fake.rate(), 3);
    await fake.page.click('[data-uia="playback-speed-item"][data-rate="1"]');
    await fake.tick(100);
    assert.equal(await fake.rate(), 1);
    await fake.tick(5000);
    assert.equal(await fake.rate(), 1, ">2x 的 250 ms 檢查不得覆寫手動速度");
    assert.deepEqual(await fake.eval(() => T.rateCalls()), [2]);
    await switchEpisode(fake, 2);
    await fake.tick(300);
    assert.equal(await fake.rate(), 3, "換集恢復預設");
  });
  // ≤2x：API 不生效時套用在 250 ms 檢查等待中。
  await withFake(
    {
      before: () => {
        T.mode.noop = true;
      },
    },
    async (fake) => {
      assert.equal(await fake.rate(), 1);
      await fake.page.click('[data-uia="playback-speed-item"][data-rate="1.25"]');
      await fake.tick(100);
      assert.equal(await fake.rate(), 1.25);
      await fake.tick(5000);
      assert.equal(await fake.rate(), 1.25, "≤2x 的 250 ms 檢查不得覆寫手動速度");
      assert.deepEqual(await fake.eval(() => T.speedToasts()), []);
    },
  );
});

test("L6 同一跳過選擇器 2 秒冷卻：2 秒內重新渲染的新元素不點，2 秒後可點", async () => {
  await withFake({}, async (fake) => {
    await fake.eval(() => T.button("player-skip-intro"));
    await fake.tick(50);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-intro")), 1);
    await fake.eval(() => {
      document.querySelector('[data-uia="player-skip-intro"]').remove();
      T.button("player-skip-intro");
    });
    await fake.tick(1500);
    await fake.eval(() => T.fire("timeupdate"));
    await fake.tick(50);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-intro")), 1, "冷卻內重新渲染的新元素不點");
    await fake.tick(500);
    await fake.eval(() => T.fire("timeupdate"));
    await fake.tick(50);
    assert.equal(await fake.eval(() => T.clickCount("player-skip-intro")), 2, "冷卻後的新元素可點一次");
    assert.deepEqual(await fake.eval(() => T.toastTexts().filter((text) => text === "已跳過簡介").length), 2);
  });
});

async function measureRevertDelay(fake) {
  await fake.eval(() => T.revert(1));
  let elapsed = 0;
  while ((await fake.rate()) !== 1.5 && elapsed < 5000) {
    await fake.tick(25);
    elapsed += 25;
  }
  return elapsed;
}

test("L6 §12.1 退避延遲期間速度自行回到目標：從那一刻起 10 秒歸零", async () => {
  for (const [wait, expected] of [
    [10200, 200],
    [9000, 400],
  ]) {
    await withFake({}, async (fake) => {
      await fake.tick(1500);
      await fake.eval(() => T.revert(1));
      await fake.tick(50);
      // 退避（200 ms）尚未到期，播放器自行把速度改回 1.5。
      await fake.eval(() => {
        T.currentSession().internal = 1.5;
        T.video().playbackRate = 1.5;
      });
      await fake.tick(wait, 100);
      assert.deepEqual(await fake.eval(() => T.rateCalls()), [1.5], "自行回到目標，不需重套");
      const elapsed = await measureRevertDelay(fake);
      assert.ok(Math.abs(elapsed - expected) <= 50, `等待 ${wait} ms 後：預期約 ${expected} ms，實際 ${elapsed} ms`);
    });
  }
});

test("L1 歸零計時到期時速度不等於目標則不歸零，回到目標後重新計時", async () => {
  await withFake({}, async (fake) => {
    await fake.tick(1500);
    assert.ok(Math.abs((await measureRevertDelay(fake)) - 200) <= 50, "第 1 次改回 200 ms");
    // readyState 0 時被改成 1x：不可自動套用、不計改回，也不取消歸零計時；到期時速度不在目標 → 不歸零。
    await fake.tick(5000, 100);
    await fake.eval(() => {
      T.video().setReady(0);
      T.revert(1);
    });
    await fake.tick(6000, 100);
    await fake.eval(() => {
      T.video().setReady(4);
      T.fire("playing");
    });
    let elapsed = 0;
    while ((await fake.rate()) !== 1.5 && elapsed < 5000) {
      await fake.tick(25);
      elapsed += 25;
    }
    assert.ok(Math.abs(elapsed - 400) <= 50, `未歸零，第 2 次退避約 400 ms，實際 ${elapsed} ms`);
    // 回到目標後連續 10 秒未被改回 → 歸零，下次改回又是 200 ms。
    await fake.tick(10200, 100);
    assert.ok(Math.abs((await measureRevertDelay(fake)) - 200) <= 50, "回到目標 10 秒後歸零");
  });
});
