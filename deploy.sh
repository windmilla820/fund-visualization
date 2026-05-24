#!/bin/bash
# ============================================================
#  基金可视化平台 - 一键部署脚本
#  适用于: CentOS / AlmaLinux / Ubuntu / Debian
#  用法:   bash deploy.sh
# ============================================================

set -e

APP_DIR="/root/fund-visualization"
SERVICE_NAME="fund-viz"
PORT=5000

echo ""
echo "=========================================="
echo "  基金可视化平台 - 一键部署"
echo "=========================================="
echo ""

# ---------- 1. 检测系统并安装 Python3 ----------
echo "[1/5] 检查 Python3 环境..."
if command -v python3 &>/dev/null; then
    echo "  ✓ Python3 已安装: $(python3 --version)"
else
    echo "  安装 Python3..."
    if command -v yum &>/dev/null; then
        yum install -y python3 python3-pip
    elif command -v apt &>/dev/null; then
        apt update && apt install -y python3 python3-pip python3-venv
    fi
fi

# CentOS 可能没有 venv 模块
if ! python3 -m venv --help &>/dev/null 2>&1; then
    if command -v yum &>/dev/null; then
        yum install -y python3-virtualenv
    fi
fi

# ---------- 2. 创建虚拟环境并安装依赖 ----------
echo ""
echo "[2/5] 创建虚拟环境并安装依赖..."
cd "$APP_DIR"

if [ ! -d "venv" ]; then
    python3 -m venv venv
fi
source venv/bin/activate
pip install --upgrade pip -q
pip install -r requirements.txt -q
echo "  ✓ 依赖安装完成"

# ---------- 3. 创建 systemd 服务 ----------
echo ""
echo "[3/5] 配置系统服务 (开机自启 + 崩溃重启)..."

cat > /etc/systemd/system/${SERVICE_NAME}.service << EOF
[Unit]
Description=Fund Visualization Platform
After=network.target

[Service]
User=root
WorkingDirectory=${APP_DIR}
Environment="PATH=${APP_DIR}/venv/bin:/usr/bin"
ExecStart=${APP_DIR}/venv/bin/gunicorn -w 2 -b 0.0.0.0:${PORT} --timeout 120 app:app
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable ${SERVICE_NAME} >/dev/null 2>&1
echo "  ✓ 服务配置完成"

# ---------- 4. 开放防火墙端口 ----------
echo ""
echo "[4/5] 配置防火墙..."
if command -v firewall-cmd &>/dev/null; then
    firewall-cmd --permanent --add-port=${PORT}/tcp >/dev/null 2>&1 || true
    firewall-cmd --reload >/dev/null 2>&1 || true
    echo "  ✓ firewalld 已放行端口 ${PORT}"
elif command -v ufw &>/dev/null; then
    ufw allow ${PORT}/tcp >/dev/null 2>&1 || true
    echo "  ✓ ufw 已放行端口 ${PORT}"
else
    echo "  ⚠ 未检测到防火墙工具，请手动确认端口 ${PORT} 已开放"
fi

# ---------- 5. 启动服务 ----------
echo ""
echo "[5/5] 启动服务..."
systemctl restart ${SERVICE_NAME}
sleep 2

if systemctl is-active --quiet ${SERVICE_NAME}; then
    # 获取服务器公网IP
    PUBLIC_IP=$(curl -s --connect-timeout 3 ifconfig.me 2>/dev/null || curl -s --connect-timeout 3 ip.sb 2>/dev/null || echo "你的服务器IP")
    echo ""
    echo "=========================================="
    echo "  ✓ 部署成功！"
    echo ""
    echo "  访问地址: http://${PUBLIC_IP}:${PORT}"
    echo ""
    echo "  常用命令:"
    echo "    查看状态: systemctl status ${SERVICE_NAME}"
    echo "    重启服务: systemctl restart ${SERVICE_NAME}"
    echo "    停止服务: systemctl stop ${SERVICE_NAME}"
    echo "    查看日志: journalctl -u ${SERVICE_NAME} -f"
    echo "=========================================="
else
    echo ""
    echo "  ✗ 启动失败，查看错误:"
    journalctl -u ${SERVICE_NAME} --no-pager -n 20
fi

echo ""
echo "⚠ 提醒: 请确认阿里云安全组已放行端口 ${PORT}（TCP入方向）"
echo "  操作路径: 阿里云控制台 → ECS → 安全组 → 添加规则 → 端口 ${PORT}/5000"
echo ""
