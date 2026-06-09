#!/usr/bin/env python3
"""检查 upload_bug 服务器状态"""
import socket

PORT = 3000

def main():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        in_use = s.connect_ex(('localhost', PORT)) == 0
    if in_use:
        print(f"RUNNING: 服务器正在端口 {PORT} 上运行")
    else:
        print(f"STOPPED: 服务器未运行")
    return in_use

if __name__ == '__main__':
    main()
