#!/usr/bin/env python3
"""关闭 upload_bug 本地服务器"""
import subprocess
import sys

PORT = 3000

def get_pid_by_port(port):
    """通过端口获取进程 PID"""
    try:
        result = subprocess.run(
            ["netstat", "-ano"], capture_output=True, text=True
        )
        for line in result.stdout.splitlines():
            if f":{port}" in line and "LISTENING" in line:
                parts = line.split()
                return int(parts[-1])
    except Exception:
        pass
    return None

def main():
    pid = get_pid_by_port(PORT)
    if not pid:
        print(f"端口 {PORT} 上没有监听进程，服务器可能未运行。")
        return

    try:
        subprocess.run(["taskkill", "/PID", str(pid), "/F"], check=True)
        print(f"已终止进程 PID {pid}")
    except subprocess.CalledProcessError:
        print(f"无法终止进程 PID {pid}，可能权限不足。")
        sys.exit(1)

if __name__ == '__main__':
    main()
