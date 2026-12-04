#!/usr/bin/env bash
# 重現靜態證據：從已下載的公開 JS 擷取關鍵片段（offset 為字元位置，檔案為單行壓縮碼）
set -euo pipefail
cd "$(dirname "$0")"
K=js/kplayer__kuplayer__4.25.1-xmedia__index.js
P=js/youku-node__pc-playpage-v2__4.3.11__v2__static__js__Play.chunk.js
run() { echo "### $1 :: /$2/"; node ctx.mjs "$1" "$2" "$3" "$4" "$5"; }
run "$P" 'window\.videoPlayer=new window\.YoukuPlayer' 40 120 1
run "$P" 'window\.videoPlayer\.playByVid' 20 60 1
run "$K" 'window\.YoukuPlayer=sb' 120 30 1
run "$K" 'this\._player=new ob' 20 80 1
run "$K" 'this\.context=t,t\.core=this' 60 120 1
run "$K" 'this\.core=new Bg' 30 200 1
run "$K" 'this\.onPlaying=function\(\)\{i\.updateDuration' 20 120 1
run "$K" 'yh=\{maxBufferLength' 10 140 1
run "$K" 'a\.config=fh\(fh\(\{\},yh\),n\)' 20 60 1
run "$K" 'c\.start-e<this\.config\.maxBufferLength' 40 80 1
run "$K" 'o\.bufferLength<this\.config\.maxDecodeBufferLength' 40 80 1
run "$K" 'e\.timelineList\.push' 300 40 1
run "$K" 'replaceManifest=function' 0 140 1
run "$K" 'this\._core=new Mf' 260 60 1
run "$K" 'this\._proxy\?this\._proxy\.reloadProxy' 120 160 1
run "$K" 'PCDNDataManager\.isSupported\(\)&&\(this\.player=t' 60 120 1
run "$K" 'p2p:1' 40 40 1
run "$K" 'this\.context\.config\.p2p=!1' 80 40 1
run "$K" 'ID="BufferRemoveController"' 40 420 1
run "$K" 'getRightRemoveTime=function' 0 260 1
run "$K" 'n\.maxBufferLength=t\.timeline\.maxBufferLength' 120 80 1
run "$K" 't\.lastBufferInfo\[i\.type\]=\{bufferLength' 30 120 1
run "$K" 't\.PLAYING="playing",t\.SEEKING' 60 140 1
