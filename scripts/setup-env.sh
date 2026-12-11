#!/usr/bin/env bash
# setup-env.sh — prepara o runtime do projeto (baseline A32 / A22).
#
# O Node do sistema pode estar abaixo da versão com o patch de segurança
# vigente (Node >= 24.22.3, release de 01/dez/2026). Este script baixa o
# binário oficial do Node 24.22.3 para ~/workspace/toolchain (que persiste
# entre trocas de VM) e o coloca no PATH. Uso:
#   source scripts/setup-env.sh
#   node --version   # v24.22.3
set -euo pipefail

NODE_VERSION="24.22.3"
TOOLCHAIN_DIR="${HOME}/workspace/toolchain"
NODE_DIR="${TOOLCHAIN_DIR}/node-v${NODE_VERSION}-linux-x64"

if [ -x "${NODE_DIR}/bin/node" ]; then
  echo "Node ${NODE_VERSION} já instalado em ${NODE_DIR}"
else
  echo "Baixando Node ${NODE_VERSION}..."
  mkdir -p "${TOOLCHAIN_DIR}"
  cd "${TOOLCHAIN_DIR}"
  curl -sL -o "node-v${NODE_VERSION}-linux-x64.tar.xz" \
    "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz"
  tar --no-same-owner -xf "node-v${NODE_VERSION}-linux-x64.tar.xz"
  rm -f "node-v${NODE_VERSION}-linux-x64.tar.xz"
fi

export PATH="${NODE_DIR}/bin:${PATH}"
echo "Node: $(node --version) | npm: $(npm --version)"
