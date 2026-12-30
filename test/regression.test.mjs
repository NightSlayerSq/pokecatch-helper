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

const ugTeam = [74451,609,103].map((id,i) =>
  ({id,uid:"ug"+i,level:100,rank:5,shiny:true,shiny_bonus:0.14}))
const ug = {theme_types:["electric","steel","poison"],start_floor:150,
  max_dex:721,seed:42,official_duration:true,runs:25,team:ugTeam}
const side = mods.side_modes

test("地下复核在单线程分批，样本、回放、队员统计和掉落与同步版相同", async () => {
  const req = {...ug,mode:"recommend_underground",candidate_pool:ugTeam,
    final_runs:25,optimize_bans:false}
  const sync = side.recommendUndergroundFromRequest(gd,req)
  let verifying = false, pauses = 0
  side.coop.pause = async () => {if(verifying) pauses++}
  try {
    const result = await side.recommendUndergroundFromRequestCo(gd,req,{
      onProgress:({label}) => {if(label.includes("复核")) verifying=true}
    })
    assert.ok(pauses >= 13)
    assert.equal(result.sim.runs,25)
    assert.deepEqual(result,sync)
    const direct = side.dispatchSideModeRequest(gd,{...ug,mode:"simulate_underground"})
    assert.deepEqual(await side.simulateUndergroundFromRequest(gd,ug,{cooperative:true}),direct)
  } finally {side.coop.pause=null}
})

test("单线程取消地下估算后不继续计算，下一轮能正常复用各层初筛结果", async () => {
  const req = {team:ugTeam,themeTypes:ug.theme_types,candidateFloors:[25,100,150],
    focusFloors:[150],maxDex:721,seed:42,runs:61}
  let pauses=0
  side.coop.pause=async()=>{if(++pauses===3)throw new Error("stop")}
  try {
    await assert.rejects(core.evaluateUndergroundStartFloorsCo(gd,req),/stop/)
    assert.equal(pauses,3)
    side.coop.pause=async()=>{}
    const result=await core.evaluateUndergroundStartFloorsCo(gd,req)
    assert.equal(result.evaluations.find(x=>x.startFloor===150).runs,61)
    const sync=core.evaluateUndergroundStartFloors(gd,req)
    for(const ev of result.evaluations){
      const other=sync.evaluations.find(x=>x.startFloor===ev.startFloor)
      for(const k of ["runs","avgFloor","p10Floor","p50Floor","p90Floor","durationMin"])
        assert.equal(ev[k],other[k])
      assert.ok(Math.abs(ev.value-other.value)<1e-6)
    }
  } finally {side.coop.pause=null}
})

test("先模拟深层再限制层数，不会沿用长途的清层记录和耗时",()=>{
  const run=max_floor=>side.simulateUndergroundFromRequest(gd,
    {...ug,skip_replay:true,track_mon_stats:false,max_floor})
  run(1000)
  const short=run(151)
  side.clearUgCaches()
  assert.deepEqual(short,run(151))
  assert.ok(short.avg_duration_min<run(155).avg_duration_min)
})

test("同一队伍的闪光加成、口味或借用状态改变后重算",()=>{
  const changed=delta=>ugTeam.map((m,i)=>i===0?{...m,...delta}:m)
  assert.ok(core.ugTeamsMatchForAdvice(ugTeam,changed({}),gd))
  for(const delta of [{shiny_bonus:.08},{taste:{h:"atk",up:{def:.1}}},{is_lent:true}])
    assert.equal(core.ugTeamsMatchForAdvice(ugTeam,changed(delta),gd),false)
})

const tips = new Function("core",between("function formatReturnClockZh(","let ugRunTickTimer=")+
  "\nreturn {idle:formatUgIdleAdviceText,run:formatUgRunAdviceText}")(core)

test("起点不同时，区间和耗时都取所选层，未估算时不套用推荐层",()=>{
  const advice={recommendedFloor:100,evaluations:[
    {startFloor:100,runs:200,p10Floor:210,p50Floor:250,p90Floor:288,durationMin:99},
    {startFloor:150,runs:200,p10Floor:262,p50Floor:297,p90Floor:327,durationMin:49}]}
  const tip=tips.idle(advice,150)
  assert.match(tip,/当前选 150 层.*200 次.*297 层.*262–327 层.*49 分钟/)
  assert.match(tips.idle(advice,25),/暂无估算/)
})

test("出发后只读本趟通关层和返回时间，首战失败、召回和缺记录均不虚报",()=>{
  const now=Date.now()
  const slot={from:150,end:now+1150000,res:{floors:214,lost:"wild"}}
  const tip=tips.run(slot,now)
  assert.match(tip,/150 层出发.*214 层.*19 分 10 秒/)
  assert.doesNotMatch(tip,/模拟|建议|期望/)
  for(const floors of [0,149])
    assert.match(tips.run({...slot,res:{floors,lost:"guard"}},now),/首层未通过.*150 层守卫/)
  assert.match(tips.run({...slot,res:{}},now),/待同步/)
  assert.doesNotMatch(tips.run({...slot,recalled:now},now),/214|剩余/)
  assert.match(tips.run(slot,slot.end),/已返回/)
})

test("单线程空闲时不提前计算历史配队或顶栏团体战",()=>{
  let count=0
  const tasks=new Function("isModuleEnabled","documentRef","bridge","turboOn","megaChip",
    "renderMegaChipLabel","megaChipWindow","stateMap","runMegaChip",
    between("function tickPrecompute(){","const preTimer=")+
    between("function tickMegaChip(){","function mountMegaChip(")+
    "\nreturn [tickPrecompute,tickMegaChip]")(
      true,{hidden:false},{isThreadless:()=>true,isIdle:()=>true},()=>false,
      {button:{isConnected:true},open:false},()=>{},()=>({boss:1}),
      {screen:{},evt:{},tower:{}},()=>count++)
  for(const task of tasks)task()
  assert.equal(count,0)
})
