<p align="center">
  <img src="public/icons/icon-192.png" width="80" height="80" alt="小小复习家应用图标">
</p>
<h1 align="center">小小复习家</h1>
<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a></p>
<p align="center"><strong>孩子在纸上写，家长一起批改，应用安排下一次复习。</strong></p>
<p align="center">
  <a href="#快速开始">快速开始</a> · <a href="#一轮默写">一轮默写</a> · <a href="#复习规则">复习规则</a> · <a href="docs/deployment.md">部署指南</a>
</p>
<p align="center">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-16756f?style=flat-square">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/Database-PostgreSQL-336791?style=flat-square">
  <img alt="可安装的网页应用" src="https://img.shields.io/badge/Web-PWA-5a469d?style=flat-square">
  <a href="https://github.com/yugaofei/word-review/actions/workflows/image.yml"><img alt="测试与发布" src="https://github.com/yugaofei/word-review/actions/workflows/image.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/yugaofei/word-review/pkgs/container/word-review"><img alt="GHCR 镜像" src="https://img.shields.io/badge/GHCR-linux%2Famd64-1465aa?style=flat-square"></a>
</p>

![家庭英语默写应用的学习首页和句子练习页](docs/preview.png)

小小复习家是一款可以自己部署的家庭英语默写应用。把孩子这周学的词句录进去，每天打开就能看到该复习的内容。写到一半忘了拼法，可以先听一遍发音，再试着写下来。

## 快速开始

使用 Docker 可直接拉取[签名镜像](https://github.com/yugaofei/word-review/pkgs/container/word-review)。请先按[部署指南](docs/deployment.md)配置 PostgreSQL 和登录口令。

```sh
docker pull ghcr.io/yugaofei/word-review:latest
```

### 从源码运行

准备好 Node.js 24 和一个空的 PostgreSQL 数据库，然后在终端运行以下命令。

```sh
git clone https://github.com/yugaofei/word-review.git
cd word-review
npm ci
cp .env.example .env
```

在 `.env` 中填好数据库连接、孩子口令、家长口令和会话密钥。第一次体验可设置 `SEED_DEMO=true`，应用只在空库中添加示例。详见[配置说明和 Docker 部署](docs/deployment.md)。

```sh
node --env-file=.env src/server.js
```

打开 [localhost:3000](http://localhost:3000/)，进入家长模式添加内容，或用孩子模式开始练习。

## 一轮默写

| 1 · 查看今日任务 | 2 · 看中文写英文 | 3 · 一起批改 |
| :---: | :---: | :---: |
| [![首页](docs/home.png)](docs/home.png) | [![句子默写](docs/practice.png)](docs/practice.png) | [![逐题批改](docs/marking.png)](docs/marking.png) |
| 每天最多 15 题，完成后可加练 | 英式与美式发音可切换，也可慢速重听 | 一轮写完才显示答案，按实际情况逐题评分 |

以上截图使用演示数据。点击图片可查看大图。

在家长模式下，按单元批量添加单词、短语和句子。每行一项，第三列备注可以省略。

```text
butterfly | 蝴蝶 | a blue butterfly
sing in the tree | 在树上唱歌
The bird sings in the tree. | 小鸟在树上唱歌。
```

## 复习规则

复习间隔分为 **1、3、7、14、30、60、90 天**七档。每道题单独记录进度。比如今天第一次默写 `butterfly`，完整写对后 3 天再见，漏写一个字母则明天再练。

| 这次写得怎么样 | 下次安排 |
| --- | --- |
| 没写出来 | 回到第一档，明天再练 |
| 有小错误 | 退一档，明天再练 |
| 全部写对 | 前进一档 |
| 又快又准 | 前进两档，最长间隔 90 天 |

默写时听过提示，最高可评为「全部写对」。批改时重听不影响评分。发现评错了，可在最近 20 轮记录中更正，应用会重新计算这道题的复习进度。

周末每轮最多 25 题，优先回顾本周错题和薄弱内容。手机和平板都可以使用，iPad 用户还可以从 Safari 添加到主屏幕。

## 开发与数据

- [部署指南](docs/deployment.md)涵盖运行配置、Docker、发音资源和数据迁移。应用需要后端和数据库，练习与提交需要联网。
- `npm test` 运行间隔算法和评分测试，不需要数据库。[复习算法](src/scheduler.js)和[评分逻辑](src/review-policy.js)可以独立阅读。
- 仓库不含家庭题库、学习记录、私人音频或登录凭据。自建站点请保持登录验证开启。
