# 日和 Hiyori 公开部署指南

适用于一台 Linux 服务器、一个独立域名和一个应用实例。使用 Docker Engine、带 `--wait` 的 Docker Compose v2.20+、Python 3 和 curl。在完整源码根目录操作。Caddy 直连访客，自动管理 TLS 证书，把网页和 API 转发给同一个只读、非 root 应用容器。问答和判定默认使用规则和模板，部署配置不传递外部模型密钥。

## 先在本机演练

使用空闲的 TCP 80、443 端口。示例只绑定本机回环地址。请在独立测试机上进行，避免覆盖同名生产项目。确保当前终端未导出覆盖示例的 `HIYORI_*` 变量。

```sh
docker compose --env-file .env.example config -q
docker compose --env-file .env.example up --build -d --wait --wait-timeout 90
docker compose --env-file .env.example ps
```

首次启动时等待 Caddy 完成本地签发。仅将测试用根证书传给检查程序。

```sh
cert_dir=$(mktemp -d)
docker compose --env-file .env.example cp caddy:/data/caddy/pki/authorities/local/root.crt "$cert_dir/root.crt"
python3 -m pipelines.smoke localhost --ca-file "$cert_dir/root.crt"
docker compose --env-file .env.example down
```

检查程序用模拟数据验证 HTTP 跳转、TLS 证书、主屏幕清单与图标、离线脚本、四语制度出处、居住者判定、英文年金保费扣除问答的 SSE 事件和 POST 缓存策略。

## 生产服务器

1. 将独立子域名的 A 记录直连服务器公网 IPv4，开放 TCP 80 和 443。此配置只监听 IPv4，请清理指向其他地址的 AAAA 记录。站点使用根路径，Caddy 会为该域名启用 180 天的 HSTS。
2. 复制 `.env.example` 为 `.env`。首次发布时填写下表。环境文件由 Compose 读取，不随源码提交。
3. 确认官方来源检查、规则和四语验证通过。核对当年制度的金额、期限、材料、译文、隐私说明和运营方联系方式。若跨年度上线，先复核 2026 年规则及适用年度。

| 变量 | 生产取值 |
| --- | --- |
| `HIYORI_DOMAIN` | 真实域名，例如 `hiyori.example.org`，仅填主机名 |
| `HIYORI_BIND` | `0.0.0.0` |
| `HIYORI_RELEASE` | 每次构建使用唯一镜像标签，例如当前 Git 短提交号 |
| `HIYORI_PUBLIC_CONTACT` | 可公开的运营方名称与联系邮箱，写入前端隐私页，修改后重新构建 |
| `HIYORI_NET` | 空闲私有 /24 网段的前三段，默认 `172.30.240`。代理占用 .2，应用占用 .3 |

首次部署时，在代理启动前验证配置并构建镜像。确认目标域名、端口和镜像标签后再执行启动步骤。已有代理运行时，请使用下方「更新和回滚」中的校验命令。

```sh
docker compose config -q
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
docker compose build --pull app
```

## 启动与验收

```sh
docker compose up -d --wait --wait-timeout 90 --no-build
docker compose ps
docker compose logs --tail 50 caddy
```

等待公网证书签发完成，在外网终端从同一份源码运行下列检查，将示例域名替换成真实域名。

```sh
python3 -m pipelines.smoke hiyori.example.org
```

在 iPhone Safari 选择「分享 → 添加到主屏幕」。从主屏幕打开并完成一次模拟自查，检查隐私页、结果的日文出处和清单保存。首次联网浏览后，在飞行模式下重新打开已下载的制度，恢复网络再测试问答。切换主屏幕应用或清除浏览器数据前，请先导出本机档案。

## 更新和回滚

记录上次可用的镜像标签、代码版本与环境配置，保留该镜像。取新代码，更新 `HIYORI_RELEASE`。代理运行时，在现有容器内校验工作目录中的新配置，避免第二个容器占用同一固定地址。此命令使用运行中的 Caddy 版本和域名。

```sh
docker compose config -q
docker compose exec -T caddy caddy validate --config - --adapter caddyfile < Caddyfile
docker compose build --pull app
```

校验通过后重复「启动与验收」。若改过 Caddyfile，在验收前执行 `docker compose up -d --force-recreate --no-deps caddy` 重新加载。单实例替换期间可能短暂中断。

若新应用验收失败，先把 `.env` 中的 `HIYORI_RELEASE` 恢复到上次可用标签。若代理或编排配置也有变更，先还原对应版本，再执行以下命令。使用同一个 Compose 项目名和证书卷。

```sh
docker compose up -d --no-build --pull never --wait --wait-timeout 90
docker compose ps
python3 -m pipelines.smoke hiyori.example.org
```

若恢复了 Caddyfile，也需按上文重建代理。浏览器联网后重新打开应用以更新离线缓存。服务端回滚不会恢复或迁移用户设备上的档案。

## 运行维护

- 容器健康检查请求实际首页。定期从外网检查 HTTPS 和证书有效期，发布后再运行全套检查。Docker 会重启异常退出的服务。若出现 `unhealthy`，用 `docker compose logs --tail 100 app caddy` 查看启动和证书错误，必要时回滚。
- 证书和私钥在 `certificates` 卷中。保护卷备份，停机使用 `docker compose down` 并保留卷。应用无服务端档案库。
- 仅 Caddy 发布端口，应用只信任该代理转发的地址。每个 IP 每分钟合计最多 90 次自查和问答。增加 CDN、负载均衡或多个实例时需重新核对来源地址与限流。默认关闭访问日志，容器日志滚动保留 3 份，每份最多 10 MB。
- 定期检查官方来源变更任务。出现差异时参考 README 的「更新依据」复核后再更新内容。
