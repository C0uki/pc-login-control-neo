@echo off
chcp 65001 > nul
title Build and Publish

net session >nul 2>&1
if %errorLevel% neq 0 (
    powershell -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

cd /d "%~dp0"

echo ================================
echo  PC Login Control Build Tool
echo ================================
echo.

for /f "tokens=2 delims=:, " %%v in ('findstr /i "\"version\"" package.json') do (
    set VERSION=%%~v
    goto :found
)
:found
echo Current version: %VERSION%
echo.

set /p GH_TOKEN="GitHub Token: "
if "%GH_TOKEN%"=="" (
    echo Token is empty. Exiting.
    pause
    exit /b
)

echo.
echo Building...
echo.

call npm install
if %errorLevel% neq 0 (
    echo npm install failed.
    pause
    exit /b
)

call npm run build -- --publish always
if %errorLevel% neq 0 (
    echo Build or upload failed.
    pause
    exit /b
)

echo.
echo ================================
echo  Done! Uploaded to GitHub.
echo ================================
echo.
pause
