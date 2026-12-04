@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
set "PORT=3100"
set "DATA_DIR=%ROOT%data"
set "ALLOW_DEMO=1"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado no PATH.
  echo Instale a versao 22.5 ou superior em https://nodejs.org
  pause
  exit /b 1
)

echo ==================================================
echo   Fluxo - Controle Financeiro (servidor local)
echo ==================================================
echo URL:            http://localhost:%PORT%
echo Banco de dados: %DATA_DIR%\controle-financeiro.db
echo Demo:           ALLOW_DEMO=%ALLOW_DEMO%  (edite este .bat para desativar)
echo.

cd /d "%ROOT%addon\server"

if not exist node_modules (
  echo Instalando dependencias do servidor...
  call npm install
  if errorlevel 1 (
    echo [ERRO] Falha ao instalar dependencias do servidor.
    pause
    exit /b 1
  )
)

if not exist public\index.html (
  echo Frontend nao compilado. Buildando...
  cd /d "%ROOT%addon\web"
  if not exist node_modules (
    call npm install
    if errorlevel 1 (
      echo [ERRO] Falha ao instalar dependencias do frontend.
      pause
      exit /b 1
    )
  )
  call npm run build
  if errorlevel 1 (
    echo [ERRO] Falha ao buildar o frontend.
    pause
    exit /b 1
  )
  cd /d "%ROOT%addon\server"
)

echo Iniciando servidor... pare com Ctrl+C
echo.
node src\index.js

echo.
echo Servidor encerrado.
pause
