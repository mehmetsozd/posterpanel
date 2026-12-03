@echo off
REM Windows (yayin) baslatici. Cift tikla: GitHub'dan son surumu ceker, gerekirse
REM paketleri kurar, arayuzu derler ve paneli acar. Tum mantik scripts\launch.mjs
REM icinde; bu dosya sadece Node ve Git'in kurulu oldugunu kontrol eder.
cd /d "%~dp0"
title Poster Paneli - Yayin

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js kurulu degil.
  echo Acilan sayfadan LTS surumunu indirip kur, sonra bu dosyaya tekrar cift tikla.
  echo.
  start "" https://nodejs.org/
  pause
  exit /b 1
)

where git >nul 2>nul
if errorlevel 1 (
  echo.
  echo Git kurulu degil - otomatik guncelleme calismaz.
  echo https://git-scm.com/download/win adresinden kurabilirsin.
  echo Panel mevcut surumle aciliyor...
  echo.
)

node scripts\launch.mjs
if errorlevel 1 (
  echo.
  echo Panel bir hata ile kapandi. Yukaridaki mesaji kontrol et.
  pause
)
