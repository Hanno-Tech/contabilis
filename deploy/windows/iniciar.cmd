@echo off
rem Executado pela tarefa agendada "Contabilis". Se o processo cair, sobe de novo.
cd /d "%~dp0..\..\backend"
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"
:laco
echo [%date% %time%] iniciando >> "%~dp0..\..\logs\servidor.log"
"%NODE%" --import tsx src/server.ts >> "%~dp0..\..\logs\servidor.log" 2>&1
ping -n 6 127.0.0.1 >nul
goto laco
