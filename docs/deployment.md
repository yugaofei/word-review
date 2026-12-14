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
image=ghcr.io/yugaofei/word-review:latest
docker pull "$image"
docker run -d --name word-review --restart unless-stopped --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --env-file .env -p 127.0.0.1:3000:3000 "$image"
```

如果使用 `/review` 前缀，请保留该前缀并访问 `/review/`。iPad 用户可在 Safari 里选择「分享 → 添加到主屏幕」。离线缓存只覆盖应用外壳，提交练习需要连接服务器。

## 3. 语音与数据迁移

浏览器会尝试使用设备提供的英语语音。固定音色需要另外准备 MP3。文件名由英文原文 UTF-8 字节的 SHA-256 前 24 个十六进制字符、口音和扩展名组成，例如 `<hash>-en-gb.mp3`。公开镜像不包含预生成音频或个人语速数据。可在运行时将音频目录只读挂载到 `/app/public/voices8`，将可信的语速模块只读挂载到 `/app/public/tempo.js`。静态资源可以通过网站访问，请勿在其中放入任何凭据或敏感内容。

迁移时请分别保存 PostgreSQL 数据、私有配置和自备音频。使用 `pg_dump -Fc` 创建数据库归档，并在独立数据库中验证还原。部署前先确认数据库变更向后兼容，回退应用镜像不会撤销数据库写入。

## 4. 更新与检查

`npm test` 不依赖数据库。运行 `npm run test:visual` 前请启动应用，并将 `CHROMIUM_PATH` 设置为本地 Chromium 可执行文件路径。可通过 `APP_URL` 指定测试站点，截图输出在 `test-output/`。

[发布工作流](../.github/workflows/image.yml)会测试合并请求。主分支的代码变更通过单元测试和 PostgreSQL 容器测试后，工作流会签名并发布 Linux AMD64 镜像。仅修改项目介绍或文档时跳过发布。`latest` 指向最近发布的镜像，`sha-<完整提交号>` 用于查找指定版本。

生产部署建议使用 Docker Buildx 和 Cosign 3，先核对[成功的发布记录](https://github.com/yugaofei/word-review/actions/workflows/image.yml)，再按摘要验签并拉取。以下命令适用于 Bash，请将 `revision` 替换为发布记录中的 40 位提交号。

```bash
set -euo pipefail
image=ghcr.io/yugaofei/word-review
revision='<完整提交号>'
digest=$(docker buildx imagetools inspect "$image:sha-$revision" --format '{{.Manifest.Digest}}')
cosign verify --certificate-identity 'https://github.com/yugaofei/word-review/.github/workflows/image.yml@refs/heads/main' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  -a "revision=$revision" "$image@$digest"
docker pull "$image@$digest"
```

启动时将上方 `docker run` 命令末尾的 `"$image"` 换成 `"$image@$digest"`。更新时先在临时端口确认首页、数据库查询和音频可用，再切换流量。失败时恢复上一个容器。部署凭据应保存在自己的环境中。
