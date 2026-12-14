# 小小复习家

给孩子练习英语默写的家庭应用。家长录入单词、短语和句子，孩子看中文在纸上默写，一轮写完后集中批改。程序根据每次的掌握情况安排下次复习。

## V8 功能

- 每日任务最多 15 题，完成后可加练。周末复习每轮最多 25 题。
- 支持英式和美式发音、常速和慢速重听。默写听过提示后，最高可评为「全部写对」。批改时重听不影响评分。
- 可查看学习统计、需要加强的内容和近期批改记录，修正评分后重算复习进度。
- 支持安装到 iPad 主屏幕。复习、提交和同步记录需要连接服务器。

## 本地运行

准备 Node.js 24、npm 和一个独立的 PostgreSQL 数据库。数据库用户需要有建表和创建索引的权限。首次启动时程序会自动初始化表结构。

1. 运行 `npm ci` 安装依赖。
2. 复制 `.env.example` 为 `.env`。填写 `DATABASE_URL`，格式为 `postgresql://用户名:密码@localhost:5432/数据库名`。特殊字符请使用 URL 编码。
3. 给 `CHILD_PIN` 和 `ADMIN_PIN` 设置不同的口令，用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 生成 `SESSION_SECRET`。保留 `AUTH_DISABLED=false`。空库可设置 `SEED_DEMO=true` 添加示例。
4. 运行 `node --env-file=.env src/server.js`，访问 <http://localhost:3000/>。

## 批量导入

在家长模式下进入内容管理，每行一条，以 `|` 分隔英文、中文和可选备注。

```text
apple | 苹果 | an apple
How are you? | 你好吗？
```

## 测试与部署

`npm test` 运行复习间隔和评分测试，无需连接数据库。可选的 `npm run test:visual` 需要先启动本地应用，并将 `CHROMIUM_PATH` 指向 Chromium 或 Chrome 的可执行文件。可用 `APP_URL` 指定测试地址。

应用使用 Express 提供页面和 API，需要持续运行的 Node.js 服务及 PostgreSQL。使用 Docker 时，可在项目根目录运行以下命令。请先将 `.env` 中的数据库主机改为容器可访问的地址。

```sh
docker build -t word-review .
docker run --rm --env-file .env -p 127.0.0.1:3000:3000 word-review
```

生产镜像启用了 Secure Cookie，请配置 HTTPS 反向代理。默认在网站根路径运行，也支持 `BASE_PATH=/review`。提交代码不会自动部署到服务器。

## 数据与音频

仓库保存应用源码、测试和示例配置。真实题库、复习历史和登录配置需单独备份。请勿提交数据库、口令、私钥或照片。

预生成音频和对应的个性化语速表独立保管。没有音频文件时，播放器会尝试使用设备上的英语语音。要恢复原有音色和语速，请在部署副本中放入配套的 `public/voices8/` 和 `public/tempo.js`，再构建镜像。请勿将含个人题库信息的资源推送到仓库。
