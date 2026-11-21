@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  Dang khoi dong CodeOrigin AI Code Detector...
echo  Trinh duyet se tu dong mo tai: http://127.0.0.1:3456
echo  (Nhan Ctrl + C de dung ung dung)
echo.
start "" "http://127.0.0.1:3456"
node server.mjs
pause
