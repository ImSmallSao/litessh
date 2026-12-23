# LiteSSH

[English](README.md) · [部署配置](docs/deployment.md) · [安全说明](SECURITY.md) · [ISC 许可证](LICENSE)

LiteSSH 是自托管的网页 SSH 终端和 SFTP 文件管理器。一次登录即可在同一条 SSH 连接中切换交互式 Shell 和文件管理。当前界面为简体中文。

![SSH terminal demo](docs/terminal.png)

![使用虚构主机和示例文件的界面截图](docs/preview.png)

## 快速启动

安装 Git 和 Docker Compose v2 后运行以下命令。

```sh
git clone https://github.com/ImSmallSao/litessh.git
cd litessh
docker compose up -d --build
```

访问 [本机入口](http://127.0.0.1:8889/)，输入 SSH 密码或私钥，并通过可信渠道核对首次连接时显示的主机指纹。执行 `docker compose down` 可停止服务。

**请限制访问范围。** 服务端会接收 SSH 凭证，应用没有独立的网站登录系统。共享部署前请配置 HTTPS、站点认证和目标主机白名单。配置方法见[部署说明](docs/deployment.md)。

## 主要功能

- 登录后默认进入终端。切换到 SFTP 文件页时终端保持运行。支持 UTF-8 输入、窗口尺寸同步和退出后重新打开 Shell。
- 远程主机没有启用 SFTP 时仍可使用终端。仅允许 SFTP 的账号可切换到文件页。

- 按文件名筛选，按名称、大小和修改时间排序。不同连接分别保存收藏夹。
- 文件与文件夹队列上传。普通文件重名时支持跳过、自动改名和确认覆盖。
- 目录及多选文件打包为 ZIP。单文件下载支持 Range 请求。
- 集成 CodeMirror，保存前检查远程文件内容变化。在线编辑限 2 MiB 的 UTF-8 文本。
- 右键菜单支持文件复制、移动、重命名和权限设置。

## 使用源码启动

需要 Node.js 22.13 或更高版本。

```sh
npm ci --include=dev
npm run build
npm start
```

测试环境和贡献流程见[贡献指南](CONTRIBUTING.md)。
