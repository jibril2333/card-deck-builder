# DCG Deck Builder

数码宝贝卡牌游戏(Digimon Card Game)的卡牌检索与卡组构筑网站。卡牌数据由镜像自行抓取,存在本地 SQLite;卡组、收藏等用户数据单独存放。

## 主要功能

- **卡牌检索** — 多条件筛选(颜色、等级、费用、稀有度、卡包等);中日英搜索;异画版本切换。
- **卡组管理** — 三种模式:
  - **浏览** (browse):只读,看卡组成型。
  - **组建** (build):±/输入框改卡数,设置封面,即时响应(`useOptimistic`)。
  - **购买** (purchase):记录已买几张,显示缺口、进度条、凑齐徽标。
- **导入 / 导出** — 兼容 digimoncard.io / DCGO / Project Drasil 文本格式;digimoncard.io URL 格式导出。
- **价格追踪** — 每张卡可记录预期价格,卡组面板汇总未购卡总价;单卡页显示两家店的价格走势,主力卡组缺的卡降价时可推送到手机。
- **多卡组缺卡汇总** — 选择多个卡组,合并显示还缺多少张哪些卡。
- **自动备份** — 用户数据持续备份到本地目录或 Cloudflare R2,另有每小时和每日快照。
- **三种语言** — 界面与卡牌同步切换中文、日文、英文。

## 用镜像运行

```bash
docker run -d --name card-deck-builder --init --restart unless-stopped \
  -p 3001:3001 \
  -e CDB_REFRESH_IN_CONTAINER=1 \
  -v card-deck-builder:/app/data.nosync \
  ghcr.io/jibril2333/card-deck-builder:latest
```

打开 `http://localhost:3001`。数据库在第一次启动时自动创建。

**卡表自动更新默认关闭,需要设置 `CDB_REFRESH_IN_CONTAINER=1` 才会开启。** 开启后,新装的网站会立即
开始抓取卡表,全部完成约需 1.5 小时;之后默认每周一 04:30 更新,时间在「设置 → 自动更新」中修改。
不设置时网站可以打开,但没有卡牌。

| 环境变量 | 作用 | 默认值 |
|---|---|---|
| `CDB_REFRESH_IN_CONTAINER` | 设为 `1` 开启卡表自动更新 | 关闭 |
| `CDB_INSECURE_COOKIES` | 设为 `1` 允许通过 `http://` 登录,仅用于没有 HTTPS 的内网 | 关闭 |
| `CDB_ADMIN_EMAILS` | 管理员邮箱,逗号分隔 | 无 |
| `CDB_ADMIN_PASSWORD` | 首个管理员账号的密码 | 随机生成 |
| `CDB_BOOTSTRAP_ADMIN` | 设为 `off` 不创建首个管理员账号 | 创建 |
| `TZ` | 日志、每日备份和价格走势所用的时区 | UTC |

- 数据目录必须在 Linux 主机的本地磁盘或 Docker 命名卷上。放在 NFS、SMB,或 macOS / Windows 的
  目录挂载上会损坏数据库。
- 本地备份默认与数据放在同一个卷中。建议另挂一个卷到 `/app/backups`,备份会改存到那里。
- NAS 上使用的 compose 模板见 `docker-compose.nas.yml`。

### 第一次登录

没有任何账号时,网站会自动创建一个管理员,并把密码打印在日志中(`docker logs card-deck-builder`):

```
  ┌─────────────────────────────────────────────
  │ 已创建管理员账号(仅此一次)
  │   邮箱:admin@localhost
  │   密码:xxxxxxxxxxxxxxxx
  │ 此密码不会再次显示,登录后可在「设置」中修改。
  └─────────────────────────────────────────────
```

密码随机生成,没有固定的默认密码。使用 `CDB_ADMIN_PASSWORD` 指定密码时,日志中不打印。

其他用户注册需要邀请码,每个邀请码只能使用一次:

```bash
docker exec card-deck-builder node /app/scripts-dist/invite.js --base https://decks.example.com
```

`CDB_ADMIN_EMAILS` 中的邮箱注册后即为管理员。更新、通知、备份等设置只对管理员显示。

### 忘记密码

用 Passkey 登录后,可在「设置 → 修改密码」中设置新密码,不需要填写当前密码。没有 Passkey 时,由管理员
在主机上重置,新密码只显示一次:

```bash
docker exec card-deck-builder node /app/scripts-dist/reset-password.js <邮箱>
```

### 显示在 Homepage 上

镜像自带 [Homepage](https://gethomepage.dev) 的分组、名称和图标标签,会自动出现在同一台
Docker 主机的 Homepage 上。点击后打开的网址由部署方设置:在容器上加标签
`homepage.href`;其余标签写在容器上时会覆盖镜像里的值。

## 从源码运行

需要 Node.js 22。数据库不在仓库中,先创建,再抓取卡表:

```bash
npm install
npm run init-db          # 创建数据库;不会覆盖已有的
npx tsx scripts/refresh-daemon.ts --once cards sets text art keywords rulings restrictions   # 约 20 分钟
npx tsx scripts/refresh-daemon.ts --once prices   # 价格,约 1 小时
npm run dev              # localhost:3000
```

数据放在项目内的 `data.nosync/`。需要放在别处时,复制 `.env.example` 为 `.env.local` 并修改路径。

| 命令 | 作用 |
|---|---|
| `npm run build` / `npm start` | 生产构建 / 启动生产服务器 |
| `npm run lint` | ESLint |
| `npm test` | 单元测试(vitest) |
| `npm run e2e` | 浏览器测试(Playwright),使用临时数据库 |

## 数据

| 文件 | 内容 | 来源 |
|---|---|---|
| `digimon.db` | 卡牌、译文、裁定、禁限表、价格 | 自动抓取 |
| `digimon-user.db` | 账号、卡组、收藏、手填价格 | 用户输入,自动备份 |

除价格走势外,`digimon.db` 可以随时重新抓取。每日快照位于
`data.nosync/backups/digimon-user/<YYYY-MM-DD>.db`,恢复方法:

```bash
npx tsx scripts/restore-user-db.ts --game digimon \
  --source data.nosync/backups/digimon-user/2026-05-26.db --dry-run   # 去掉 --dry-run 后执行
```

当前数据库已有数据时,另加 `--force`(覆盖)或 `--merge`(合并,已存在的行不变)。

## 技术栈

Next.js 16(App Router、Server Actions)、React 19、better-sqlite3、Tailwind CSS 4、TypeScript、
vitest、Playwright。

开发约定见 [AGENTS.md](AGENTS.md),各部分的细节见 [docs/](docs)。
