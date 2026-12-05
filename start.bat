@echo off
rem Windows shortcut for: py start.py  (double-click or run from a terminal)
where py >nul 2>nul
if %errorlevel%==0 (py -3 "%~dp0start.py" %*) else (python "%~dp0start.py" %*)
if errorlevel 1 pause
