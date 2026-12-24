# 掼蛋 · Guandan

掼蛋纸牌游戏：**在家里同一个 Wi-Fi 下和家人朋友联机对打**，也可以**一个人和电脑打**。没有广告、不用注册、不用交钱，全部在本地运行。

![牌桌](docs/screenshots/table-desktop.jpg)

## 能做什么

- **局域网联机**：一台电脑开房间，最多四个人。家人用手机或电脑的浏览器打开大厅里显示的网址就能入座，不用装任何东西；不够人可以让电脑补位。掉线、锁屏之后回来能接着打，暂时离开时电脑会替你打几手。
- **单机对电脑**：三档难度（休闲 / 标准 / 挑战），电脑会记牌、拆牌、配合队友。
- **三种理牌方式**：立体理牌（同点数叠成一列，横拖选顺子、竖拖选对子 / 炸弹）、智能理牌（按能打出的组合分组）、按点数理牌。
- **拖拽选牌**：手指或鼠标扫过哪几张就选哪几张；拖炸弹时多滑进旁边一张会自动收回。
- **出牌提示**：给出几个方案和理由；「同花顺」一键找出整手牌里的同花顺；多种理解时可以自己选怎么打。
- **完整的规则**：两副牌、逢人配、进贡还贡抗贡、从 2 打到 A；进贡时有动画演示，出牌时有人声播报（可以关）。
- **三分钟教学**：带练习和问答，不会打也能上手。

![联机大厅](docs/screenshots/lobby-desktop.jpg)

## 下载

到 [Releases](../../releases) 页面下载对应的版本：

| 版本 | 文件 | 适合谁 |
|---|---|---|
| macOS 客户端 | `Guandan-版本号-macOS.zip` | Mac（Apple 芯片和 Intel 芯片都支持，需要 macOS 13 以上） |
| Windows 安装版 | `Guandan-Setup-版本号-windows-x64.exe` | Windows 10 / 11（64 位），双击安装，开始菜单里有「掼蛋」 |
| Windows 免安装版 | `Guandan-版本号-windows-x64-portable.exe` | 不想安装，双击就能玩，可以放进 U 盘 |
| 网页版 | `Guandan-版本号-web.zip` | 不想装客户端；解压后双击 `src/web/index.html` 就能单机玩，也可以开房间 |


> 网页版、macOS 客户端、Windows 客户端用的是同一套游戏，操作和规则完全一样。

**不想下载**：也可以直接在浏览器里打开[在线版](https://wpsfox.github.io/guandan/)单机玩。在线版不能加入局域网房间（浏览器不允许 `https` 网页访问家里的 `http` 地址），要和家人联机请用客户端，或者用上面的网页版开房间。

### 首次打开时的系统提示

这个应用没有买苹果和微软的签名证书，系统第一次会提醒一句，确认一次以后就不会再问：

- **Mac**：解压后把「掼蛋」拖进「应用程序」。第一次打开如果提示「无法打开」或「已损坏」，到「系统设置 → 隐私与安全性」里点「仍要打开」；或者在「终端」里运行 `xattr -dr com.apple.quarantine /Applications/掼蛋.app` 之后再打开。
- **Windows**：第一次运行如果出现「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」。用 Windows 客户端开房间时，系统会问「是否允许访问网络」，勾上「专用网络」并点「允许访问」，手机才连得进来。
- **手机**：用手机自带浏览器或 Chrome 打开房间网址就行，建议横屏。

## 怎么联机

1. **一个人开房间**。下面任意一种都行：
   - Mac 或 Windows 客户端：打开后点首页的「联机对局」；
   - 网页版：电脑上装有 [Node.js](https://nodejs.org/)（18 以上）的话，在解压出来的目录里运行 `node server/server.js`。
2. 大厅里会显示一个网址，比如 `http://192.168.1.8:5278/`。点「复制网址」发给家人。
3. 家人连上**同一个 Wi-Fi**，用手机或电脑的浏览器打开这个网址，写个名字、选个头像，点「入座」。装了客户端的人也可以在客户端里点「联机对局」后输入这个网址。
4. 人齐了，房主点「开始牌局」（空位会由电脑补上）。

开房间的那台电脑要一直开着页面；它合盖休眠或退出，房间就关了。网址里的 `192.168.1.8` 是这台电脑在局域网里的地址，换了 Wi-Fi 会变，以大厅里显示的为准。


## 操作

| 操作 | 怎么做 |
|---|---|
| 选牌 | 点一下选一张；按住拖过去选一片。从已经选中的牌起拖是取消这一片 |
| 出牌 / 不出 | 手牌上方的「出牌」「不出」按钮 |
| 换理牌方式 | 顶栏的理牌按钮，或按 `S` |

**键盘**（轮到你时）：

| 按键 | 作用 |
|---|---|
| `← ↑ ↓ →` | 移动光标 |
| `空格` | 选中 / 取消光标下的牌 |
| `Enter` | 出牌 |
| `P` / `Backspace` | 不出 |
| `H` | 提示（连按在几个方案之间切换） |
| `C` | 清空选择 |
| `S` | 切换理牌方式 |
| `F` | 找出一组同花顺 |
| `J` | 牌局记录 |
| `R` | 规则 |
| `?` | 逢人配说明 |
| `Esc` | 清空选择 / 关闭当前弹窗 |

## 规则说明

按通行的掼蛋规则：两副牌、对家搭档、红桃级牌是逢人配、进贡还贡抗贡、头游的队伍升级（双下升 3 级、头游加三游升 2 级、头游加末游升 1 级），打过 A 才算赢。

有两处和比赛规则不完全一样，是特意保留的：

- **级牌可以参与顺子、连对和钢板**，比如打 2 时 `23456` 是合法顺子；比赛规则里级牌不能进顺子。
- **逢人配可以补进同花顺**，比如 `♥2` 补成同花顺。

同一手牌有几种合法的理解时，默认按最强的打（比如 `♠A ♥2 ♠3 ♠4 ♠5` 默认当同花顺）；想按别的理解出，在「出牌」按钮旁的下拉里选。

## 自己运行

游戏本体是纯静态网页（原生 JavaScript，没有框架、没有第三方依赖），Node 服务器也不需要安装任何包。

```sh
git clone https://github.com/wpsfox/guandan.git
cd guandan
node server/server.js            # 开局域网房间：http://127.0.0.1:5278/
# 或者直接用浏览器打开 src/web/index.html 单机玩
```

Windows / Linux 客户端用 Electron 打包（需要 Node.js 18 以上）：

```sh
npm install
npm start                         # 开发模式运行
npm run selftest                  # 自检：首页 → 开联机房间 → 入座 → 开单机牌局
npm run dist:win                  # 打 Windows 安装版和免安装版，输出在 dist-electron/
```

macOS 客户端是原生 Swift 外壳，需要 Xcode Command Line Tools：

```sh
zsh scripts/build-app.sh          # 打包 dist/掼蛋.app 和 dist/掼蛋-macOS.zip
GUANDAN_DIAGNOSTICS=1 open dist/掼蛋.app   # 排查问题：打开网页检查器，网页的 console 输出转到系统日志
```

### 测试

```sh
node tests/hand.js                # 拆牌
node tests/stack.js               # 立体理牌的分列和顺序
node tests/autoplay.js            # 四个电脑玩家打满 120 场，检查非法出牌和卡死
node tests/regressions.js         # 规则和电脑决策的定点回归
node tests/hint.js                # 出牌提示（约半分钟）
node tests/online.js              # 联机牌桌
node tests/server.js              # Node 服务器（要一分多钟）
node tests/net.js                 # 断线重连
zsh scripts/test-embedded-server.sh   # macOS App 里的内置服务器（需要 swiftc）
```

下面两个要在无头 Chrome 里跑，需要 **Node.js 22 以上**和 Chrome（可以用 `--chrome` 指定路径）：

```sh
node scripts/ui-drag.mjs all      # 用真实鼠标 / 触摸事件回归拖拽选牌
node scripts/ui-shot.mjs          # 截图 + 报错检查
```

## 目录结构

```
src/web/            游戏本体：页面、样式、规则引擎、电脑玩家、联机客户端
  js/engine.js      规则引擎：牌型、大小、进贡还贡、升级
  js/ai.js          电脑玩家
  js/hand.js        拆牌：把一手牌拆成最少的几手
  js/hint.js        出牌提示
  js/table.js       联机牌桌：座位、开局、推进牌局、有人掉线时怎么办
  js/host.js        房间接口：页面和服务器之间的约定
  js/net.js         联机连接层：怎么和服务器说话、断了怎么重连
  js/ui.js          界面和交互
server/server.js    联机服务器（Node）
src/mac/            macOS 客户端外壳（Swift）：窗口 + 内置服务器，跑的是同一套牌桌代码
desktop/            Windows / Linux 客户端外壳（Electron）
tests/              自动测试
scripts/            打包和无头浏览器界面检查工具
docs/screenshots/   截图
```

## 版权

本项目暂未指定开源许可证，代码和素材版权归作者所有。欢迎下载游玩；如需转载、修改后再发布或用于商业用途，请先联系作者。
大小王牌面图片来自 Wikimedia Commons（CC0），头像为原创。
