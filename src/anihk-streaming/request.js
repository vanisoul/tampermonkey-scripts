import { safeUrl, SOURCE_HOSTS } from "./config.js";

export function createRequester(
  gmRequest = GM_xmlhttpRequest,
  { timeout = 15000, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {},
) {
  let active = 0;
  const queue = [];
  const drain = () => {
    while (active < 3 && queue.length) queue.shift()();
  };
  const once = (url) =>
    new Promise((resolve, reject) => {
      queue.push(() => {
        active++;
        let handle;
        let finished = false;
        const finish = (error, result) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          active--;
          drain();
          if (error) reject(error);
          else resolve(result);
        };
        const timer = setTimeout(() => {
          finish(new Error("請求逾時"));
          handle?.abort();
        }, timeout);
        try {
          handle = gmRequest({
            method: "GET",
            url,
            anonymous: true,
            timeout,
            onload(response) {
              if (!safeUrl(response.finalUrl || url, SOURCE_HOSTS)) return finish(new Error("來源轉址至未允許的網域"));
              if (response.status >= 200 && response.status < 300) finish(null, response.responseText);
              else {
                const error = new Error(`HTTP ${response.status}`);
                error.status = response.status;
                error.headers = response.responseHeaders;
                finish(error);
              }
            },
            onerror: () => finish(new Error("網路連線失敗")),
            ontimeout: () => finish(new Error("請求逾時")),
            onabort: () => finish(new Error("請求已取消")),
          });
        } catch (error) {
          finish(error);
        }
      });
      drain();
    });
  return async (url) => {
    if (!safeUrl(url, SOURCE_HOSTS)) throw new Error("不允許的來源網址");
    for (let attempt = 0; ; attempt++) {
      try {
        return await once(url);
      } catch (error) {
        const retryable = !error.status || error.status === 429 || error.status >= 500;
        if (!retryable || attempt >= 2) throw error;
        const retry = error.headers?.match(/^retry-after:\s*(.+)$/im)?.[1]?.trim();
        const delay = retry
          ? /^\d+$/.test(retry)
            ? Number(retry) * 1000
            : Date.parse(retry) - Date.now()
          : 1000 * 2 ** attempt;
        // Long cooldowns need human action instead of a background timer.
        if (!Number.isFinite(delay) || delay > 60000) throw error;
        await wait(Math.max(1000, delay));
      }
    }
  };
}
