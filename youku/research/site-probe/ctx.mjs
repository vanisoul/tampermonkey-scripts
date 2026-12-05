// 在已下載的公開 JS 中找關鍵字並輸出前後文（offset 為字元位置）
import fs from "node:fs";
const [file, pattern, before = 120, after = 200, max = 8] = process.argv.slice(2);
const s = fs.readFileSync(file, "utf8");
const re = new RegExp(pattern, "g");
let m, n = 0;
while ((m = re.exec(s)) && n++ < +max) {
  console.log(`@${m.index}: ${s.slice(Math.max(0, m.index - +before), m.index + +after).replace(/\n/g, " ")}\n`);
}
