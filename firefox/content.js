// 在辅助脚本和后台页之间传话，不读也不改游戏页面
window.addEventListener("message", ev => {
  if (ev.source !== window || ev.data?.pkcTurbo !== "hello" || !ev.ports?.[0]) return
  const page = ev.ports[0]
  let port = null
  const down = () => {
    port = null
    page.postMessage(JSON.stringify({ t: "down" }))
  }
  const connect = () => {
    try {
      port = browser.runtime.connect({ name: "turbo" })
      port.onMessage.addListener(raw => page.postMessage(raw))
      port.onDisconnect.addListener(down)
    } catch {
      down()
    }
  }
  page.onmessage = msg => {
    if (msg.data === "reconnect") {
      if (!port) connect()
      return
    }
    try {
      port?.postMessage(msg.data)
    } catch {
      down()
    }
  }
  connect()
})
