# Poke'Catch Assistant（泥潭版）

作者：sq

基于原作者的 [Poke'Catch辅助工具](https://greasyfork.org/scripts/609205) 2.36.3（MIT 许可）修改，不是官方版本。战斗模拟、游戏数据和大部分界面都来自原作者。

3.0.0 起，泥潭版和泥潭极速版合并成一个脚本：只装脚本就是普通版，电脑上再装加速拓展就是极速版。

## 安装

1. 在油猴里删掉或关掉其他版本，只留一个。
2. 点 [pokecatch-helper-friends.user.js](https://github.com/NightSlayerSq/pokecatch-helper/raw/main/pokecatch-helper-friends.user.js) 安装。
3. 刷新游戏。

以后自动更新。手机上装到这一步就行。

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

拓展自带计算代码，不联网，不收集数据。代码在 [firefox](firefox) 文件夹，自己打包：`node firefox/build.mjs pokecatch-helper-friends.user.js dist`

## 说明

拓展只在 Poke'Catch 的网站上运行，不能联网。Chrome 版的计算代码由脚本提供，在拓展的沙盒里执行。
使用辅助工具有被游戏处罚的风险，请自行决定。
