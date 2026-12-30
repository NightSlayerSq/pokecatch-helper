import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const script = readFileSync(new URL("../pokecatch-helper-friends.user.js", import.meta.url), "utf8")
function between(start, end) {
  const from = script.indexOf(start)
  const to = script.indexOf(end, from)
  assert.ok(from >= 0 && to > from, `找不到脚本模块 ${start}`)
  return script.slice(from, to)
}

// 与 firefox/build.mjs 一样，直接运行发布脚本中的模块，避免测试另一份模拟器。
const modules = between("const PKC_OFFICIAL_GAME_DATA=", "const PKC_POKEBLOCK_AND_FILTER_MODULE=")
function load(page, local = page, exportFn) {
  return new Function("unsafeWindow", "window", "exportFunction", "document", "localStorage",
    '"use strict";\n' + modules + `
    return { win: runtimeWindow, shared: PKC_HELPER_SHARED, catalog: PKC_BATTLE_CATALOG,
             mods: PKC_SHARED_MODS, pack: JSON.parse(PKC_BATTLE_PACK_JSON) }`)(page, local, exportFn)
}

test("Firefox 隔离环境不改页面 fetch，DOM 使用脚本窗口，游戏数据可延迟读取", () => {
  const page = { fetch() {}, document: {}, MutationObserver: class {} }
  const original = page.fetch
  const local = { document: {}, MutationObserver: class {}, setTimeout() { return this } }
  const {win, shared} = load(page, local, () => {})
  const friends = [{uid: "test", status: "accepted", lend: []}]
  local.localStorage = {getItem: k => k === "pokecatch-cloud-friends"
    ? JSON.stringify({at: Date.now(), friends}) : null}
  shared.ensureFriendBridge(win)
  assert.equal(page.fetch, original)
  assert.deepEqual(shared.getFriendListForLend(win), friends)
  assert.equal(win.document, local.document)
  assert.equal(win.MutationObserver, local.MutationObserver)
  assert.equal(win.setTimeout(), local)
  page.BUILD = "new"
  page.I18N_DATA = {"zh-Hans": {pokemon: {717: ["伊裴尔塔尔"]}}}
  assert.equal(win.BUILD, "new")
  assert.equal(win.I18N_DATA, page.I18N_DATA)
  win.matchMedia = () => {}
  assert.equal(page.matchMedia, undefined)
})

test("同一环境和非 Firefox 窗口保留原有行为", () => {
  const page = {}
  assert.equal(load(page, page, () => {}).win, page)
  assert.equal(load(page, {}).win, page)
})

test("只装脚本、连接、版本不符和断开时只保留一个模式标记", () => {
  let tag
  const first = {after: el => {assert.equal(tag, undefined); tag = el}}
  const panel = {querySelector: sel => sel === ".pkc-tr-badge" ? first : tag}
  const ui = {createElement: () => ({dataset: {}, style: {}})}
  let info = {state: "none"}
  const render = new Function("documentRef", "bridge",
    between("function syncTurboBadge(panel)", "bridge.onTurbo?.(") + "\nreturn syncTurboBadge"
  )(ui, {turboInfo: () => info})
  for (const [state, label] of [["none","单线程"],["on","多线程 ×6"],["old","单线程 · 拓展需要更新"],["none","单线程"]]) {
    info = {state, threads: 6}
    render(panel)
    render(panel)
    assert.equal(tag.textContent, label)
    assert.notEqual(tag.style.display, "none")
  }
})

const {mods, catalog, pack} = load({})
const {data_loader: data, battle_sim: sim, team_rec_core: core} = mods
const gd = data.loadGameData(pack)
const mons = [462,409,71811,248,526,644].map((id,i) => ({id,uid:"u"+i,level:100,rank:5,shiny:true}))
const dex = Object.fromEntries(Array.from({length:721}, (_,i) =>
  [i+1, {shiny: i%2 === 0 || [462,409,181,248,526,644].includes(i+1)}]))
const save = {mons, dex, adv:{chapter:0, unlocked:99}}
function stage(lzTier, lzChroma) {
  const trigger = {kind:"lz", lzTeam:"717", lzTier, lzChroma, at:100}
  const spec = core.detectEvtContextFromTrigger(trigger, {nowMs:100, teamSlotCount:6}, save, catalog)
  return core.buildStageRequest(catalog, gd, save, spec).recommendReq
}

test("伊裴尔塔尔普通、精英 V 和异色战分别取值，异色按精英 V 计算等级和阶位", () => {
  for (const [tier, shiny, power] of [[0,false,0.439],[5,false,0.546],[5,true,0.546*0.755]]) {
    const [battle] = stage(tier, shiny).battles
    const pb = sim.prepareBattle(gd, data.parseBattleSpec(gd, battle))
    assert.equal(battle.is_night, true)
    assert.equal(battle.burst_move, "oblivion-wing")
    assert.ok(Math.abs(pb.resolvedPower - power) < 1e-10)
    assert.equal(pb.resolvedHpPower, tier ? 6 : 5.62)
    const boss = pb.enemyInit[0]
    assert.equal(boss.spec.shiny, shiny)
    assert.equal(boss.spec.id, 717)
    if (shiny) {
      assert.equal(battle.elite, 6)
      assert.equal(boss.spec.shinyBonus, 0.15)
      assert.equal(boss.elite, 5)
      assert.equal(boss.spec.rank, 5)
    }
  }
})

test("异色伊裴尔塔尔固定阵容模拟，分段计算和同步结果相同", async () => {
  const {battles, candidate_pool: team} = stage(5, true)
  assert.equal(team.length, 6)
  assert.ok(team.every(mon => mon.shiny_bonus === 0.1))
  const req = {team, battles, seed:42, runs:600, capture_replay:false, track_mon_stats:false}
  const sync = sim.simulateFromRequest(gd, req)
  const coop = await sim.simulateFromRequest.co(gd, req, {due:()=>true, wait:async()=>{}})
  assert.equal(sync.runs, req.runs)
  assert.equal(coop.win_rate, sync.win_rate)
  assert.ok(sync.win_rate > 0.98)
})
