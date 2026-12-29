// 每个游戏页面一组线程，页面关掉就全部结束。
// 计算代码只用拓展自带的 engine.js；页面传来的只有数据和任务。
// CODE_ID 和 turboHost 在 host.js 里，由 build.mjs 从辅助脚本里取出来。
const version = browser.runtime.getManifest().version

browser.runtime.onConnect.addListener(port => {
  if (port.name !== "turbo") return
  let handle = null
  const send = text => {
    try {
      port.postMessage(text)
    } catch {}
  }
  port.onMessage.addListener(raw => {
    if (handle) return handle(raw)
    const msg = JSON.parse(raw)
    if (msg.t === "boot") handle = turboHost({ id: msg.id, pack: msg.pack, version }, send)
  })
  port.onDisconnect.addListener(() => {
    handle?.(JSON.stringify({ t: "stop" }))
    handle = null
  })
  send(JSON.stringify({ t: "shell", proto: 2, version, code: CODE_ID }))
})
