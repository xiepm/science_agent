# 研舟 · PaperPilot

和 AI 一起从研究问题走到论文初稿。研舟在你的电脑上保存每个课题的文献、材料、对话和文稿版本，可以按阶段推进，也可以围绕一个问题反复查证和修订。

**[下载 Windows x64 便携版](https://github.com/xiepm/-agent/releases/latest/download/PaperPilot-Windows-x64.zip)**　·　[版本与校验文件](https://github.com/xiepm/-agent/releases)　·　[使用手册](使用说明.md)

## 第一次打开

1. **下载并完整解压** `PaperPilot-Windows-x64.zip` 到有写入权限的文件夹。便携包已包含 Node.js、文档处理环境和 Codex CLI。
2. 打开解压后的 PaperPilot 文件夹，**双击 `Start.cmd`**，保留启动窗口。如果网页未弹出，请打开 [127.0.0.1:43187](http://127.0.0.1:43187)。
3. 使用 AI 时，点 **登录 Codex**，在官方页面完成账号登录，回到研舟点 **检查登录**。已登录的用户可直接使用。若登录页未打开，双击 `Login.cmd`。账号与额度由使用者自行提供，研舟不要求粘贴密码或密钥。

想先离线试试？打开 **技术路线图 → 手动创建**，输入研究步骤，调整并行分支，导出 SVG 或高清 PNG。也可以编辑正文、导入资料和导出 Word。

![研舟研究工作台，新建项目界面](docs/workbench.png)

## 从一个问题开始

例如，输入“不同的复习间隔会怎样影响一周后的词汇记忆？我有两个月时间，还没有收集数据。” 在 **研究流程** 中探索并确认选题，或在 **研究循环** 里追查证据。每个项目有独立的记录。

| 入口 | 可以完成的工作 |
| --- | --- |
| 研究流程 | 18 步覆盖选题、文献、理论框架、研究设计、分析、写作、复核和投稿准备。可逐步运行，也可自动推进到需要人决定的环节。 |
| 研究循环 | 发现问题、提出假设、验证、反思和修订。可以联网找证据、核对已有材料，或用本机表格计算均值和组间差值。每次最多 3 轮。 |
| 技术路线图 | 从研究方案、阶段记录或循环修订生成可编辑图稿。支持分支、汇合、配色和版本恢复。 |
| 文献库与材料 | 检索 OpenAlex、Crossref、Europe PMC，导入 RIS、BibTeX、PDF、DOCX、CSV、XLSX 和文本。 |
| 论文与对话 | 结合项目记录讨论，按证据起草、修订、回查引用，导出 Word 或 Markdown。 |

### 数据与使用边界

- 本地资料在程序目录下的 `data/` 明文保存。升级前先退出服务、备份，再把原来的 `data/` 复制到新版 `Start.cmd` 旁。不要公开分享整个工作文件夹。
- **AI 需要联网，会使用你的 Codex 额度。** 运行时会发送任务所需的项目上下文、对话和已选材料摘录。文献检索会向学术平台发送查询词。请核查使用授权并先去标识。
- 表格比较是描述性核验。原句匹配不证明论断成立。研究依据、分析和最终投稿均需作者核对。软件不会代投。
- 退出请用右上角问号菜单中的 **退出本地服务**。若已有研舟在运行，新启动器会打开现有工作台。切换版本时先退出旧版。

## 从源码启动

在 Windows x64 上也可以下载 [源码 ZIP](https://github.com/xiepm/-agent/archive/refs/heads/main.zip)，解压后双击 `Start.cmd`。启动器会检查已有组件，缺少时从官方来源获取并校验。首次准备需要联网。若系统限制 PowerShell 脚本，请直接使用上面的完整便携版。

已安装 Node.js 24.5+ 的开发者可在仓库根目录运行以下命令。服务和前端没有需要另装的 npm 依赖。

```sh
npm start
# 或仅启动本机服务
node server.cjs
# 本地回归测试，不调用在线模型
npm test
```

使用其他环境时，可用 Python 3.12 或更新版本创建 `.venv`，在虚拟环境里运行 `python -m pip install -r requirements.txt`，并按 [Codex CLI 说明](https://developers.openai.com/codex/cli/) 安装、登录。已测试的发行目标为 Windows x64。

| 环境变量 | 用途 |
| --- | --- |
| `PILOT_PYTHON` / `PILOT_CODEX` | 指定 Python 或 Codex 可执行文件路径 |
| `PILOT_DATA` | 自定义项目目录，建议使用绝对路径 |
| `PILOT_PORT` | 自定义端口，默认 43187 |
| `PILOT_NO_OPEN=1` | 使用 `npm start` 时不自动打开浏览器 |

## 构建便携包

在 Windows x64 的 PowerShell 中运行 `./tools/build-portable.ps1`。脚本下载固定版本的依赖，校验后运行测试，并在 `dist/` 生成 ZIP 和 SHA256.txt。打包使用独立目录，不收集本地的项目和登录信息。

[第三方组件与许可](THIRD-PARTY.md) · [反馈问题](https://github.com/xiepm/-agent/issues)
