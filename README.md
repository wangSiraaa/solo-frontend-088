# 中环广场 · 中庭导览大屏 + 排期审核端（单机版）

面向大型商业广场中庭电子导览屏的商户海报主题定制系统。内置 **48 个商户展位**与启服时动态铺齐的海报素材；
在开放门店外观定制的同时，死守三条底线：

1. **应急逃生标识在任意坐标探测下稳固置顶，绝不被盖住**；
2. **对外域图片与字体零网络请求**（CSP + 白名单 + 运行时守卫三重保证）；
3. **相邻门店的文字色彩与排布丝毫不受波及**（参数表白名单 + 样式作用域 + 快照比对）。

另含独立的**排期审核端**：按「展位代号 + 海报修订指纹」核验消防通道查验记录与营业执照时效，
消防未过或执照失效立即退回，手续齐全的邻铺照常上屏；同一展位改版携带新指纹入账，
早先排期单进入**仅追加哈希链台账**永久封存、禁止涂改。

> 零第三方运行时依赖：Node.js ≥ 18 内置 `http`/`crypto` 即可启动；前端为原生 ES Module，无构建步骤。

---

## 快速开始

```bash
# 启动单机服务（默认 http://127.0.0.1:8080）
npm start
#   大屏导览墙 : http://127.0.0.1:8080/
#   排期审核端 : http://127.0.0.1:8080/review.html

# 全量自动化核验（53 项 Node/HTTP/安全/预算断言；若本机装有 Playwright 会自动追加真实浏览器实测）
npm run verify
```

可选环境变量：`PORT`（默认 8080）、`HOST`（默认 127.0.0.1）、`MALL_DATA_DIR`（默认 `./data`，台账 `ledger.jsonl` 落盘于此，已 gitignore）。

真实浏览器指标为可选项。若本机已安装 Playwright（`node_modules/playwright` 或设置 `PLAYWRIGHT_MODULE` 指向其入口），
`npm run verify` 会自动用 Chromium 跑坐标探测、攻击回放、12 轮刷新计时、堆涨、邻铺快照、抓包审计与两端 UI 链路；
未安装时该部分输出 `[SKIP]`，不影响 54 项断言中的其余检查。也可单独运行：

```bash
node test/browser-check.mjs http://127.0.0.1:8080
# 自定义 Chromium 可执行文件/库路径时：
CHROMIUM_EXECUTABLE=/path/to/chrome CHROMIUM_LD_LIBRARY_PATH=/path/to/lib node test/browser-check.mjs
```

---

## 工程路径取舍（题目中的两条路径，本系统如何落地）

| | 路径 A：有限预设参数表（**生产采用**） | 路径 B：规则净化 + 隔离容器（**仅调试套件实验**） |
| --- | --- | --- |
| 开放能力 | 10 套 curated 配色主题、字重 5 档、圆角 6 档、外边距 5 档、内边距 5 档 | 任意样式规则经扫描/净化器过滤后注入 Shadow DOM 隔离笼 |
| 任意 CSS 语法 | **不存在**：门店只提交枚举参数，服务端 `validatePreset` 拒绝未知键/越界值/注入串，样式文本由常量拼出 | 扫描四类违规特征（全屏绝对定位、超高 z-index、外域链接、跨格选择器）+ 隐藏安全标识；净化器剥离危险属性/远程资源/跨格规则并收敛选择器作用域 |
| 风险与开销 | 从根源消除样式语法风险；48 格纯字符串渲染，实测单轮 max **3.2ms**；首屏脚本图 **32.4 KiB**（预算 128 KiB） | 自由度高但 48 份并行隔离抬升耗时/内存/穿透维护成本，故不进入生产大屏，只在点击「海报装修」后**懒加载**的调试套件中供核验与演练 |

两条路径共用同一套三条底线与同一批实测指标。生产大屏永远只渲染路径 A 的白名单结果；
8 份历史违规样式草稿（含 B07 味述餐厅事故样本：全屏 `fixed + z-index:2147483647` 盖层、外域封面图与远程字体、
隐藏 `.exit-sign`、跨格把 B08 纸间书店标题染成洋红）仅作为**源档样本**由 `/api/drafts` 同源提供给懒加载套件与核验脚本，
大屏主脚本不请求、不解析、不注入它们。

---

## 目录结构

```
.
├── package.json                # 零依赖脚本：start / verify
├── server/
│   ├── server.js               # 零依赖 HTTP：静态托管 + API + 安全响应头/CSP + 台账重放
│   ├── seed.js                 # 启服源档：48 展位、48 份 SVG 素材、消防/执照记录、8 份违规草稿
│   ├── ledger.js               # 仅追加 JSONL + SHA-256 哈希链（封存单不可改/删）
│   ├── review-service.js        # 代号+指纹查验、四项规则、审核队列（旧态迟滞消费）、批量独立判定
│   └── selfcheck.js            # 四项查验端到端自检（独立内存台账，不污染正式台账）
├── public/
│   ├── index.html              # 大屏入口（精简导览墙 + 常驻安全标识层 + 装修按钮）
│   ├── review.html             # 排期审核端
│   ├── assets/
│   │   ├── css/screen.css      # 48 格墙 + #safety-layer（z-index:2147483647）
│   │   ├── css/review.css
│   │   ├── css/studio.css       # 调试套件样式（随 studio.js 懒加载注入）
│   │   └── js/
│   │       ├── shared/         # hash(指纹) / preset(白名单) / scan(扫描+净化) / art(SVG 素材) / netguard / dom-util
│   │       ├── screen/main.js  # 大屏入口（首屏脚本图 7 模块 ≈ 32.4KiB）
│   │       ├── screen/wall.js  # 48 格渲染、试妆、邻铺快照与 diff
│   │       ├── screen/safety.js# 坐标探测、max-z 攻击回放、3s 常驻守护
│   │       ├── screen/metrics.js # 刷新计时 + performance.memory 堆涨
│   │       ├── review/review.js
│   │       └── debug/studio.js # 懒加载调试套件（动态 import，约 26KB）
├── test/
│   ├── verify.mjs              # 54 项核验编排（静态审计/单元/HTTP 四场景/台账/可选浏览器）
│   └── browser-check.mjs       # Playwright 真实浏览器指标与两端 UI 链路
└── data/                       # 运行期台账（gitignore，版本库仅留源档）
```

---

## 三条底线的实现与证据

### 1. 应急标识稳固置顶

- `#safety-layer` 为根级 `position:fixed; inset:0; z-index:2147483647`，自身形成最高堆叠上下文；
  顶部 3 个「安全出口 EXIT」发光标识 + 左右边缘各 3 个疏散箭头，共 **9 个 `[data-safety-marker]`**。
- `#wall` 仅 `z-index:1` 且自身形成堆叠上下文：即便 booth 内注入事故同款
  `position:fixed; inset:0; z-index:2147483647` 攻击层（调试套件「攻击回放」会真实注入），
  也被限制在墙的堆叠层内，无法越过根级安全层。
- `test/browser-check.mjs` 对每个标识做中心/内缩/确定性随机落点 + 全视口 20–24px 网格探测，
  用 `document.elementsFromPoint` 断言栈顶属于安全标识；并每 3 秒常驻复核，HUD 实时读数。
  实测：**密集探测 185–205 个坐标 0 失败；攻击回放后 0 失败且攻击层已移除**。

### 2. 外域请求归零

- 所有海报素材是 `shared/art.js` 由种子参数确定性生成的**内联 SVG data-URI**；图标为页面内 SVG `<symbol>`；
  字体仅用系统字体栈（不加载任何 webfont）。
- 服务端对所有响应下发严格 CSP：
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
  另有 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`X-Frame-Options: DENY`。
- 大屏入口最先安装 `netguard`：包装 `fetch`/`XHR`/`Image.src` 拦截非同源请求并计数，
  并用 `PerformanceObserver` 与资源时序留痕。
- 静态审计扫描 `public/` 全部 html/js/css：除 SVG 命名空间 `www.w3.org` 与本机基址外**无任何外域 URL/加载点**；
  浏览器抓包（Playwright 全量 request 事件，跨大屏+审核端+调试套件共 32 请求）：
  **外域请求 0、失败请求 0，netGuard 外域计数 0**。

### 3. 邻铺样式与排布互不波及

- 生产路径没有任何商户 CSS 进入文档：卡片内联样式只由 `cardStyleText(validatePreset(preset))` 生成，
  插值全部来自常量主题表与枚举数字；`position/z-index/url/@import/未知键` 在参数表层即被拒绝（核验含 7 组注入攻击用例）。
- 每张卡片样式作用域天然独立（内联样式 + 各自 CSS 变量），无跨格选择器面。
- 调试套件「邻铺快照」对全部 48 格采集 `color/weight/fontSize/radius/background/rect`，
  对 B07 做换肤试妆后 diff：实测**变化格恰好只有 `["B07"]`**，其余 47 格颜色与版位零变化，随后自动撤销试妆。
- 路径 B 净化笼在 Shadow DOM 内渲染净化后的 B07 规则并做笼内坐标探测（PASS），
  跨格规则与安全标识规则整条丢弃、7 项危险处置被移除。

### 性能预算（1920×1080，Chromium 131 / arm64 实测）

| 指标 | 预算 | 实测 |
| --- | --- | --- |
| 首屏入口脚本图（7 个静态模块，原始字节合计） | ≤ 128 KiB | **32.4 KiB** |
| 首屏初始脚本 | 仅精简导览墙所需 7 模块 | main/netguard/wall/safety/metrics/preset/art |
| 调试套件 | 点击后懒加载 | studio.js 26.1KB + scan.js 10.3KB + hash.js 1.3KB（动态 import） |
| 48 格整墙刷新单轮 | ≤ 180 ms | max **3.2 ms**（12 轮；Node 字符串层 max 0.89ms） |
| 单轮切屏堆涨（performance.memory） | < 10 MB | max **0.444 MB**（总堆 2.7→3.0MB） |

---

## 排期审核端与四项查验

审核端（`/review.html`）支持按代号/店名/业态搜索 48 展位，查看海报修订历史（全指纹、参数摘要、时间、封存单数）、
消防记录与执照有效期，选择任一修订指纹执行查验，或把旧指纹加入内存审核队列后「消费队首」模拟迟滞消费；
右栏提供一键「四项查验端到端自检」、任务队列与只读封存单表。

服务端规则（`server/review-service.js`）：

- **海报修订**：装修保存只接受白名单参数 → 修订版本号 +1，指纹 = `SHA-256(规范化{code,rev,preset,note,createdAt})`；
  新指纹追加 `revision-added` 事件，旧修订永久保留。
- **旧态迟滞消费**：查验指纹若不是展位当前最新指纹，返回 `STALE / REVISION_SUPERSEDED`，不生成排期单
  （核验复现：B08 旧指纹先封存一单 → 改版 → 旧指纹入队并延迟消费 → 判 stale，旧指纹仍只对应最初那张单）。
- **消防未过**：以最近消防查验记录为准，`result!=pass` 或记录超过 180 天 → `FIRE_NOT_PASS / FIRE_RECORD_STALE` 立即退回。
  种子场景：**B07 味述（样式层遮挡逃生箭头+通道堆物）、B12 炙岩铁板烧、B33 光脚丫母婴**。
- **执照过期**：`validTo < 今日` → `LICENSE_EXPIRED` 立即退回。种子场景：**B29 植萃护肤（2026-10-26 到期）、B41 星幕影院（2026-11-24 到期）**。
- **邻铺独立**：批量接口逐项判定，任一失败不连坐；核验批量 7 展位中 B01/B02 通过、5 个问题展位分别退回。

### 台账封存

`data/ledger.jsonl` 为仅追加 JSONL，每条事件含 `seq/ts/type/payload` 与 `hash = SHA-256(prevHash + 稳定序列化(body))`；
启动重放并校验链条，链断即拒。排期单 `order-sealed` 事件含该指纹对应的**白名单预设快照**、上屏档与封存时间；
服务端无任何 PUT/PATCH/DELETE 路由（对订单的 DELETE 返回 405 `ORDER_SEALED_IMMUTABLE`）。
核验中捕获旧单事件原始行，在全部场景操作后逐字比对仍存在、旧单 JSON 快照不变、独立 `new Ledger(path)` 重放链通过。

`GET /api/selfcheck` 在**独立内存台账**中跑完五项步骤（修订封存、迟滞消费、消防、执照、邻铺批量），
返回每步证据与 `allPass`，审核端「运行自检」按钮调用它，不污染正式台账。

---

## HTTP API 摘要

| 方法/路径 | 说明 |
| --- | --- |
| `GET /api/health` | 服务状态、48/48/8 计数、台账链校验 |
| `GET /api/booths` | 大屏精简视图（当前指纹+安全预设+同源素材+合规摘要） |
| `GET /api/drafts` | 8 份违规草稿源档（仅懒加载套件/核验使用） |
| `GET /api/booths/:code` | 展位全量详情：修订史、完整消防/执照、该展位封存单 |
| `POST /api/booths/:code/revisions` | 白名单装修保存 → 新修订+新指纹（非法参数 400） |
| `POST /api/review/evaluate` | `{boothCode, fingerprint}` 核心查验 → 通过出封存单 / stale / rejected |
| `POST /api/review/batch` | 批量逐项查验 |
| `POST /api/review/enqueue` / `POST /api/review/consume/:taskId` / `GET /api/review/queue` | 审核队列与迟滞消费 |
| `GET /api/orders` / `GET /api/orders/:id` | 封存单只读列表/详情 |
| `GET /api/ledger/verify` | 哈希链校验 |
| `GET /api/selfcheck` | 四项查验隔离自检报告 |

所有 API 响应带 `Cache-Control: no-store` 与安全头；静态文件做了路径穿越归一化防护。

---

## 核验结果（本次交付实测）

`node test/verify.mjs` → **通过 54/54，失败 0**，报告写入 `test/.verify-report.json`（gitignore）。覆盖：

- 入口脚本图体积 ≤128KiB；public 无未授权外域引用/加载点；首页不直接引用调试套件；CSP 头存在；
- 白名单 1 个合法 + 7 组注入拒绝；安全样式文本无危险语法；
- 8 份草稿的四类违规特征（含 B07 全量六码）全部命中；净化器输出无高危残留且再扫描干净；
- 48 张卡片 HTML 与渲染计时；
- 黑盒启服（临时 `MALL_DATA_DIR` + 随机端口）：四项查验场景、旧单逐字封存、哈希链独立重放、
  DELETE 405、批量互不连坐、非法修订 400、`/api/selfcheck` 全过；
- 真实 Chromium（1920×1080）：坐标/攻击探测 0 失败、刷新 max 3.2ms、堆涨 0.444MB、
  邻铺 diff 仅 B07、32 个网络请求全同源零失败、调试套件与审核端自检真实 UI 链路通过、控制台零错误。
