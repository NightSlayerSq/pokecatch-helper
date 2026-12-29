// 用法：node firefox/build.mjs <辅助脚本> <输出文件夹>
// 从辅助脚本里原样取出计算代码，和这个文件夹里的几个小文件拼成 Firefox 拓展。不混淆、不压缩。
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"

const [script, out] = process.argv.slice(2)
const here = import.meta.dirname
const text = fs.readFileSync(script, "utf8")
const lines = text.split("\n")
const must = (value, what) => {
  if (value === undefined || value === null || value === -1) throw new Error("找不到" + what)
  return value
}

// 计算引擎：脚本里拼 worker 源码的那几个模块
const from = must(lines.findIndex(l => /^const PKC_OFFICIAL_GAME_DATA=/.test(l)), "游戏数据模块")
const to = must(lines.findIndex(l => /^const PKC_POKEBLOCK_AND_FILTER_MODULE=/.test(l)), "计算模块结尾")
const page = {}
const engine = new Function("window", "unsafeWindow", "document", "localStorage",
  '"use strict";' + lines.slice(from, to).join("\n") + "\nreturn PKC_WORKER_SOURCE")(page, page)

// 线程调度
const a = must(text.indexOf("function turboHost(boot, send) {"), "线程调度代码")
const b = must(text.indexOf("\nfunction connectTurbo(){", a), "线程调度代码结尾")
const host = text.slice(a, b).trimEnd()

const code = "c" + crypto.createHash("sha1").update(engine).update("\0").update(host).digest("hex").slice(0, 12)
const wanted = must(text.match(/const TURBO_CODE_ID="([^"]+)"/)?.[1], "代码编号")
if (code !== wanted) throw new Error(`代码编号对不上：脚本 ${wanted}，算出来 ${code}`)

const blobLine = 'const engineUrl = URL.createObjectURL(new Blob([boot.engine], { type: "text/javascript" }))'
if (host.split(blobLine).length !== 2) throw new Error("线程调度代码变了，要改 build.mjs")
const localHost = host.replace(blobLine, 'const engineUrl = browser.runtime.getURL("engine.js")')

fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
for (const f of ["content.js", "background.js", "icon128.png"]) fs.copyFileSync(path.join(here, f), path.join(out, f))
fs.writeFileSync(path.join(out, "engine.js"), engine)
fs.writeFileSync(path.join(out, "host.js"), `const CODE_ID = "${code}"\n${localHost}\n`)
const manifest = JSON.parse(fs.readFileSync(path.join(here, "manifest.json"), "utf8"))
manifest.version = must(text.match(/^\/\/ @version\s+(\S+)/m)?.[1], "版本号")
fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n")

// 内容编号：除了版本号以外有没有变，决定要不要重新签名
const h = crypto.createHash("sha1")
for (const f of fs.readdirSync(out).sort()) {
  h.update(f).update("\0")
  h.update(f === "manifest.json" ? JSON.stringify({ ...manifest, version: "" }) : fs.readFileSync(path.join(out, f)))
}
console.log(JSON.stringify({ version: manifest.version, code, content: h.digest("hex").slice(0, 16) }))
