# Poke'Catch Assistant（泥潭版）

作者：sq

基于原作者ranni的脚本修改，该脚本已被删除停止维护。

3.0.0 起，泥潭版和泥潭极速版合并成一个脚本，油猴里统一显示「泥潭版」。从 3.1.6 起，打开「推荐配队」就能看到当前计算方式。

## 安装看这里

1. 在油猴里删掉或关掉其他版本，只留一个。
2. 点 [pokecatch-helper-friends.user.js](https://github.com/NightSlayerSq/pokecatch-helper/raw/main/pokecatch-helper-friends.user.js) 安装。
3. 刷新游戏。

以后自动更新。手机上装到这一步就行。

如果之前回退到了 2.36.3.21，请用上面的链接更新，刷新后在助手标题栏确认版本号。游戏 0.6.354 调整了传说战和精英战，脚本从 3.1.3 起已适配。比较胜率时，请确认标题里有「✦ 异色」，也要核对闪光图鉴加成、借用队员和禁招。装加速拓展只影响计算方式，两个模式使用同一套战斗规则。

| 标题旁的标记 | 怎么用 |
| --- | --- |
| 单线程 | 只装 JS 就能用。点「开始推荐配队」在页面里计算。 |
| 多线程 ×N | 加速拓展已连接，打开配队面板就会自动计算。 |
| 单线程 · 拓展需要更新 | 仍可手动计算。更新拓展后刷新游戏。 |

3.1.7 起，单线程不再后台提前计算最近用过的配队。点顶栏「团体战」才开始计算，关掉面板可以停止。地下通道的复核分批执行，给页面刷新和点击留出时间。计算总耗时可能变长。


## 加速拓展（可选，电脑版 Chrome / Edge）

装了以后，配队、对战塔、地下规划打开就自动用多线程算，还多一个糖果工厂分属性攻略。

1. 下载 [pokecatch-turbo-extension.zip](https://github.com/NightSlayerSq/pokecatch-helper/raw/main/pokecatch-turbo-extension.zip)，解压到一个以后不会删的文件夹。
2. 打开 `chrome://extensions`（Edge 是 `edge://extensions`），打开「开发者模式」。
3. 点「加载已解压的扩展程序」，选解压出来的 `pokecatch-turbo-extension` 文件夹。
4. 刷新游戏。推荐配队标题旁显示「多线程 ×N」就成功了。

拓展装一次就行，以后跟着脚本更新。标题旁显示「拓展需要更新」说明装的是 1.x 旧版，重新下载 zip 覆盖原文件夹，再到扩展程序页面点一下刷新。

## Firefox（电脑版）

1. 脚本用油猴（Tampermonkey）装，步骤和上面一样。不要用暴力猴，脚本在里面跑不起来。
2. 想要多线程，用 Firefox 打开 [pokecatch-turbo-firefox.xpi](https://github.com/NightSlayerSq/pokecatch-helper/releases/download/firefox/pokecatch-turbo-firefox.xpi)，同意安装。如果变成了下载文件，打开 `about:addons`，点齿轮，选「从文件安装附加组件」。
3. 刷新游戏，推荐配队标题旁显示「多线程 ×N」就成功了。

需要 Firefox 142 或更新的版本。拓展经过 Mozilla 签名，会自动更新。脚本刚更新时可能会短暂显示「拓展需要更新」，这时先在页面里算，等拓展更新完就恢复。

如果在 Firefox 启用油猴后黑屏，请先更新到 3.1.6 或更高版本，关掉旧脚本，再刷新游戏。无需清除存档。Firefox 隔离环境下，助手会读取游戏保存到本地的存档和好友名单，刚发生的变化可能要等游戏保存后才能看到。

拓展自带计算代码，不联网，不收集数据。代码在 [firefox](firefox) 文件夹，自己打包：`node firefox/build.mjs pokecatch-helper-friends.user.js dist`

## 说明

拓展只在 Poke'Catch 的网站上运行，不能联网。Chrome 版的计算代码由脚本提供，在拓展的沙盒里执行。
使用辅助工具有被游戏处罚的风险，请自行决定。

## 本地测试

在仓库目录运行 `node --test test/regression.test.mjs`，可检查 Firefox 窗口隔离、线程标记、稳定和速杀的选择与切换、异色伊裴尔塔尔模拟、地下分批计算、缓存和出发提示。测试使用虚构队伍，不读取玩家存档。
