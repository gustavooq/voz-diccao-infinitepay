@echo off
cd /d "%~dp0"
echo Iniciando servidor local em http://127.0.0.1:3080 ...
start "" "http://127.0.0.1:3080"
python dev-server.py
pause
