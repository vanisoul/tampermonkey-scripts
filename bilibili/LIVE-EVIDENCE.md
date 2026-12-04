# Bilibili 原生整合：公開頁實測證據

## 結論

先前輪次僅驗證 cosov host 替換與 Akamai 原完整 URL 各三筆 HTTP 206、16384 bytes 與 Content-Range，沒有驗證 MIME／BMFF，因此不能稱為完整媒體證明。新增獨立重跑如下，沒有將舊紀錄補勾當作通過。候選全未勾選、功能全關；此結果不是全球可用性或任意資源相容保證。aliov 三筆403，收到標頭即中止，不列短名單。

推薦 initialize 原呼叫返回後擷取，共用單一 hook；on 作低頻備援，fire 僅短期降級。三頁 initialize=1、on=9，fire 遠高於前兩者。initialize 進入時 player 未就緒，返回後就緒。保存 this、參數、回傳值與原例外；通知例外須獨立隔離。

## 審查後獨立 MIME／BMFF 重跑

本輪僅測 cosov 與 Akamai 兩候選，三公開影片各兩次，並行1、每次6秒、Range 16KiB，六次成功內容總計96KiB。body只保留最多16384 bytes；超額chunk不保存並立即abort。HTTP200、非206或錯誤Content-Range於標頭立即abort。TCP/TLS緩衝及頁面自身播放流量仍另外計算，不能把96KiB宣稱為整個瀏覽器流量上限。

成功須同時滿足206、精確Content-Range、16384 bytes、允許的MP4／ISO-segment MIME，以及從offset 0按BMFF size/header邊界解析出完整 ftyp/styp/moof/sidx 至少一種box。不搜尋任意body字串，不保存body或signed URL。本輪六筆全部通過；這是有限片段格式證明，仍非完整解碼／持續播放驗收。

審查後已補程式檢查：Content-Range 必須是 `bytes 0-16383/total`，且 total > 16383。離線 fixture 覆蓋合法、長度不足、起點錯誤與缺少標頭，可用 `node tests/bilibili-native/live-probe.mjs --self-test` 重跑。本次未重跑網路；上方六筆 total 為 53332971、17638966、13466217、78521103、2085023、12168299，皆大於 16383。

重跑：node tests/bilibili-native/live-probe.mjs > /tmp/bili-live-media-validated.json

```json
{
  "at": "2026-12-04T14:06:54.698Z",
  "browser": "153.0.8010.12",
  "range": "bytes=0-16383",
  "concurrency": 1,
  "timeoutMs": 6000,
  "videos": [
    {
      "id": "BV1xx411c7mD",
      "tests": [
        {
          "host": "upos-sz-mirrorcosov.bilivideo.com",
          "source": "host-substitution",
          "status": 206,
          "contentRange": "bytes 0-16383/53332971",
          "contentType": "video/mp4",
          "bytes": 16384,
          "boxes": [
            {
              "type": "ftyp",
              "size": 32,
              "complete": true
            },
            {
              "type": "free",
              "size": 77,
              "complete": true
            },
            {
              "type": "moov",
              "size": 879,
              "complete": true
            },
            {
              "type": "free",
              "size": 520,
              "complete": true
            },
            {
              "type": "sidx",
              "size": 4964,
              "complete": true
            },
            {
              "type": "moof",
              "size": 688,
              "complete": true
            },
            {
              "type": "mdat",
              "size": 70909,
              "complete": false
            }
          ],
          "mimeValid": true,
          "bmffValid": true,
          "validation": "range-mime-bmff-valid",
          "accepted": true,
          "totalMs": 103
        },
        {
          "host": "upos-hz-mirrorakam.akamaized.net",
          "source": "original-player-url",
          "status": 206,
          "contentRange": "bytes 0-16383/17638966",
          "contentType": "video/mp4",
          "bytes": 16384,
          "boxes": [
            {
              "type": "ftyp",
              "size": 36,
              "complete": true
            },
            {
              "type": "free",
              "size": 8,
              "complete": true
            },
            {
              "type": "free",
              "size": 74,
              "complete": true
            },
            {
              "type": "moov",
              "size": 815,
              "complete": true
            },
            {
              "type": "sidx",
              "size": 4976,
              "complete": true
            },
            {
              "type": "moof",
              "size": 1804,
              "complete": true
            },
            {
              "type": "mdat",
              "size": 41770,
              "complete": false
            }
          ],
          "mimeValid": true,
          "bmffValid": true,
          "validation": "range-mime-bmff-valid",
          "accepted": true,
          "totalMs": 227
        }
      ]
    },
    {
      "id": "BV1mK4y1C7Bz",
      "tests": [
        {
          "host": "upos-sz-mirrorcosov.bilivideo.com",
          "source": "host-substitution",
          "status": 206,
          "contentRange": "bytes 0-16383/13466217",
          "contentType": "video/mp4",
          "bytes": 16384,
          "boxes": [
            {
              "type": "ftyp",
              "size": 36,
              "complete": true
            },
            {
              "type": "free",
              "size": 8,
              "complete": true
            },
            {
              "type": "free",
              "size": 74,
              "complete": true
            },
            {
              "type": "moov",
              "size": 813,
              "complete": true
            },
            {
              "type": "sidx",
              "size": 3884,
              "complete": true
            },
            {
              "type": "moof",
              "size": 1956,
              "complete": true
            },
            {
              "type": "mdat",
              "size": 41641,
              "complete": false
            }
          ],
          "mimeValid": true,
          "bmffValid": true,
          "validation": "range-mime-bmff-valid",
          "accepted": true,
          "totalMs": 333
        },
        {
          "host": "upos-hz-mirrorakam.akamaized.net",
          "source": "original-player-url",
          "status": 206,
          "contentRange": "bytes 0-16383/78521103",
          "contentType": "video/mp4",
          "bytes": 16384,
          "boxes": [
            {
              "type": "ftyp",
              "size": 36,
              "complete": true
            },
            {
              "type": "free",
              "size": 8,
              "complete": true
            },
            {
              "type": "free",
              "size": 74,
              "complete": true
            },
            {
              "type": "moov",
              "size": 898,
              "complete": true
            },
            {
              "type": "sidx",
              "size": 3872,
              "complete": true
            },
            {
              "type": "moof",
              "size": 988,
              "complete": true
            },
            {
              "type": "mdat",
              "size": 148874,
              "complete": false
            }
          ],
          "mimeValid": true,
          "bmffValid": true,
          "validation": "range-mime-bmff-valid",
          "accepted": true,
          "totalMs": 160
        }
      ]
    },
    {
      "id": "BV1Q541167Qg",
      "tests": [
        {
          "host": "upos-sz-mirrorcosov.bilivideo.com",
          "source": "host-substitution",
          "status": 206,
          "contentRange": "bytes 0-16383/2085023",
          "contentType": "video/mp4",
          "bytes": 16384,
          "boxes": [
            {
              "type": "ftyp",
              "size": 36,
              "complete": true
            },
            {
              "type": "free",
              "size": 8,
              "complete": true
            },
            {
              "type": "free",
              "size": 74,
              "complete": true
            },
            {
              "type": "moov",
              "size": 813,
              "complete": true
            },
            {
              "type": "sidx",
              "size": 632,
              "complete": true
            },
            {
              "type": "moof",
              "size": 1804,
              "complete": true
            },
            {
              "type": "mdat",
              "size": 41797,
              "complete": false
            }
          ],
          "mimeValid": true,
          "bmffValid": true,
          "validation": "range-mime-bmff-valid",
          "accepted": true,
          "totalMs": 249
        },
        {
          "host": "upos-hz-mirrorakam.akamaized.net",
          "source": "original-player-url",
          "status": 206,
          "contentRange": "bytes 0-16383/12168299",
          "contentType": "video/mp4",
          "bytes": 16384,
          "boxes": [
            {
              "type": "ftyp",
              "size": 36,
              "complete": true
            },
            {
              "type": "free",
              "size": 8,
              "complete": true
            },
            {
              "type": "free",
              "size": 74,
              "complete": true
            },
            {
              "type": "moov",
              "size": 881,
              "complete": true
            },
            {
              "type": "sidx",
              "size": 632,
              "complete": true
            },
            {
              "type": "moof",
              "size": 1888,
              "complete": true
            },
            {
              "type": "mdat",
              "size": 125658,
              "complete": false
            }
          ],
          "mimeValid": true,
          "bmffValid": true,
          "validation": "range-mime-bmff-valid",
          "accepted": true,
          "totalMs": 158
        }
      ]
    }
  ]
}
```

## getter 與回復

三頁 getStableBufferTime／getBufferTimeAtTopQuality／getBufferTimeAtTopQualityLongForm 都為20秒；getQualityFor(video)=0；getAutoSwitchQualityFor(video)=false。getBufferToKeep／getBufferAheadToKeep／getBufferPruningInterval 均不存在，因此不修改後向、ahead、pruning。30秒後向僅在將來有 getter 可快照時套用；本次未宣稱改動或驗證 setter 效果。

## 重跑與流量邊界

執行：

	node tests/bilibili-native/live-probe.mjs > /tmp/bili-live-redacted.json

目前預設三頁依序執行、每頁兩候選探測、並行1、每次6秒，Range bytes=0-16383。每次成功最多保留16KiB，三頁六次最多96KiB有效探測內容；403／200或錯誤 Content-Range 在標頭立即 destroy，不等待影片 body。串流若超出上限在第一個超額 chunk 立即中止（底層接收與TLS緩衝仍可能多出一個chunk，非嚴格網卡位元組上限）。頁面本身播放器8秒播放流量不包含在96KiB探測預算內，可能高於探測量；不應宣稱整個瀏覽器總流量只有96KiB。只存主機、公開BV識別、量測與header，signed URL僅在記憶體；無Cookie、APIKey或登入資料，HTTPS不跟隨重新導向。

第一輪Node預設UA探測403，加入一般Chromium UA後成功，與來源提及UA限制一致，但不能據此證明唯一原因。第三片最初只有Akamai來源，因此cosov未測而非失敗；最後一次有界重測使用原Akamai URL換cosov後成功。沒有登入、CAPTCHA繞過或未知host憑證傳送。

## 文件與限制

Context7查詢 Tampermonkey 官方文件指出 document-start 是盡可能早；Content Script API模式影響實際注入時機，Firefox USERSCRIPT_WORLD可能需exportFunction／cloneInto。這次是Playwright addInitScript頁面realm驗證，不是真正安裝Tampermonkey，也未測Firefox、SPA／多P／重建、會員或番劇。

來源經Crawl4AI讀取：
- https://github.com/the1812/Bilibili-Evolved/issues/3234#issuecomment-1504764774 ：Mirror、UA／Referer與地域限制，Akamai參數相容性；DNS不等於可用。
- https://github.com/the1812/Bilibili-Evolved/discussions/4558 ：/upgcxcode與/v1/resource不能混用，社群提案不是官方保證。
- https://arxiv.org/html/1707.09727v1#S3 ：dTS所有arm折扣，不只所選arm；一小時實際時間半衰期是工程適配。
- https://www.tampermonkey.net/documentation.php?q=run_at
- https://www.tampermonkey.net/documentation.php?q=sandbox
- https://www.tampermonkey.net/documentation.php?q=content_script_api

## 單頁同 representation 資料來源補測

只額外檢查 BV1xx411c7mD 一頁的已載資料，不查私有欄位。initialize args[0] 與返回後 player.getSource() 都提供 video/audio representation 陣列；每個項目同時含 baseUrl/base_url、backupUrl/backup_url、mimeType/mime_type、codecs、id、bandwidth、SegmentBase。mediaType 由所屬 video/audio 陣列判定。應以當前 XHR URL 精確匹配同項 base/backup，才附上 codec，不按檔名或id猜測，也不跨representation配對。所有完整 URL 僅限記憶體。getTracksFor 的 type/mimeType/codec/bitrateList 可交叉檢查，但沒有URL，不單獨用來建立相容候選。

此來源補測重跑方式：node tests/bilibili-native/live-probe.mjs BV1xx411c7mD。shape輸出陣列最多兩項、物件深度六層，保留結構但所有URL已替換為 [url-redacted]。完整初始化資料不得持久化。

```json
{
  "at": "2026-12-04T14:02:26.812Z",
  "sourceShape": {
    "initializeArgs": [
      {
        "duration": 2056,
        "minBufferTime": 1.5,
        "min_buffer_time": 1.5,
        "video": [
          {
            "id": 32,
            "baseUrl": "[url-redacted]",
            "base_url": "[url-redacted]",
            "backupUrl": [
              "[url-redacted]"
            ],
            "backup_url": [
              "[url-redacted]"
            ],
            "bandwidth": 216445,
            "mimeType": "video/mp4",
            "mime_type": "video/mp4",
            "codecs": "av01.0.01M.08.0.110.01.01.01.0",
            "width": 512,
            "height": 384,
            "frameRate": "15.009",
            "frame_rate": "15.009",
            "sar": "1:1",
            "startWithSap": 1,
            "start_with_sap": 1,
            "SegmentBase": {
              "Initialization": "0-987",
              "indexRange": "1508-6471"
            },
            "segment_base": {
              "initialization": "0-987",
              "index_range": "1508-6471"
            },
            "codecid": 13
          },
          {
            "id": 16,
            "baseUrl": "[url-redacted]",
            "base_url": "[url-redacted]",
            "backupUrl": [
              "[url-redacted]"
            ],
            "backup_url": [
              "[url-redacted]"
            ],
            "bandwidth": 206445,
            "mimeType": "video/mp4",
            "mime_type": "video/mp4",
            "codecs": "av01.0.01M.08.0.110.01.01.01.0",
            "width": 480,
            "height": 360,
            "frameRate": "15.009",
            "frame_rate": "15.009",
            "sar": "1:1",
            "startWithSap": 1,
            "start_with_sap": 1,
            "SegmentBase": {
              "Initialization": "0-987",
              "indexRange": "1508-6471"
            },
            "segment_base": {
              "initialization": "0-987",
              "index_range": "1508-6471"
            },
            "codecid": 13
          }
        ],
        "audio": [
          {
            "id": 30216,
            "baseUrl": "[url-redacted]",
            "base_url": "[url-redacted]",
            "backupUrl": [
              "[url-redacted]"
            ],
            "backup_url": [
              "[url-redacted]"
            ],
            "bandwidth": 68646,
            "mimeType": "audio/mp4",
            "mime_type": "audio/mp4",
            "codecs": "mp4a.40.2",
            "width": 0,
            "height": 0,
            "frameRate": "",
            "frame_rate": "",
            "sar": "",
            "startWithSap": 0,
            "start_with_sap": 0,
            "SegmentBase": {
              "Initialization": "0-932",
              "indexRange": "933-5908"
            },
            "segment_base": {
              "initialization": "0-932",
              "index_range": "933-5908"
            },
            "codecid": 0
          },
          {
            "id": 30232,
            "baseUrl": "[url-redacted]",
            "base_url": "[url-redacted]",
            "backupUrl": [
              "[url-redacted]"
            ],
            "backup_url": [
              "[url-redacted]"
            ],
            "bandwidth": 134695,
            "mimeType": "audio/mp4",
            "mime_type": "audio/mp4",
            "codecs": "mp4a.40.2",
            "width": 0,
            "height": 0,
            "frameRate": "",
            "frame_rate": "",
            "sar": "",
            "startWithSap": 0,
            "start_with_sap": 0,
            "SegmentBase": {
              "Initialization": "0-907",
              "indexRange": "908-5883"
            },
            "segment_base": {
              "initialization": "0-907",
              "index_range": "908-5883"
            },
            "codecid": 0
          }
        ],
        "dolby": {
          "type": 0,
          "audio": null
        },
        "flac": null
      }
    ],
    "getSource": {
      "duration": 2056,
      "minBufferTime": 1.5,
      "min_buffer_time": 1.5,
      "video": [
        {
          "id": 32,
          "baseUrl": "[url-redacted]",
          "base_url": "[url-redacted]",
          "backupUrl": [
            "[url-redacted]"
          ],
          "backup_url": [
            "[url-redacted]"
          ],
          "bandwidth": 216445,
          "mimeType": "video/mp4",
          "mime_type": "video/mp4",
          "codecs": "av01.0.01M.08.0.110.01.01.01.0",
          "width": 512,
          "height": 384,
          "frameRate": "15.009",
          "frame_rate": "15.009",
          "sar": "1:1",
          "startWithSap": 1,
          "start_with_sap": 1,
          "SegmentBase": {
            "Initialization": "0-987",
            "indexRange": "1508-6471"
          },
          "segment_base": {
            "initialization": "0-987",
            "index_range": "1508-6471"
          },
          "codecid": 13
        },
        {
          "id": 16,
          "baseUrl": "[url-redacted]",
          "base_url": "[url-redacted]",
          "backupUrl": [
            "[url-redacted]"
          ],
          "backup_url": [
            "[url-redacted]"
          ],
          "bandwidth": 206445,
          "mimeType": "video/mp4",
          "mime_type": "video/mp4",
          "codecs": "av01.0.01M.08.0.110.01.01.01.0",
          "width": 480,
          "height": 360,
          "frameRate": "15.009",
          "frame_rate": "15.009",
          "sar": "1:1",
          "startWithSap": 1,
          "start_with_sap": 1,
          "SegmentBase": {
            "Initialization": "0-987",
            "indexRange": "1508-6471"
          },
          "segment_base": {
            "initialization": "0-987",
            "index_range": "1508-6471"
          },
          "codecid": 13
        }
      ],
      "audio": [
        {
          "id": 30216,
          "baseUrl": "[url-redacted]",
          "base_url": "[url-redacted]",
          "backupUrl": [
            "[url-redacted]"
          ],
          "backup_url": [
            "[url-redacted]"
          ],
          "bandwidth": 68646,
          "mimeType": "audio/mp4",
          "mime_type": "audio/mp4",
          "codecs": "mp4a.40.2",
          "width": 0,
          "height": 0,
          "frameRate": "",
          "frame_rate": "",
          "sar": "",
          "startWithSap": 0,
          "start_with_sap": 0,
          "SegmentBase": {
            "Initialization": "0-932",
            "indexRange": "933-5908"
          },
          "segment_base": {
            "initialization": "0-932",
            "index_range": "933-5908"
          },
          "codecid": 0
        },
        {
          "id": 30232,
          "baseUrl": "[url-redacted]",
          "base_url": "[url-redacted]",
          "backupUrl": [
            "[url-redacted]"
          ],
          "backup_url": [
            "[url-redacted]"
          ],
          "bandwidth": 134695,
          "mimeType": "audio/mp4",
          "mime_type": "audio/mp4",
          "codecs": "mp4a.40.2",
          "width": 0,
          "height": 0,
          "frameRate": "",
          "frame_rate": "",
          "sar": "",
          "startWithSap": 0,
          "start_with_sap": 0,
          "SegmentBase": {
            "Initialization": "0-907",
            "indexRange": "908-5883"
          },
          "segment_base": {
            "initialization": "0-907",
            "index_range": "908-5883"
          },
          "codecid": 0
        }
      ],
      "dolby": {
        "type": 0,
        "audio": null
      },
      "flac": null
    },
    "getTracksForvideo": [
      {
        "index": 0,
        "type": "video",
        "streamInfo": {
          "id": "defaultId_0",
          "index": 0,
          "start": 0,
          "duration": 2056,
          "manifestInfo": {
            "DVRWindowSize": null,
            "loadedTime": {},
            "availableFrom": {},
            "minBufferTime": 1.5,
            "duration": 2056,
            "isDynamic": false,
            "maxFragmentDuration": null
          },
          "isLast": true
        },
        "representationCount": 2,
        "lang": "",
        "accessibility": [],
        "audioChannelConfiguration": [],
        "roles": [],
        "codec": "video/mp4;codecs=\"av01.0.01M.08.0.110.01.01.01.0\"",
        "mimeType": "video/mp4",
        "contentProtection": null,
        "isText": false,
        "KID": null,
        "bitrateList": [
          {
            "id": "16",
            "bandwidth": 206445,
            "width": 480,
            "height": 360,
            "scanType": null
          },
          {
            "id": "32",
            "bandwidth": 216445,
            "width": 512,
            "height": 384,
            "scanType": null
          }
        ]
      }
    ],
    "getTracksForaudio": [
      {
        "index": 1,
        "type": "audio",
        "streamInfo": {
          "id": "defaultId_0",
          "index": 0,
          "start": 0,
          "duration": 2056,
          "manifestInfo": {
            "DVRWindowSize": null,
            "loadedTime": {},
            "availableFrom": {},
            "minBufferTime": 1.5,
            "duration": 2056,
            "isDynamic": false,
            "maxFragmentDuration": null
          },
          "isLast": true
        },
        "representationCount": 2,
        "lang": "",
        "accessibility": [],
        "audioChannelConfiguration": [],
        "roles": [],
        "codec": "audio/mp4;codecs=\"mp4a.40.2\"",
        "mimeType": "audio/mp4",
        "contentProtection": null,
        "isText": false,
        "KID": null,
        "bitrateList": [
          {
            "id": "30216",
            "bandwidth": 68646,
            "width": 0,
            "height": 0,
            "scanType": null
          },
          {
            "id": "30232",
            "bandwidth": 134695,
            "width": 0,
            "height": 0,
            "scanType": null
          }
        ]
      }
    ]
  }
}
```

## 舊輪次紀錄（僅206／長度，未驗MIME／BMFF）

```json
{
  "at": "2026-12-04T14:00:28.086Z",
  "browser": "153.0.8010.12",
  "range": "bytes=0-16383",
  "concurrency": 1,
  "timeoutMs": 6000,
  "videos": [
    {
      "id": "BV1xx411c7mD",
      "tests": [
        {
          "host": "upos-sz-mirrorcosov.bilivideo.com",
          "source": "host-substitution",
          "status": 206,
          "contentRange": "bytes 0-16383/53332971",
          "bytes": 16384,
          "accepted": true,
          "totalMs": 97
        },
        {
          "host": "upos-sz-mirroraliov.bilivideo.com",
          "source": "host-substitution",
          "status": 403,
          "accepted": false,
          "abortedAtHeaders": true,
          "totalMs": 540
        },
        {
          "host": "upos-hz-mirrorakam.akamaized.net",
          "source": "original-player-url",
          "status": 206,
          "contentRange": "bytes 0-16383/17638966",
          "bytes": 16384,
          "accepted": true,
          "totalMs": 158
        }
      ],
      "hooks": {
        "assigned": [
          {
            "initialize": "function",
            "on": "function",
            "fire": "function"
          }
        ],
        "counts": {
          "initialize": 1,
          "fire": 34,
          "on": 9
        },
        "captures": [
          {
            "method": "initialize",
            "at": 691,
            "innerReady": false,
            "seek": "function",
            "event": null
          },
          {
            "method": "fire",
            "at": 692,
            "innerReady": true,
            "seek": "function",
            "event": "codecStrategyApplied"
          },
          {
            "method": "on",
            "at": 692,
            "innerReady": true,
            "seek": "function",
            "event": "qualityChangeRequested"
          }
        ],
        "errors": [],
        "afterInitialize": {
          "innerReady": true,
          "getters": {
            "getStableBufferTime": 20,
            "getBufferTimeAtTopQuality": 20,
            "getBufferTimeAtTopQualityLongForm": 20,
            "getBufferToKeep": "missing",
            "getBufferAheadToKeep": "missing",
            "getBufferPruningInterval": "missing",
            "getQualityFor": 0,
            "getAutoSwitchQualityFor": false
          }
        }
      },
      "mediaRequests": 27
    },
    {
      "id": "BV1mK4y1C7Bz",
      "tests": [
        {
          "host": "upos-sz-mirrorcosov.bilivideo.com",
          "source": "host-substitution",
          "status": 206,
          "contentRange": "bytes 0-16383/78521103",
          "bytes": 16384,
          "accepted": true,
          "totalMs": 200
        },
        {
          "host": "upos-sz-mirroraliov.bilivideo.com",
          "source": "host-substitution",
          "status": 403,
          "accepted": false,
          "abortedAtHeaders": true,
          "totalMs": 536
        },
        {
          "host": "upos-hz-mirrorakam.akamaized.net",
          "source": "original-player-url",
          "status": 206,
          "contentRange": "bytes 0-16383/13466217",
          "bytes": 16384,
          "accepted": true,
          "totalMs": 240
        }
      ],
      "hooks": {
        "assigned": [
          {
            "initialize": "function",
            "on": "function",
            "fire": "function"
          }
        ],
        "counts": {
          "initialize": 1,
          "fire": 32,
          "on": 9
        },
        "captures": [
          {
            "method": "initialize",
            "at": 1700,
            "innerReady": false,
            "seek": "function",
            "event": null
          },
          {
            "method": "fire",
            "at": 1700,
            "innerReady": true,
            "seek": "function",
            "event": "codecStrategyApplied"
          },
          {
            "method": "on",
            "at": 1700,
            "innerReady": true,
            "seek": "function",
            "event": "qualityChangeRequested"
          }
        ],
        "errors": [],
        "afterInitialize": {
          "innerReady": true,
          "getters": {
            "getStableBufferTime": 20,
            "getBufferTimeAtTopQuality": 20,
            "getBufferTimeAtTopQualityLongForm": 20,
            "getBufferToKeep": "missing",
            "getBufferAheadToKeep": "missing",
            "getBufferPruningInterval": "missing",
            "getQualityFor": 0,
            "getAutoSwitchQualityFor": false
          }
        }
      },
      "mediaRequests": 30
    },
    {
      "id": "BV1Q541167Qg",
      "tests": [
        {
          "host": "upos-sz-mirrorcosov.bilivideo.com",
          "source": "host-substitution",
          "status": 206,
          "contentRange": "bytes 0-16383/2085023",
          "bytes": 16384,
          "accepted": true,
          "totalMs": 322
        },
        {
          "host": "upos-sz-mirroraliov.bilivideo.com",
          "source": "host-substitution",
          "status": 403,
          "accepted": false,
          "abortedAtHeaders": true,
          "totalMs": 568
        },
        {
          "host": "upos-hz-mirrorakam.akamaized.net",
          "source": "original-player-url",
          "status": 206,
          "contentRange": "bytes 0-16383/12168299",
          "bytes": 16384,
          "accepted": true,
          "totalMs": 213
        }
      ],
      "hooks": {
        "assigned": [
          {
            "initialize": "function",
            "on": "function",
            "fire": "function"
          }
        ],
        "counts": {
          "initialize": 1,
          "fire": 33,
          "on": 9
        },
        "captures": [
          {
            "method": "initialize",
            "at": 1524,
            "innerReady": false,
            "seek": "function",
            "event": null
          },
          {
            "method": "fire",
            "at": 1525,
            "innerReady": true,
            "seek": "function",
            "event": "codecStrategyApplied"
          },
          {
            "method": "on",
            "at": 1525,
            "innerReady": true,
            "seek": "function",
            "event": "qualityChangeRequested"
          }
        ],
        "errors": [],
        "afterInitialize": {
          "innerReady": true,
          "getters": {
            "getStableBufferTime": 20,
            "getBufferTimeAtTopQuality": 20,
            "getBufferTimeAtTopQualityLongForm": 20,
            "getBufferToKeep": "missing",
            "getBufferAheadToKeep": "missing",
            "getBufferPruningInterval": "missing",
            "getQualityFor": 0,
            "getAutoSwitchQualityFor": false
          }
        }
      },
      "mediaRequests": 30
    }
  ]
}
```
