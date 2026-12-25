@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "BOOK_DIR=data"
if exist "runtime\node.exe" (
  "runtime\node.exe" server.mjs --open
) else (
  node.exe server.mjs --open
)
set "rc=%errorlevel%"
popd
if not "%rc%"=="0" pause
exit /b %rc%
