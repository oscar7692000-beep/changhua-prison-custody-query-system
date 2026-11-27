@echo off
set "PATH=%SystemRoot%\System32;%SystemRoot%\System32\WindowsPowerShell\v1.0;%PATH%"
"%SystemRoot%\System32\chcp.com" 65001 >nul
title 法務部矯正署彰化監獄戒護業務查詢系統 - 一鍵安裝與建立桌面捷徑
cd /d "%~dp0"
set "TARGET=C:\彰化監獄戒護業務查詢系統"

echo ============================================================
echo   法務部矯正署彰化監獄戒護業務查詢系統 - 本機一鍵安裝
echo ============================================================
echo.
if not exist "%~dp0003-網頁運行檔\index.html" (
  echo [錯誤] 找不到 "%~dp0003-網頁運行檔\index.html"
  echo 請先確認壓縮檔已完整解壓縮，勿直接在壓縮檔內執行。
  pause
  exit /b 1
)

echo [1/3] 正在建立目標資料夾：%TARGET%
if not exist "%TARGET%" mkdir "%TARGET%"

echo [2/3] 正在複製網頁運行檔...
"%SystemRoot%\System32\xcopy.exe" "%~dp0003-網頁運行檔\*" "%TARGET%\" /E /Y /I >nul

echo [3/3] 正在建立桌面捷徑...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "$s=(New-Object -COM WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\彰化監獄戒護業務查詢系統.lnk'); $s.TargetPath='C:\彰化監獄戒護業務查詢系統\index.html'; $s.WorkingDirectory='C:\彰化監獄戒護業務查詢系統'; $s.Description='法務部矯正署彰化監獄戒護業務查詢系統（純內網離線版）'; $s.Save()"

echo.
echo 安裝完成！桌面已建立「彰化監獄戒護業務查詢系統」捷徑。
echo 立即為您開啟查詢系統...
start "" "%TARGET%\index.html"
pause
