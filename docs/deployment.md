# 部署小小复习家

[返回首页](../README.md) · [环境变量模板](../.env.example) · [容器构建文件](../Dockerfile)

## 1. 准备数据库和配置

为每个家庭使用独立的 PostgreSQL 数据库。应用首次运行会创建表和索引，因此数据库用户需要在目标库中拥有对应权限。不要使用数据库超级用户。

将项目根目录的 `.env.example` 复制为 `.env`，填写下列选项。PowerShell 用户可运行 `Copy-Item .env.example .env`。

| 变量 | 用途 |
| --- | --- |
| `DATABASE_URL` | 格式为 `postgresql://用户名:密码@主机:5432/数据库名`，口令中的特殊字符需做 URL 编码 |
| `CHILD_PIN`、`ADMIN_PIN` | 分别设置孩子和家长口令，使用不同的值 |
| `SESSION_SECRET` | 用下面的命令生成随机会话密钥，轮换后需要重新登录 |
| `AUTH_DISABLED` | 默认 `false`。开启后访客拥有家长权限，请勿在公网开启 |
| `SEED_DEMO` | 默认 `false`，设为 `true` 后只在空库写入少量示例 |
| `PORT`、`BASE_PATH` | 默认端口 `3000`，根路径留空，也支持 `/review` |
| `TZ` | 默认使用 `Asia/Shanghai`，请同时核对数据库日期和时区 |

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## 2. 运行服务

本地开发使用 Node.js 24。安装并启动后访问 <http://localhost:3000/>。

```sh
npm ci
npm test
node --env-file=.env src/server.js
```

也可以用 Docker 启动。确保容器能访问数据库主机，容器内的 `localhost` 指向容器本身。下例只向本机开放端口，生产环境请在反向代理上配置 HTTPS，以便浏览器保存安全会话 Cookie。

```sh
docker build -t word-review .
docker run -d --name word-review --restart unless-stopped --env-file .env -p 127.0.0.1:3000:3000 word-review
```

如果使用 `/review` 前缀，请保留该前缀并访问 `/review/`。iPad 用户可在 Safari 里选择「分享 → 添加到主屏幕」。离线缓存只覆盖应用外壳，提交练习需要连接服务器。

## 3. 语音与数据迁移

浏览器会尝试使用设备提供的英语语音。固定音色需要另外准备 MP3。文件名由英文原文 UTF-8 字节的 SHA-256 前 24 个十六进制字符、口音和扩展名组成，例如 `<hash>-en-gb.mp3`。音频位于 `public/voices8/`，每个片段的可选语速由 `public/tempo.js` 导出。音频属于学习资料，请勿将带有家庭内容的镜像上传到公共仓库。

迁移时请分别保存 PostgreSQL 数据、私有配置和自备音频。使用 `pg_dump -Fc` 创建数据库归档，并在独立数据库中验证还原。部署前先确认数据库变更向后兼容，回退应用镜像不会撤销数据库写入。

## 4. 更新与检查

`npm test` 不依赖数据库。运行 `npm run test:visual` 前请启动应用，并将 `CHROMIUM_PATH` 设置为本地 Chromium 可执行文件路径。可通过 `APP_URL` 指定测试站点，截图输出在 `test-output/`。

自建部署可在主分支变更后依次执行测试、构建镜像和启动候选容器。先确认首页、数据库查询和音频可用，再切换流量。失败时恢复上一个容器。部署凭据应保存在自己的环境中。
