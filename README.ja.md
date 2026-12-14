<p align="center">
  <img src="public/icons/icon-192.png" width="80" height="80" alt="小小复习家のアプリアイコン">
</p>
<h1 align="center">小小复习家｜親子で英語の書き取り</h1>
<p align="center"><a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <strong>日本語</strong></p>
<p align="center"><strong>ノートに書いて、親子で答え合わせ。次の復習日はアプリが決めます。</strong></p>
<p align="center">
  <a href="#はじめに">はじめに</a> · <a href="#練習の流れ">練習の流れ</a> · <a href="#復習のしくみ">復習のしくみ</a> · <a href="docs/deployment.md">導入ガイド（中国語）</a>
</p>
<p align="center">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-16756f?style=flat-square">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/Database-PostgreSQL-336791?style=flat-square">
  <img alt="ホーム画面に追加できるウェブアプリ" src="https://img.shields.io/badge/Web-PWA-5a469d?style=flat-square">
  <a href="https://github.com/yugaofei/word-review/actions/workflows/image.yml"><img alt="テストと公開" src="https://github.com/yugaofei/word-review/actions/workflows/image.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/yugaofei/word-review/pkgs/container/word-review"><img alt="GHCR イメージ" src="https://img.shields.io/badge/GHCR-linux%2Famd64-1465aa?style=flat-square"></a>
</p>

![小小复习家のホーム画面と英文の書き取り画面](docs/preview.png)

「小小复习家」は、自分のサーバーで使える家庭向けの英語学習アプリです。今週習った単語や英文を登録しておくと、毎日、その日に復習する問題が出ます。お子さんは中国語の意味を見て、英語を思い出しながらノートに書きます。つづりに迷ったら、イギリス英語やアメリカ英語の発音をヒントにできます。

アプリの表示言語は中国語（簡体字）です。以下では、操作の際に目印になる画面上の表記をかっこ内に示します。

## はじめに

Docker を使う場合は、[署名済みイメージ](https://github.com/yugaofei/word-review/pkgs/container/word-review)を取得し、[導入ガイド（中国語）](docs/deployment.md)に従って PostgreSQL とログイン情報を設定してください。

```sh
docker pull ghcr.io/yugaofei/word-review:latest
```

### ソースコードから起動する

Node.js 24 と空の PostgreSQL データベースを用意します。接続するユーザーには、テーブルとインデックスを作成する権限が必要です。

```sh
git clone https://github.com/yugaofei/word-review.git
cd word-review
npm ci
cp .env.example .env
```

`.env` に接続先の `DATABASE_URL` を記入します。`CHILD_PIN` と `ADMIN_PIN` にはそれぞれ異なる暗証番号を、`SESSION_SECRET` には十分に長いランダムな文字列を設定してください。`AUTH_DISABLED=false` のままにします。サンプル問題で試す場合は、初回起動前に `SEED_DEMO=true` と設定します。

```sh
node --env-file=.env src/server.js
```

[localhost:3000](http://localhost:3000/) を開きます。教材の登録には保護者モード（家长模式）、練習には子どもモード（孩子模式）を選びます。

## 練習の流れ

| 1 · 今日の書き取り（今日默写） | 2 · 発音のヒント（听提示） | 3 · 答え合わせ（一起批改） |
| :---: | :---: | :---: |
| [![ホーム画面](docs/home.png)](docs/home.png) | [![英文の書き取り](docs/practice.png)](docs/practice.png) | [![答え合わせ](docs/marking.png)](docs/marking.png) |
| 1 日の課題は最大 15 問。終わったら追加で練習できます。 | 英米の発音を切り替えたり、低速再生（慢速）で聞き直したりできます。 | 全問を書き終えてから答えを表示し、1 問ずつ採点します。 |

画面例にはサンプルデータを使っています。画像を選ぶと拡大できます。

保護者モードでは、単元ごとに単語・フレーズ・英文をまとめて登録できます。1 行に 1 問ずつ、英語、中国語の意味、任意のメモを `|` で区切って入力します。

```text
butterfly | 蝴蝶 | a blue butterfly
sing in the tree | 在树上唱歌
The bird sings in the tree. | 小鸟在树上唱歌。
```

## 復習のしくみ

復習の間隔は **1・3・7・14・30・60・90 日** の 7 段階です。問題ごとに次の復習日が決まります。たとえば、初めての問題で `butterfly` を正しく書けたら次は 3 日後、1 文字抜けていたら翌日にもう一度練習します。

| 書き取りの結果 | 次の復習 |
| --- | --- |
| 書けなかった（没写出来） | 最初の段階に戻り、翌日に練習します。 |
| 少し間違えた（有小错误） | 1 段階戻り、翌日に練習します。 |
| 正しく書けた（全部写对） | 1 段階進みます。 |
| すぐに正しく書けた（又快又准） | 2 段階進みます。最長で 90 日後に復習します。 |

書き取り中に発音のヒントを聞いた場合、最高評価は「正しく書けた」です。答え合わせのときは、何度聞いても評価に影響しません。直近 20 回の練習記録から採点を訂正すると、その問題の復習日が再計算されます。

週末は、その週に間違えた問題や苦手な問題を優先して、1 回に最大 25 問まで練習できます。iPad では Safari の共有メニューから「ホーム画面に追加」を選べます。

## 開発とデータ管理

- サーバーとデータベースが必要です。練習と結果の送信には通信が必要です。Docker、音声ファイル、データ移行については[導入ガイド（中国語）](docs/deployment.md)をご覧ください。
- `npm test` で[復習間隔の計算](src/scheduler.js)と[採点ルール](src/review-policy.js)をテストできます。テストにはデータベースは不要です。
- 家庭で登録した教材、学習履歴、専用の音声ファイル、ログイン情報はリポジトリに含まれません。運用時はログイン認証を有効にしてください。
