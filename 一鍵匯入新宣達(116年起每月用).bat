@echo off
set "PATH=%SystemRoot%\System32;%PATH%"
"%SystemRoot%\System32\chcp.com" 65001 >nul
title 116年起每月新宣達 Word 一鍵累加匯入（只增不蓋）
cd /d "%~dp0"
echo ============================================================
echo   116年起每月新宣達 Word 一鍵累加匯入（不覆蓋 100-115年資料）
echo ============================================================
echo.
python "%~dp0004-scripts\import_bulletins.py"
echo.
pause
