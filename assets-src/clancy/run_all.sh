#!/bin/zsh
cd ~/Documents/mustering-demo/assets-src/clancy
while IFS='|' read -r slug f; do ./transcribe.sh "$slug" "$f" || echo "FAIL $slug"; done < list.txt
echo ALLDONE
