<p align="center">
  <img src="public/icons/icon-192.png" width="80" height="80" alt="Word Review app icon">
</p>
<h1 align="center">Word Review · 小小复习家</h1>
<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong> · <a href="README.ja.md">日本語</a></p>
<p align="center"><strong>Kids write on paper. Families check the answers together. The app schedules the next review.</strong></p>
<p align="center">
  <a href="#quick-start">Quick start</a> · <a href="#a-practice-session">A practice session</a> · <a href="#review-schedule">Review schedule</a> · <a href="docs/deployment.md">Deployment guide (Chinese)</a>
</p>
<p align="center">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-16756f?style=flat-square">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/Database-PostgreSQL-336791?style=flat-square">
  <img alt="Progressive web app" src="https://img.shields.io/badge/Web-PWA-5a469d?style=flat-square">
  <a href="https://github.com/yugaofei/word-review/actions/workflows/image.yml"><img alt="Test and publish" src="https://github.com/yugaofei/word-review/actions/workflows/image.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/yugaofei/word-review/pkgs/container/word-review"><img alt="GHCR image" src="https://img.shields.io/badge/GHCR-linux%2Famd64-1465aa?style=flat-square"></a>
</p>

![Dashboard and sentence practice in Word Review](docs/preview.png)

Word Review is a self-hosted app for families learning English. Add the words and sentences your child studied this week. Each day, the app picks which ones to practice. Your child reads a Chinese prompt and writes the English from memory. If they get stuck, they can listen to a hint in British or American English.

The app interface is in Simplified Chinese. In the screenshots below, the labels in parentheses match the buttons in the app.

## Quick start

For Docker, pull the [signed image](https://github.com/yugaofei/word-review/pkgs/container/word-review) and follow the [deployment guide (Chinese)](docs/deployment.md) to configure PostgreSQL and login credentials.

```sh
docker pull ghcr.io/yugaofei/word-review:latest
```

### Run from source

Start with Node.js 24 and an empty PostgreSQL database. The database user needs permission to create tables and indexes.

```sh
git clone https://github.com/yugaofei/word-review.git
cd word-review
npm ci
cp .env.example .env
```

In `.env`, set `DATABASE_URL`, choose different values for `CHILD_PIN` and `ADMIN_PIN`, and set `SESSION_SECRET` to a long random value. Keep `AUTH_DISABLED=false`. To try the app with sample items, set `SEED_DEMO=true` before the first launch.

```sh
node --env-file=.env src/server.js
```

Open [localhost:3000](http://localhost:3000/). Choose Parent mode (家长模式) to add material or Child mode (孩子模式) to practice.

## A practice session

| 1 · Daily review (今日默写) | 2 · Audio hint (听提示) | 3 · Check answers (一起批改) |
| :---: | :---: | :---: |
| [![Dashboard](docs/home.png)](docs/home.png) | [![Sentence prompt](docs/practice.png)](docs/practice.png) | [![Answer sheet](docs/marking.png)](docs/marking.png) |
| Up to 15 items a day, with optional extra practice. | Switch accents or tap 慢速 to listen more slowly. | Finish the whole set before revealing the answers. Rate each item separately. |

The screenshots use sample data. Select any image to enlarge it.

In Parent mode, import a lesson one line at a time. Put the English first, then the Chinese prompt and an optional note. Separate fields with `|`.

```text
butterfly | 蝴蝶 | a blue butterfly
sing in the tree | 在树上唱歌
The bird sings in the tree. | 小鸟在树上唱歌。
```

## Review schedule

Each item moves through seven intervals of **1, 3, 7, 14, 30, 60 and 90 days**. For example, spell `butterfly` correctly on the first try and it comes back in three days. Miss a letter and it comes back tomorrow.

| Rating | What happens next |
| --- | --- |
| Couldn’t write it (没写出来) | Return to the first stage and try again tomorrow. |
| Small mistake (有小错误) | Move back one stage and try again tomorrow. |
| Correct (全部写对) | Move forward one stage. |
| Quick and correct (又快又准) | Move forward two stages, up to 90 days. |

Listening to a hint while writing caps the rating at **Correct**. Listening while checking answers has no effect on the rating. You can correct a rating in the last 20 sessions, and the app will recalculate that item’s schedule.

Weekend sessions cover up to 25 items, prioritizing recent mistakes and items that need more practice. On iPad, open the app in Safari and choose **Add to Home Screen**.

## Development and data

- The app needs a server and a database. Practice and submission require a connection. See the [deployment guide in Chinese](docs/deployment.md) for Docker, audio files and data migration.
- Run `npm test` without a database to check the [scheduler](src/scheduler.js) and [rating rules](src/review-policy.js).
- The repository excludes family study sets, review history, private recordings and credentials. Keep authentication enabled on your server.
