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
             snapshot: PKC_CORE_DATA_AND_SNAPSHOT, mods: PKC_SHARED_MODS, pack: JSON.parse(PKC_BATTLE_PACK_JSON) }`)(page, local, exportFn)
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
  for (const [state, label] of [["none","单线程"],["on","多线程"],["old","单线程 · 拓展需要更新"],["none","单线程"]]) {
    info = {state, threads: 6}
    render(panel)
    render(panel)
    assert.equal(tag.textContent, label)
    assert.notEqual(tag.style.display, "none")
  }
})

const {mods, catalog, pack, snapshot} = load({})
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
  for (const [tier, shiny, power, hp] of [[0,false,0.443,5.542],[5,false,1.462,2.1627],[5,true,1.168138,1.8058545]]) {
    const [battle] = stage(tier, shiny).battles
    const pb = sim.prepareBattle(gd, data.parseBattleSpec(gd, battle))
    assert.equal(battle.is_night, true)
    assert.equal(battle.burst_move, "oblivion-wing")
    assert.ok(Math.abs(pb.resolvedPower - power) < 1e-10)
    assert.ok(Math.abs(pb.resolvedHpPower - hp) < 1e-10)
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

const chooseTeams = new Function("SPEED_FARM_MIN_WIN_RATE",
  between("function pickStrategyTeams(", "function* recommendTeamsGen(") +
  "\nreturn pickStrategyTeams")(core.SPEED_FARM_MIN_WIN_RATE)
const entry = (win_rate,avg_rounds,stall_rate=0) => ({sim:{win_rate,avg_rounds,stall_rate}})

test("盖诺赛克特 V 阶反馈：71.0% 比 65.1% 更稳，两队均未达到速杀门槛",()=>{
  const first=entry(.651,13.6), second=entry(.710,13.9)
  for(const candidates of [[first,second],[second,first]]){
    const picks=chooseTeams(candidates)
    assert.equal(picks.stable,second)
    assert.equal(picks.speed,second)
    assert.equal(picks.status,"unqualified")
  }
})

test("速杀必须更快、胜率至少 95% 且无拖平，平局优先胜率",()=>{
  const best=entry(.999,12), quick=entry(.95,9)
  const picks=chooseTeams([entry(.949,6),entry(.99,7,.001),best,quick,entry(.98,10)])
  assert.equal(picks.stable,best)
  assert.equal(picks.speed,quick)
  assert.equal(picks.status,"faster")
  assert.equal(chooseTeams([quick,entry(.96,9),best]).speed.sim.win_rate,.96)
  assert.equal(chooseTeams([entry(.96,12),best]).status,"same")
  assert.equal(chooseTeams([entry(.99,8,.001),entry(.97,10)]).status,"same")
})

function genesect(strategy,more=[]){
  const ids=[637,250,609,272,462,3,598,6,...more]
  const mons=ids.map(id=>({id,uid:"m"+id,level:100,rank:5,shiny:![250,609].includes(id),
    ban:id===3?["sleep-powder"]:[],...(id===272?{taste:{h:"atk",up:{spa:25}}}:{})}))
  const dex=Object.fromEntries(Array.from({length:721},(_,i)=>[i+1,{shiny:i%2===0}]))
  const lent={uid:"f:demo:1",id:74451,shiny:true,sb:18,rank:5,level:100,taste:{h:"spa",up:{atk:25}}}
  return core.buildStageRequest(catalog,gd,{mons,dex,adv:{chapter:83,unlocked:101}},
    {mode:"legend_elite",zoneId:649,tier:5},"deep",strategy,{lendOffers:[lent]})
}

test("盖诺赛克特深度搜索在两种策略下共用终选，精简禁招的胜率有单独标记",()=>{
  // 固定反馈发生时的 0.6.40 首领参数，0.6.41 降低威力后这支队伍不再触发精简。
  const gd=data.loadGameData(structuredClone(pack))
  gd.legendZones.get(649).eliteTierOverrides.get(5).power=1.779
  const {recommendReq:req,liveBansByUid}=genesect("stable")
  const a=mods.teambuilder.recommendFromRequest(gd,req)
  const b=mods.teambuilder.recommendFromRequest(gd,genesect("speed").recommendReq)
  assert.equal(a.recommendations.length,1)
  assert.equal(a.speed_status,"unqualified")
  assert.deepEqual(a.recommendations,b.recommendations)
  const [rec]=a.recommendations
  assert.equal(rec.sim.runs,1000)
  assert.equal(rec.win_rate,rec.sim.win_rate)
  const alert=core.evaluateBanOptimizationAlert(gd,req.battles,req.gauntlet,
    rec.team,liveBansByUid,{}, {optSim:rec.sim})
  assert.ok(alert.showAlert&&alert.pruned)
  assert.ok(alert.diffItems.length> alert.items.length)
  assert.notEqual(alert.optWinRate,rec.win_rate)
})

test("切换策略取完整队伍和对应的禁招提示，来回切换不会污染缓存",async()=>{
  const bridgeFactory=new Function(between("const PKC_CREATE_WORKER_BRIDGE=","const PKC_TEAM_REC_UI=")+
    "\nreturn PKC_CREATE_WORKER_BRIDGE")()
  const win={setTimeout(fn,ms){return ms>=1000?null:setTimeout(fn,0)},clearTimeout,document:{}}
  for(const firstSpeed of [false,true]){
    const seen=[]
    const fake={...mods,teambuilder:{...mods.teambuilder,async recommendFromRequestAsync(gd,req){
      seen.push("search")
      const make=(id,rate,rounds)=>({win_rate:rate,avg_rounds:rounds,team:[{id,uid:"m"+id}],
        sim:{win_rate:rate,runs:600,avg_rounds:rounds}})
      const stable=make(637,.99,12),speed=make(609,.96,9)
      return {recommendations:[req.speed_farm?speed:stable],other_strategy:req.speed_farm?stable:speed,
        speed_status:"faster",speed_requested:req.speed_farm}
    }},team_rec_core:{...core,evaluateBanOptimizationAlert:{co:async(gd,b,g,team,live,names,opts)=>
      ({uid:team[0].uid,optWinRate:opts.optSim.win_rate})}}}
    const bridge=bridgeFactory({win,packJson:pack,sharedMods:fake})
    try{
      for(const fast of [firstSpeed,!firstSpeed,firstSpeed]){
        const {recommendReq,liveBansByUid}=genesect(fast?"speed":"stable")
        const r=await bridge.runRecommend({kind:"evt",recommendReq,liveBansByUid})
        const rec=r.result.recommendations[0]
        assert.equal(rec.team[0].id,fast?609:637)
        assert.equal(r.banAlert.uid,rec.team[0].uid)
        assert.equal(r.banAlert.optWinRate,rec.win_rate)
      }
      assert.equal(seen.length,1)
      const {recommendReq}=genesect("stable")
      recommendReq.candidate_pool[0].shiny_bonus=.2
      await bridge.runRecommend({kind:"evt",recommendReq,liveBansByUid:genesect("stable").liveBansByUid})
      assert.equal(seen.length,2)
    }finally{bridge.destroy()}
  }
})

const mapSave = {mons:[],team:[],adv:{chapter:0,unlocked:101,nodes:[]},trainer:{since:123,id:123},mega:{g:{},s:{}}}
const noon = new Date(2026,11,30,12).getTime()
test("超级石按栖息路段列出多地来源，过滤未解锁、错时和已集齐的目标", () => {
  const rows = snapshot.computeSnapshot(mapSave,noon,{hudSection:"tab-mega",needCasino:false}).megaPanel.rows
  const row = key => rows.find(r=>r.key===key)
  assert.equal(rows.length,42)
  assert.equal(row("tyranitarite").placeParts.length,4)
  assert.match(row("tyranitarite").placeParts.map(x=>x.label).join(),/山顶.*15号道路.*18号道路.*朋友狩猎/)
  assert.equal(row("mawilite").placeParts.length,5)
  assert.equal(row("tyranitarite").plan.ch,30)
  assert.equal(row("tyranitarite").plan.sites.length,2)
  assert.equal(snapshot.currentMegaPlan(mapSave,"houndoominite",noon),null)
  assert.ok(snapshot.currentMegaPlan(mapSave,"houndoominite",new Date(2026,11,30,23).getTime()))
  assert.equal(snapshot.currentMegaPlan({...mapSave,adv:{unlocked:5}},"gengarite",noon),null)
  assert.equal(snapshot.currentMegaPlan(mapSave,"metagrossite",noon),null)
  const both = {g:{gengarite:[0,1]},s:{gengarite:[1,0]}}
  assert.equal(snapshot.currentMegaPlan({...mapSave,mega:both},"gengarite",noon),null)
  const waiting = snapshot.currentMegaPlan({...mapSave,mega:{wait:{gengarite:0}}},"gengarite",noon)
  assert.equal(waiting.waiting,true)
  assert.deepEqual(waiting.team,[])
})

test("隐蔽拾取优先补空位，满队从末尾换人，保留必要队员，缺人不改存档", () => {
  const plan = snapshot.currentMegaPlan(mapSave,"galladite",noon)
  assert.deepEqual(plan.team,[475,282])
  const party = [3,6,9,149,94,181,475,282].map(id=>({uid:String(id),id}))
  const s = {mons:party,team:party.slice(0,6).map(m=>m.uid)}
  const before = structuredClone(s)
  assert.deepEqual(snapshot.megaPartyChanges(s,plan.team).changes,[
    {id:475,uid:"475",out:"181"},{id:282,uid:"282",out:"94"}])
  assert.ok(snapshot.megaPartyChanges(s,[475,308]).error)
  assert.deepEqual(s,before)
  s.team[5]="282"
  assert.deepEqual(snapshot.megaPartyChanges(s,plan.team).changes,[{id:475,uid:"475",out:"94"}])
  s.team.shift()
  assert.deepEqual(snapshot.megaPartyChanges(s,plan.team).changes,[{id:475,uid:"475"}])
})

test("开刷根据每张地图重新选择截断点，避开特殊格与游走者，拾取按战斗数计算", () => {
  const plan={kind:"wild",sites:[{name:"A",weight:1},{name:"B",weight:3}]}
  const wild={type:"wild",name:"A"}, gap={type:"trainer"}, end={type:"gift"}
  assert.equal(snapshot.megaCutoff(plan,[wild,wild,gap,gap,wild,end]),2)
  assert.equal(snapshot.megaCutoff(plan,[wild,wild,gap,gap,{...wild,name:"B"},end]),5)
  assert.equal(snapshot.megaCutoff(plan,[{...wild,special:true},{...wild,roamer:true},end]),0)
  assert.equal(snapshot.megaCutoff(plan,[gap,wild]),0)
  const spot=snapshot.currentMegaPlan(mapSave,"galladite",noon)
  assert.equal(snapshot.megaCutoff(spot,[gap,end,...Array(20).fill(wild)]),16)
})

test("周二同一期多首领可选，前置与异色分别计算保底", () => {
  assert.deepEqual(snapshot.tuesdayBosses(71502),[71501,71502])
  assert.deepEqual(snapshot.tuesdayBosses(73821),[73821,73831,73841])
  assert.deepEqual(snapshot.tuesdayBosses(0),[])
  const prog = rec=>snapshot.resolveTuesdayRaidBossStatus({elite:{71502:rec},owns:()=>true},71502).progText
  assert.match(prog({mc:{tries:249}}),/（1%）/)
  assert.match(prog({mc:{tries:250}}),/（1.1%）/)
  assert.match(prog({t:5,mc:{caught:true},cx:{tries:251}}),/异色捕获（1.2%）/)
})

test("世界首领属性加成只作用于伤害，双属性不叠加", () => {
  const run = types=>mods.side_modes.simulateWorldBossFromRequest(gd,{team:[{id:6,level:100,rank:5}],bonus_types:types}).teams[0]
  const raw=run([]), boosted=run(["fire","flying"])
  assert.equal(raw.durationS,boosted.durationS)
  assert.equal(boosted.mons[0].wbMult,1.5)
  assert.ok(Math.abs(boosted.expectedDamage-raw.expectedDamage*1.5)<=1.25)
  assert.equal(raw.expectedDamage,run(["grass"]).expectedDamage)
})

test("推荐配队保留稳定和速杀按钮，仅移除左侧策略标签", () => {
  const render = new Function(between("function buildStrategyControlHtml(", "function getActiveSpecForKind(") +
    "return buildStrategyControlHtml")()
  for (const [kind, id] of [["screen","story"], ["evt","evt"], ["tower","tower"]]) {
    const html = render("pkc-tr-"+id)
    assert.match(html, /data-strat-opt="stable" aria-pressed="true"[^>]*>稳定<\/button>/)
    assert.match(html, /data-strat-opt="speed" aria-pressed="false"[^>]*>速杀<\/button>/)
    assert.doesNotMatch(html, />策略</)
    assert.ok(script.includes(`\${buildStrategyControlHtml("pkc-tr-${id}"`))
    assert.ok(script.includes(`bindStrategyHandlers("${kind}",panel)`))
    assert.ok(script.includes(`syncStrategyControl("${kind}",panel,`))
  }
})

test("0.6.40 体力和异常状态影响威力，解除状态的招式在结算时加倍", () => {
  const power=new Function("StatusKind",between("function statusStatMult(","function isHardCc(")+
    between("function battlePower(","function calcDamageCn(")+"return battlePower")({BURN:1})
  const att={hp:25,maxHp:100},def={hp:50,maxHp:100,status:3}
  const calc=(key,choose=false)=>power(gd.moves.find(m=>m.key===key),100,att,def,0,gd.cfg,choose)
  assert.equal(calc("water-spout"),25)
  assert.equal(calc("crush-grip"),50)
  assert.equal(calc("brine"),200)
  def.hp++
  assert.equal(calc("brine"),100)
  assert.equal(calc("wake-up-slap",true),100)
  assert.equal(calc("wake-up-slap"),200)
  assert.equal(calc("hex"),200)
  assert.equal(calc("venoshock"),100)
  assert.equal(gd.getSpecies(289).stats.atk,100)
})

test("0.6.41 普通闪光传说按下一次捕获判定起算，序号前进、回退和切号均重新校验",()=>{
  // 用游戏 0.6.41 的 Game.fixedRoll 和 Adventure.tryCapture 核对的虚构存档。
  const S={trainer:{since:123,id:345}}
  const predict=snapshot.predictShinyLegend
  assert.deepEqual(predict(S),{count:0,next:34,remaining:34})
  S.bossN=32
  assert.match(snapshot.shinyLegendHint(predict(S)),/垫 1 次/)
  S.bossN=33
  assert.equal(predict(S).remaining,1)
  assert.match(snapshot.shinyLegendHint(predict(S)),/先停团体战/)
  S.bossN=34
  assert.deepEqual(predict(S),{count:34,next:219,remaining:185})
  S.bossN=0
  assert.equal(predict(S).next,34)
  S.trainer.id="00345"
  assert.equal(predict(S).next,69)
  S.bossN=222
  assert.equal(predict(S).next,250)
  for(const bossN of [-1,2.5,NaN,Infinity,"bad"])assert.equal(predict({...S,bossN}),null)
  assert.equal(predict({trainer:{}}),null)
  assert.equal(predict(null),null)
})

test("只有打开偷偷看时才计算闪传倒数，团体战保底和循环场次不影响结果",()=>{
  const S={...mapSave,trainer:{since:123,id:345},bossN:32,adv:{chapter:0,unlocked:101,event:{raid:true,loops:149}}}
  const view=(hudSection,needHud=true)=>snapshot.computeSnapshot(S,noon,{needHud,needCasino:false,hudSection})
  for(const tab of ["tab-cond","tab-mega","tab-switches","none"]){
    const data=view(tab)
    assert.equal(data.shinyLegend,null)
    assert.ok(!("shinyLegend" in data.env))
  }
  assert.equal(view("tab-peek",false).shinyLegend,null)
  assert.equal(view("tab-peek").shinyLegend.remaining,2)
  assert.equal(view("tab-peek").shinyLegend.hits.length,10)
  S.adv.event.loops++
  assert.equal(view("tab-peek").shinyLegend.remaining,2)
  S.bossN++
  assert.equal(view("tab-peek").shinyLegend.remaining,1)
  assert.ok(!/data-pkc-catch-hint|pkc-boss-pred|闪传 ·/.test(script))
})

test("偷偷看只显示未来十次，消费命中、切号和回档时重新对齐",()=>{
  const S={...mapSave,trainer:{since:123,id:345},bossN:32}
  const view=peekLimit=>snapshot.computeSnapshot(S,noon,{needHud:true,needCasino:false,hudSection:"tab-peek",peekLimit}).shinyLegend
  // 用 0.6.421 客户端的固定判定函数及虚拟训练家核对。
  const first=view()
  assert.deepEqual(first.hits,[34,219,282,421,450,510,595,664,729,776])
  assert.equal(view(),first)
  assert.equal(view(100).hits.length,10)
  assert.ok(!script.includes("pkc-peek-toggle"))
  S.bossN=33
  assert.equal(view().remaining,1)
  S.bossN=34
  assert.deepEqual(view().hits,[...first.hits.slice(1),801])
  S.bossN=1022
  assert.deepEqual(view().hits.slice(0,2),[1023,1027])
  S.bossN=10235
  assert.equal(view().next,10257)
  S.bossN=32
  assert.deepEqual(view(),first)
  S.trainer.id="00345"
  assert.equal(view().next,69)
  S.trainer=null
  assert.equal(view(),null)
})

function inTimezone(zone,run){
  const old=process.env.TZ
  try{process.env.TZ=zone;run()}
  finally{if(old===undefined)delete process.env.TZ;else process.env.TZ=old}
}

test("事件页按电脑时区显示同一个开放窗口，不改巴黎和 UTC 轮换规则",()=>{
  const now=Date.parse("2026-12-23T22:00:00Z")
  for(const [zone,offset,span,weekly,world,christmas] of [
    ["America/Los_Angeles","UTC-08:00","周一 15:00–周二 15:00","周日 16:00","周五 09:00","12-05–12-24 每日 15:00"],
    ["Asia/Shanghai","UTC+08:00","周二 07:00–周三 07:00","周一 08:00","周六 01:00","12-06–12-25 每日 07:00"],
    ["Asia/Kathmandu","UTC+05:45","周二 04:45–周三 04:45","周一 05:45","周五 22:45","12-06–12-25 每日 04:45"]
  ])inTimezone(zone,()=>{
    const data=snapshot.computeSnapshot(mapSave,now,{hudSection:"tab-cond",needCasino:false})
    assert.ok(data.timeZoneLabel.includes(offset))
    const cond=k=>data.condRows.find(r=>r.key===k).cond
    assert.ok(cond("mega:tuesday-raid").includes(span))
    assert.ok(cond("386").includes(weekly))
    assert.ok(cond("493").includes(world))
    assert.ok(cond("event:noel").includes(christmas))
    const window=snapshot.resolveTuesdayRaidSchedule(now,null).windows[0]
    assert.equal(window.start,Date.parse("2026-12-28T23:00:00Z"))
    assert.equal(window.end,Date.parse("2026-12-29T23:00:00Z"))
  })
})

test("事件跨日、午夜和夏令时切换按起止两端各自的偏移显示",()=>{
  inTimezone("America/Los_Angeles",()=>{
    const line=(start,end,now=0)=>snapshot.formatWindowLine({start:Date.parse(start),end:Date.parse(end)},now).text
    assert.equal(line("2026-12-30T07:00Z","2026-12-30T08:00Z"),"12-29 23:00–24:00")
    assert.equal(line("2026-12-30T07:00Z","2026-12-30T09:00Z"),"12-29 23:00–12-30 01:00")
    assert.equal(line("2026-03-08T09:30Z","2026-03-08T10:30Z"),"03-08 01:30 UTC-08:00–03:30 UTC-07:00")
    assert.equal(line("2026-11-01T08:30Z","2026-11-01T09:30Z"),"11-01 01:30 UTC-07:00–01:30 UTC-08:00")
    assert.equal(line("2026-07-06T21:00Z","2026-07-06T22:00Z",Date.parse("2026-07-06T21:30Z")),"进行中 · 至 15:00")
  })
})

test("六格异色团体战只选择两只自有成员，兼容无点击记录的分栏弹窗",()=>{
  const head={nowMs:7,teamSlotCount:6,headImgSrc:"assets/pokemon/3.png?i=2012",isSplitRaid:true,activeRaidRegion:"kanto"}
  for(const trigger of [null,{kind:"raid",reg:"kanto",subMode:"shiny",at:6}]){
    const spec=core.detectEvtContextFromTrigger(trigger,head,save,catalog)
    assert.equal(spec.mode,"raid")
    assert.equal(spec.bossId,3)
    assert.equal(spec.subMode,"shiny")
    const req=core.buildStageRequest(catalog,gd,save,spec)
    assert.equal(req.teamSize,2)
    assert.equal(req.recommendReq.mode,"recommend_raid")
  }
  assert.equal(core.detectEvtContextFromTrigger({kind:"non_combat",at:6},head,save,catalog).reason,"non_combat_picker")
  assert.equal(gd.legendZones.get(649).eliteTierOverrides.get(5).power,1.678)
})

test("0.6.421 地下第 250 层独立掉落档位，守卫单独加权并有金币倍率",()=>{
  const at=f=>side.simulateUndergroundFromRequest(gd,{...ug,start_floor:f,max_floor:f,
    arceus_unlocked:true,runs:30,skip_replay:true})
  const wall=at(249),guard=at(250)
  assert.equal(wall.avg_floor,249)
  assert.equal(guard.avg_floor,250)
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} ≠ ${b}`)
  const mult=1.3*1.2
  close(wall.expected_loot.geode_mega,mult*2*.3/725.8)
  close(guard.expected_loot.geode_mega,mult*2*(.45/725.95+.57/88.99))
  close(guard.expected_loot.money,mult*(350+2000*(636.8/725.95+3*6.55/88.99)))
  close(guard.expected_loot.shards,mult*(3+2*2*20/725.95))
})

test("资源目标按实际数量选层，好友加成只影响金币、碎片和道具",()=>{
  const loot={money:4000,shards:20,geode_common:2,geode_mega:1,rare_candy:1}
  for(const [objective,n] of [["money",4400],["shards",22],["geodes",3]]){
    assert.equal(core.computeUndergroundTripValue(loot,null,{objective,lootBonus:.1,kalosUnlocked:true}),n)
    const pick=core.selectOptimalUndergroundStartFloor([{startFloor:1,value:100,durationMin:85},
      {startFloor:150,value:99,durationMin:45}],{objective})
    assert.equal(pick.recommendedFloor,1)
  }
  assert.equal(core.ugStrategy("unknown"),"total_value")
  assert.equal(core.ugObjective("max_depth"),"depth")
})

test("刷新会动到被忽略空槽，避开使用中、已见及本轮已抽主题，候选不足时按顺序放宽",()=>{
  const roll={themes:"abcdef".split("").map(key=>({key})),busy:["c"],seen:{0:["d"]},queued:["e"]}
  const probs=core.ugRollDistribution([{bay:0,themeKey:"a",ignored:true},{bay:1,themeKey:"b"}],roll)
  assert.deepEqual({...probs[0]},{f:1})
  assert.deepEqual({...probs[1]},{d:1})
  const [fallback]=core.ugRollDistribution([{bay:0,themeKey:"a"}],
    {...roll,seen:{0:["b","d","e","f"]}})
  assert.deepEqual({...fallback},{b:.25,d:.25,e:.25,f:.25})
  const rows=[0,1].map(bay=>({bay,base:{value:30,shards:30},choices:[{prob:1,value:45,shards:45}]}))
  const first=core.ugRollSummary(rows,"shards",20)
  assert.equal(first.delta,10)
  assert.equal(first.worth,true)
  assert.equal(core.ugRollSummary(rows,"shards",40).worth,false)
})

test("跨日刷新费重置，锁定队伍的同步与分批规划都按选定资源计算",async()=>{
  const bay={bay:0,currentUids:ugTeam.map(m=>m.uid),themeKey:"industrial",themeTypes:ug.theme_types}
  const request=(day,strategy)=>core.buildUndergroundPlannerRequest(catalog,
    {under:{day,best:150,rr:2},adv:{unlocked:99},mons:ugTeam,dex},
    {gd,strategy,idleBays:[bay],lockedBays:[0],nowMs:Date.parse("2027-01-02T12:00:00Z")})
  assert.equal(request("2027-01-01","shards").roll.cost,20)
  assert.equal(request("2027-01-02","money").roll.cost,60)
  assert.equal(core.resolveUndergroundTheme(catalog,{under:{next:["industrial"]}},0,
    {sceneTheme:"dark"}).themeKey,"dark")
  const req=request("2027-01-02","geodes")
  const sync=core.planUndergroundExpeditions(gd,structuredClone(req))
  const asyncResult=await core.planUndergroundExpeditionsCo(gd,structuredClone(req))
  assert.equal(sync.bays[0].status,"locked")
  assert.equal(sync.strategy,"geodes")
  assert.ok(sync.reroll.before>0&&sync.reroll.after>0)
  assert.equal(sync.reroll.cost,60)
  const b=sync.bays[0]
  const e=b.advice.evaluations.find(t=>t.startFloor===b.advice.recommendedFloor)
  assert.equal(sync.reroll.before,core.summarizeUndergroundExpectedLoot(e.expectedLoot).totalGeodes)
  assert.deepEqual(asyncResult.reroll,sync.reroll)
})

const inventory=new Function(between("const PKC_INVENTORY=","const SAVE_BACKUP_MODULE=")+"return PKC_INVENTORY")()
test("商店白名单保留神奇糖果、最大经验糖果、化石、树果和未知物品，数量或价格异常时停止",()=>{
  const keys=["exp-candy-s","exp-candy-m","exp-candy-xl","rare-candy","exp-candy-big",
    "helix-fossil","belue-berry","fire-stone","link-cable","exp-candy-new","everstone"]
  const qty={max:"10",value:"2"}
  const total={textContent:"+2 400 ₽"}
  const root={querySelectorAll:()=>keys.map(id=>({dataset:{id},querySelector:key=>({
    ".sh-qty":qty,".sh-name h4":{textContent:id},".sh-name small":{textContent:"每个 1,200 ₽"},".total":total
  })[key]}))}
  const list=k=>inventory.saleList(root,k)
  assert.deepEqual(list("candy").map(x=>x.id),keys.slice(0,3))
  assert.deepEqual(list("evolution").map(x=>x.id),["fire-stone","link-cable"])
  assert.equal(list("candy")[0].n,10)
  assert.equal(list("candy")[0].unit,1200)
  qty.max="1"
  assert.equal(list("candy"),null)
  qty.max="10"
  total.textContent="200 ₽"
  assert.equal(list("evolution"),null)
})

test("新版地下主页与打开的选队弹窗同步出发层，关闭的弹窗不参与读写",()=>{
  function control(value){
    return {value,options:[{value:"1"},{value:"75"},{value:"150"}],changes:0,
      dispatchEvent(event){assert.equal(event.type,"change");this.changes++}}
  }
  const main=control("150"),modal=control("75")
  let open=true
  const doc={querySelector:s=>s.startsWith("#ug-root ")?main:open&&s.includes("#evt-pick.open #evt-go")?modal:null}
  const {read,change}=new Function("documentRef","targetWindow",
    between("function ugFloorControl(","function syncEvtUgStartTip(")+
    "return {read:ugFloorControl,change:setUgFloor}")(doc,{Event})
  assert.equal(read(0),modal)
  assert.ok(change(0,1))
  assert.equal(main.value,"1")
  assert.equal(modal.value,"1")
  assert.equal(change(0,100),false)
  open=false
  assert.equal(read(0),main)
  assert.ok(change(0,150))
  assert.equal(modal.changes,1)
  assert.equal(main.changes,2)
})

test("培育屋补异色后依次使用 5、15、30 分钟树果，蛋位满即停止",async()=>{
  const order=[]
  const stock={"belue-berry":10,"berry-oran":1,"berry-pecha":1,"berry-sitrus":4}
  let eggs=0,reserve=2,minutes=0
  const get=selector=>{
    const id=selector.match(/data-berry="([^"]+)"/)?.[1]
    if(!id)return selector==="#screen-pension.active"||(selector.includes(".next")&&eggs<2)
    return {disabled:!stock[id]||(id==="belue-berry"&&reserve>=4),
      querySelector:()=>({textContent:"×"+stock[id]}),
      click(){
        order.push(id)
        stock[id]--
        if(id==="belue-berry"){reserve++;return}
        minutes+=({"berry-oran":5,"berry-pecha":15,"berry-sitrus":30})[id]
        if(minutes>=20){eggs++;reserve--;minutes=0}
      }}
  }
  const feed=new Function("get","doc",
    between("const berries=[\"belue-berry\"","function saleList(")+
    'let busy=false,cancel=false,penMsg="";const inPen=()=>true,blocked=()=>false,pen="#screen-pension.active",sync=()=>{},pause=async()=>{};'+
    between("async function feed(){\nif(busy||!inPen()", "// document-start 时游戏")+
    "return feed")(get,{querySelectorAll:()=>({length:eggs})})
  await feed()
  await feed()
  assert.deepEqual(order,["belue-berry","belue-berry","berry-oran","berry-pecha","belue-berry","berry-sitrus"])
  assert.equal(eggs,2)
})

test("道路超级路卡利欧固定异色，其他道路超级战保持普通模板",()=>{
  for(const entry of catalog.mc){
    const req=core.buildStageRequest(catalog,gd,{mons,adv:{unlocked:99},dex},
      {mode:"mega_chapter",megaId:entry.m,stoneKey:entry.k}).recommendReq
    assert.equal(Boolean(req.battles[0].enemies[0].shiny),entry.m===74481)
  }
})

test("全天刷新按递增价格使用实有碎片，给后续高收益主题留钱",()=>{
  const groups=[10,20,30,40].map(after=>[{name:"水淹",before:1,after,prob:1}])
  const solve=(shards,objective="money")=>core.ugDayPolicy(groups,{shards,step:20},20,objective)
  assert.equal(solve(19).cost,0)
  assert.equal(solve(60).score,72)
  assert.deepEqual(solve(60).actions.map(a=>a.names.length),[0,0,1,1])
  assert.equal(solve(200).cost,200)
  assert.equal(solve(200,"shards").cost,20)
  const conditional=core.ugDayPolicy([[{name:"A",before:3,after:10,prob:.5},
    {name:"B",before:17,after:10,prob:.5}],groups[0]],{shards:20,step:20},20,"geodes")
  assert.equal(conditional.cost,20)
  assert.equal(conditional.score,20)
  assert.deepEqual(conditional.actions[0].names,[])
})

test("重置前允许最后一趟跨日，能多发一趟时会比较短路线",()=>{
  const a={recommendedFloor:1,evaluations:[{startFloor:1,durationMin:160,value:10},
    {startFloor:100,durationMin:60,value:8}]}
  assert.equal(core.ugWindowPick(a,100,2).startFloor,100)
  assert.equal(core.ugWindowPick(a,100,1).startFloor,1)
  assert.equal(core.ugWindowPick(a,60,2).startFloor,1)
})

test("所有槽在途时也能排满全天，按最早回程接力，不重复队员和已用成员",async()=>{
  const nowMs=Date.parse("2027-01-02T00:00:00Z")
  const ids=[6,637,609,462,149,376,681,448,94,91,272,248,461,181,635,373,250,644,74451,71301,70031,71811,12,115,26,103,450,595,38,405,710,150]
  const pool=ids.map((id,i)=>({uid:"d"+i,id,level:100,rank:5}))
  const save={adv:{unlocked:99},mons:pool,dex,items:{"event-shard":150},
    under:{day:"2027-01-02",sent:0,extra:2,best:25,rr:1,used:{d0:1},
      next:{0:"industrial",1:"flooded"},slots:[0,1,2].map(bay=>({bay,
        theme:"dark",mons:[pool[1]],end:nowMs+(3-bay)*60000}))}}
  const opts={gd,strategy:"geodes",idleBays:[],ignoredBays:[2],nowMs}
  const req=core.buildUndergroundPlannerRequest(catalog,save,opts)
  const plan=core.planUndergroundExpeditions(gd,structuredClone(req)).dayPlan
  assert.deepEqual((await core.planUndergroundExpeditionsCo(gd,structuredClone(req))).dayPlan,plan)
  assert.equal(plan.steps.length,10)
  assert.equal(plan.steps[0].theme,"水淹")
  assert.equal(plan.steps[1].theme,"工业")
  assert.equal(plan.steps[2].theme,"")
  assert.ok(plan.cost<=150)
  const idsUsed=new Set(["d0","d1"])
  const end=save.under.slots.map(s=>s.end)
  for(const s of plan.steps){
    assert.ok(s.start>=end[s.bay]&&s.start<plan.end&&s.bay!==2)
    end[s.bay]=s.end
    for(const m of s.team){
      assert.ok(!idsUsed.has(m.uid))
      idsUsed.add(m.uid)
    }
  }
  assert.equal(idsUsed.size,32)
  for(const s of save.under.slots)s.end=plan.end
  const late=core.buildUndergroundPlannerRequest(catalog,save,opts)
  assert.equal(core.planUndergroundExpeditions(gd,late).dayPlan.steps.length,0)
  for(const [date,hour] of [["2027-03-28",22],["2027-10-31",23]]){
    const r=core.buildUndergroundPlannerRequest(catalog,save,{...opts,nowMs:Date.parse(date+"T00:00:00Z")})
    assert.equal(r.day.end,Date.parse(date+"T"+hour+":00:00Z"))
  }
})

test("最后两只自有成员可搭配一位好友，不预支将来掉落的碎片",async()=>{
  const req=core.buildUndergroundPlannerRequest(catalog,
    {under:{sent:7},adv:{unlocked:99,badges:["Maître Sinnoh","Maître"]},mons:ugTeam.slice(0,2),dex},
    {gd,strategy:"money",idleBays:[{bay:0,themeKey:"industrial",themeTypes:ug.theme_types}],
     includeFriendLent:true,friendOffers:[{...ugTeam[2],uid:"f:test:12",from:"test"}]})
  const r=await core.planUndergroundExpeditionsCo(gd,structuredClone(req))
  assert.equal(r.dayPlan.steps.length,1)
  assert.equal(r.dayPlan.steps[0].team.filter(m=>m.is_lent).length,1)
  assert.equal(r.dayPlan.cost,0)
  assert.deepEqual(core.planUndergroundExpeditions(gd,req).dayPlan,r.dayPlan)
})

test("垫刀只比较已揭晓且未抓到的今日团战，树果、保底不改变闪传序号",()=>{
  const day="2027-01-02",now=Date.parse(day+"T12:00:00Z")
  const file={day,raids:{drawFrom:day,days:{[day]:{kanto:55,johto:158}}}}
  const S={trainer:{since:123,id:345},bossN:587,adv:{badges:["Maître","Maître Johto"]},
    raids:{done:{},pity:{}},dayDraw:{day,reg:"kanto"},mons,dex}
  const scan=()=>snapshot.paddingTargets(S,now,file)
  assert.deepEqual(scan(),[])
  S.raids.seen=day
  const [normal]=scan()
  assert.equal(normal.bossId,55)
  assert.equal(normal.rate,.01)
  assert.equal(snapshot.paddingStop(S,normal,7),null)
  const next=snapshot.predictShinyLegend(S,true)
  assert.equal(next.next,595)
  S.buffs={capture:{key:"razz-berry",until:now+60000}}
  assert.equal(scan()[0].rate,.0125)
  assert.deepEqual(snapshot.paddingStop(S,scan()[0],7),{at:1,reason:"捕获树果"})
  S.buffs.capture.key="golden-razz-berry"
  assert.equal(scan()[0].rate,.015)
  assert.equal(snapshot.paddingStop(S,{mode:"legend_elite",rate:.01},7),null)
  S.buffs.capture.until=now
  S.raids.pity.kanto={date:day,n:148}
  assert.equal(snapshot.paddingStop(S,scan()[0],1),null)
  assert.deepEqual(snapshot.paddingStop(S,scan()[0],7),{at:2,reason:"团战保底"})
  S.raids.done["kanto|"+day]=now
  assert.deepEqual(scan(),[])
  assert.deepEqual(snapshot.predictShinyLegend(S,true),next)
  S.bossN++
  assert.equal(snapshot.predictShinyLegend(S,true).remaining,7)
  S.dayDraw={day,reg:"johto"}
  assert.deepEqual(scan().map(t=>t.bossId),[158])
  assert.deepEqual(snapshot.paddingTargets(S,now+86400000,file),[])
})

test("垫刀筛选传说 V 阶、异色记录、昼夜条件及周二可捕获阶段",()=>{
  const day="2027-01-05",now=new Date(2027,0,5,12).getTime()
  const ids=[144,145,146,150,716,717,64901]
  const S={adv:{unlocked:102,badges:["Maître Kalos","Forêt"]},
    dex:Object.fromEntries(ids.map(id=>[id,{}])),mons:ids.map(id=>({uid:"m"+id,id,level:100})),
    elite:{144:{t:5},145:{t:5,r:{t:4}},146:{t:5,cx:{caught:true}},716:{t:5},717:{t:5},
      71501:{mc:{caught:true},t:3},71502:{mc:{caught:true},t:5,cx:{tries:250}}}}
  const scan=()=>snapshot.paddingTargets(S,now,{day,mega:{week:day,boss:71501}})
  assert.deepEqual(scan().map(t=>t.foeId).sort((a,b)=>a-b),[144,716,71502])
  assert.equal(scan().find(t=>t.foeId===71502).tries,250)
  S.elite[649]={cx:{caught:true}}
  S.elite[71502].cx.caught=true
  assert.deepEqual(scan().map(t=>t.foeId).sort((a,b)=>a-b),[144,716,64901])
})

test("手动垫刀榜按每次判定的平均回合排序，支持中止且不写存档",async()=>{
  assert.equal(snapshot.paddingCost(.5,6),12)
  assert.equal(snapshot.paddingCost(0,5),Infinity)
  const S={trainer:{since:123,id:345},adv:{unlocked:102},mons,dex,bossN:587}
  const before=structuredClone(S)
  const targets=[{mode:"legend_elite",zoneId:144,foeId:144,tier:6},
    {mode:"raid",region:"kanto",bossId:55,misses:0,rate:.015}]
  const result=await snapshot.rankPaddingTargets(gd,S,targets,7,async()=>{})
  assert.equal(result.skipped,0)
  assert.ok(result.rows.length>=1)
  for(const [i,r] of result.rows.entries()){
    if(i)assert.ok(r.cost>=result.rows[i-1].cost)
    assert.equal(r.cost,r.rounds/r.wr)
    assert.ok(r.team.length<=(r.target.mode==="raid"?2:6))
  }
  assert.equal(result.rows.find(r=>r.target.mode==="raid").stop.at,1)
  await assert.rejects(snapshot.rankPaddingTargets(gd,S,targets,7,async()=>{throw Error("stop")}),/stop/)
  assert.deepEqual(S,before)
})
