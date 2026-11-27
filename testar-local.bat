@echo off
cd /d "%~dp0"
echo Iniciando servidor local em http://127.0.0.1:3081 ...
start "" "http://127.0.0.1:3081"
python dev-server.py
pause
