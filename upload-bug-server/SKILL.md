---
name: upload-bug-server
description: 管理 upload_bug 本地文件服务器（启动/关闭/状态查询）。当用户提到"文件终端管理器"、"文件终端服务器"、"upload_bug"相关操作时触发。例如："帮我打开文件终端管理器"、"关闭文件终端"、"文件终端还开着吗"等。
---

# Upload Bug Server Skill

管理 `upload_bug` 本地文件服务器的启动、关闭和状态查询。

## 快速参考

| 操作 | 触发关键词 |
|------|-----------|
| 启动服务器 | 开启、启动、打开、运行 |
| 关闭服务器 | 关闭、停止、结束、退出 |
| 查询状态 | 状态、还开着吗、是否运行 |

**服务器地址**: `http://localhost:3000`  
**工作目录**: `scripts/` 同级目录下的 `assets/upload_bug/`（脚本自动推导，无需手动指定）

---

## 启动服务器

执行 `scripts/start_server.py`（自动处理端口检测、后端启动、浏览器打开）。

或手动：

```powershell
# 手动启动（假设当前在 skill 根目录）
cd "<skill根目录>\assets\upload_bug"
python server.py
# 然后浏览器访问 http://localhost:3000
```

## 关闭服务器

执行 `scripts/stop_server.py`（通过端口 3000 查找并结束进程）。

或手动：

```powershell
$pid = (netstat -ano | findstr :3000 | Select-String -Pattern "LISTENING" | ForEach-Object { ($_ -split '\s+')[-1] })
if ($pid) { Stop-Process -Id $pid -Force }
```

## 检查状态

```powershell
netstat -ano | findstr :3000
```

有输出 → 服务器运行中；无输出 → 未运行。

---

## 故障排除

| 问题 | 解决方案 |
|------|---------|
| 端口被占用 | `netstat -ano \| findstr :3000` 查找冲突进程 |
| Python 未找到 | 确认系统已安装 Python，`python --version` 验证 |
| 浏览器未打开 | 手动访问 `http://localhost:3000` |
| 僵尸进程 | `Stop-Process -Name python -Force`（慎用，会结束所有 Python） |
