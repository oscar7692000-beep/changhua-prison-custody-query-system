@echo off
set "PATH=%SystemRoot%\System32;%PATH%"
"%SystemRoot%\System32\chcp.com" 65001 >nul
title 法務部矯正署彰化監獄戒護業務查詢系統 - 一鍵啟動
cd /d "%~dp0"
echo 正在開啟「法務部矯正署彰化監獄戒護業務查詢系統」...
start "" "%~dp0003-網頁運行檔\index.html"
exit
