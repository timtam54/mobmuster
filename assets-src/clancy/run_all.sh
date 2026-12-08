#!/bin/zsh
# Transcribe every video in the live video records that hasn't been done yet.
# The download links come from the API at run time and only go into a scratch file.
cd ~/Documents/mustering-demo/assets-src/clancy
W=${TMPDIR:-/tmp}/clancy-worklist.txt
python3 fetch_list.py $W || exit 1
while IFS='|' read -r slug url; do ./transcribe.sh "$slug" "$url" || echo "FAIL $slug"; done < $W
echo ALLDONE
