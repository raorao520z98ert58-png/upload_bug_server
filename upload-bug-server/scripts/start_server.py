#!/usr/bin/env python3
"""启动 upload_bug 本地服务器"""
import subprocess
import sys
import webbrowser
import time
import signal

import os
SERVER_DIR = os.path.join(os.path.dirname(__file__), "..", "assets", "upload_bug")
PORT = 3000

def is_port_in_use(port):
    """检查端口是否被占用"""
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(('localhost', port)) == 0

def main():
    if is_port_in_use(PORT):
        print(f"端口 {PORT} 已被占用，服务器可能已在运行。")
        print(f"请访问 http://localhost:{PORT}")
        webbrowser.open(f"http://localhost:{PORT}")
        return

    print(f"正在启动服务器 (端口 {PORT})...")
    proc = subprocess.Popen(
        [sys.executable, "server.py"],
        cwd=SERVER_DIR,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if sys.platform == 'win32' else 0
    )

    # 等待服务器启动
    for _ in range(10):
        time.sleep(0.5)
        if is_port_in_use(PORT):
            print(f"服务器已启动: http://localhost:{PORT}")
            webbrowser.open(f"http://localhost:{PORT}")
            return

    print("警告: 服务器可能未正常启动，请检查输出。")
    print(f"工作目录: {SERVER_DIR}")

if __name__ == '__main__':
    main()
