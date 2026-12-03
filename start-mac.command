#!/bin/bash
# Mac (stüdyo) başlatıcı. Çift tıkla: gerekirse paketleri kurar, arayüzü
# derler ve paneli açar. Geliştirme için bunun yerine `npm run dev` kullan.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js kurulu değil: https://nodejs.org"
  read -r -p "Kapatmak için Enter'a bas…"
  exit 1
fi
node scripts/launch.mjs
status=$?
if [ $status -ne 0 ]; then
  read -r -p "Panel bir hata ile kapandı. Kapatmak için Enter'a bas…"
fi
