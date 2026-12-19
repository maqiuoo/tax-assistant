# 日和 Hiyori

面向日本居民的中日韩英四语税务与福利自查 PWA。首批收录 2026 年度 16 个全国制度条目，日文制度名、出处、获取日期和适用年度可在详情中查看。判定由 Python 规则生成，分为可能符合、暂不符合和还差信息。最终请向官方窗口确认。

## 运行

单机 HTTPS 发布、域名设置、上线检查和回滚见[公开部署指南](DEPLOY.md)。本地开发可直接运行下方容器。

在仓库根目录执行以下命令，打开 http://localhost:8080 。

```sh
docker build -t hiyori .
docker run --rm -p 127.0.0.1:8080:8080 hiyori
```

iPhone 安装需要可访问的 HTTPS 站点。将反向代理指向容器的 8080 端口，使用站点根路径，关闭 SSE 缓冲和请求正文日志。用 Safari 打开站点，选择「分享 → 添加到主屏幕」。首次联网打开后可离线查看已下载的制度。问答和判定需要连接服务端。

反向代理部署时，入口代理应以实际客户端地址重写 `X-Forwarded-For`，并在运行容器时将 `FORWARDED_ALLOW_IPS` 设置为 Uvicorn 实际看到的可信代理 IP。若该地址为 `192.0.2.5`，在镜像名之前添加 `-e FORWARDED_ALLOW_IPS=192.0.2.5`。仅允许该代理连接后端。Uvicorn 默认只信任 `127.0.0.1`，未配置的代理会让所有访客共用每分钟 90 次的自查和对话额度。

## 开发与验证

使用 Python 3.12 和 Node.js 24。以下命令适用于 Linux 开发环境。

```sh
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
python -m pipelines.content
python -m pytest -q
python -m services.api.app.main
cd apps/web
npm ci
npm run types
npm test
npm run build
npx playwright install --with-deps webkit
npm run e2e
cd ../..
python -m uvicorn services.api.app.main:app --port 8000 --no-access-log
```

另一终端可在 `apps/web` 运行 `npm run dev`，Vite 将 API 请求转发到 8000。生产构建由 FastAPI 同源提供。修改接口模型后重新生成 OpenAPI 和 TypeScript 类型。

## 数据和可选模型

档案与清单存于 IndexedDB，可启用口令加密。导出的 JSON 含明文信息。更换设备、切换到主屏幕应用或删除图标前先备份。自查时 API 临时处理档案及对话，服务端不保存原文。

默认关闭外部模型。若需要辅助选择说明段落或追问顺序，在服务端设置相应的 `GROQ_API_KEY` 和 `GROQ_MODEL`，也支持前缀 `GEMINI` 和 `OPENROUTER`。可设置 `EXTRACT_CHAIN` 和 `EXPLAIN_CHAIN` 调整顺序，默认均为 `groq,gemini,openrouter`。用户需在设置中主动开启。路由仅传语言、候选字段、制度和判定代码。模型不可用时使用本地规则和固定模板。

## 更新依据

每周检查官方来源的正文哈希。运行 `python -m pipelines.sources --review` 在本机查看提取文本。复核后更新对应的制度、术语、规则和临界值测试，再用 `python -m pipelines.sources --accept spouse` 记录已核对的条目（示例为配偶扣除）。`python -m pipelines.content --draft spouse --provider groq` 可生成待审译稿。人工确认条件、金额、期限和材料后运行 `python -m pipelines.content` 和完整测试。
