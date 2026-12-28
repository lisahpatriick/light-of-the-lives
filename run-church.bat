@echo off
setlocal
cd /d "%~dp0"

where java >nul 2>nul
if errorlevel 1 (
  echo Java haijapatikana. Sakinisha JDK 17 au zaidi, kisha fungua faili hii tena.
  pause
  exit /b 1
)

where javac >nul 2>nul
if errorlevel 1 (
  echo Javac haijapatikana. Mfumo huu unahitaji JDK 17 au zaidi.
  pause
  exit /b 1
)

javac -encoding UTF-8 ChurchServer.java
if errorlevel 1 (
  echo Java backend haikuweza kutengenezwa.
  pause
  exit /b 1
)

for /f "delims=" %%P in ('java ChurchServer --prepare-password') do set "CHURCH_ADMIN_PASSWORD=%%P"
echo Nenosiri la msimamizi: %CHURCH_ADMIN_PASSWORD%
start "Church Java Server" /min java -Dfile.encoding=UTF-8 ChurchServer
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8000/"
start "" "http://127.0.0.1:8000/admin.html"
