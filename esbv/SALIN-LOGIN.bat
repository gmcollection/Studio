@echo off
title Salin login dan job dari bridge lama
echo Tutup dulu bridge LAMA dan jendela browser-nya.
set "SRC=%~1"
if "%SRC%"=="" set /p SRC=Tarik folder bridge LAMA ke sini lalu tekan Enter: 
set "SRC=%SRC:"=%"
if not exist "%SRC%\.profile" ( echo .profile tidak ditemukan di: %SRC% & pause & exit /b 1 )
echo Menyalin login (.profile)...
xcopy "%SRC%\.profile" "%~dp0bridge\.profile\" /E /I /H /Y /Q
if exist "%SRC%\video-jobs" ( echo Menyalin job video... & xcopy "%SRC%\video-jobs" "%~dp0bridge\video-jobs\" /E /I /H /Y /Q )
if exist "%SRC%\repurpose-jobs" ( echo Menyalin job Clip Studio... & xcopy "%SRC%\repurpose-jobs" "%~dp0bridge\repurpose-jobs\" /E /I /H /Y /Q )
echo Selesai.
pause
