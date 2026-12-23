# Deployment / 部署

| Variable | Default | Purpose |
| --- | --- | --- |
| PORT | 8889 | HTTP port on the host |
| HOST | 127.0.0.1 | Node bind address. Docker listens inside the container and publishes to host loopback only. |
| UPLOAD_MB | 1024 | Maximum MiB per upload |
| SFTP_HOSTS | empty | Comma-separated exact host:port pairs. Empty allows all destinations. |

For Compose, copy `.env.example` to `.env` and replace the example host before starting. With Node, export variables in the process environment or run `node --env-file=.env server.js` after building. The health endpoint is `/healthz`.

Compose 会读取项目根目录的 .env。复制 .env.example 后请先替换示例目标。普通 Node 启动时使用进程环境变量。容器内的 localhost 指向容器自身。

Use [the Nginx example](../deploy/nginx.conf.example) inside an authenticated HTTPS site. Forward the entire prefix, including PUT requests, Authorization and Range. A proxy using HTTP Basic authentication can conflict with the Bearer header. Prefer a cookie-based gateway. Exclude download URLs and request bodies from logs.

反向代理须覆盖完整路径。建议采用基于 Cookie 的站点认证，避免占用应用使用的 Authorization 请求头。关闭敏感请求日志。不要把源码目录作为静态网站目录。

Sessions are held in one process and expire after 30 idle minutes. Restarting disconnects all sessions. Upload queue pause affects pending files only. Folder upload skips empty directories and refuses to replace files. ZIP creation stops on read errors or symbolic links.

编辑保存和确认覆盖依赖 OpenSSH 的 posix-rename 扩展和目录写权限。替换可能改变所有者、ACL、扩展属性和硬链接关系。并发修改检查存在时间窗口，重要文件请先备份。上传覆盖按文件大小和修改时间检查。上传及 ZIP 中断后需重新开始。
