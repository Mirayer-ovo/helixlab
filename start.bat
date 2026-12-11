@echo off
setlocal
chcp 65001 >nul
title HelixLab - 生物序列分析工作台
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [HelixLab] 未找到 Node.js。请安装 Node.js 18 或更高版本后重试。
  echo https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\express" (
  echo [HelixLab] 首次运行，正在安装运行依赖...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo [HelixLab] 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

set OPEN_BROWSER=1
echo.
echo [HelixLab] 正在启动本地服务...
echo [HelixLab] 浏览器会自动打开；关闭本窗口或按 Ctrl+C 可停止服务。
echo.
node app.js

if errorlevel 1 (
  echo.
  echo [HelixLab] 服务异常退出，请查看上方错误信息。
  pause
)
endlocal
