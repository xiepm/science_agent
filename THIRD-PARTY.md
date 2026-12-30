# 第三方组件

网页使用本地副本，启动时不会向公共 CDN 请求脚本。

| 组件 | 来源 | 许可与说明 |
|---|---|---|
| Marked | [markedjs/marked](https://github.com/markedjs/marked) | [MIT](licenses/marked.txt) |
| DOMPurify | [cure53/DOMPurify](https://github.com/cure53/DOMPurify) | [双许可声明](licenses/dompurify.txt) |
| Lucide | [lucide-icons/lucide](https://github.com/lucide-icons/lucide) | 前端选用的图标路径，[许可声明](licenses/lucide.txt) |

Windows x64 便携包包含下列独立运行组件。通过源码安装时，对应准备脚本从上游下载并按固定摘要校验。

- Node.js 24.24.0，见 [Node.js 发行目录](https://nodejs.org/dist/v24.24.0/) 和包内 runtime/node/LICENSE。
- CPython 3.14.11 嵌入版，见 runtime/python/LICENSE.txt。为读取解压的 wheel，路径配置增加了 Lib/site-packages。文档处理依赖、版本、上游地址和校验值见 [锁定清单](tools/docs-windows-x64.lock.json)，原有许可保存在各自的 .dist-info 目录中。
- OpenAI Codex CLI 0.180.0 的 Windows x64 发行包，见 [上游仓库](https://github.com/openai/codex/tree/rust-v0.180.0)、[Apache-2.0](licenses/codex-LICENSE.txt) 和 [NOTICE](licenses/codex-NOTICE.txt)。保留官方发行包目录结构和随附的第三方声明。

研舟是独立项目。第三方软件许可仅覆盖相应组件。字体来自使用者的设备，本项目不附带字体文件。
