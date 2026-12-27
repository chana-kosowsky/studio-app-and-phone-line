@echo off
rem Runs the studio app in development mode (data is kept in studio-app\.dev-data).
cd /d "%~dp0"
call npx electron .
