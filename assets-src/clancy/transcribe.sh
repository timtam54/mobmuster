#!/bin/zsh
# Usage: transcribe.sh <slug> <local-file-or-download-link>
# Extracts the audio (kept as a small .m4a for cutting coach clips) and a timestamped transcript.
set -e
OUT=~/Documents/mustering-demo/assets-src/clancy
S=/private/tmp/claude-501/-Users-timhams-Documents-mustering-demo/b146720c-4cb6-40b2-bdcf-53628bb509f8/scratchpad
slug=$1; src=$2
[ -f "$OUT/$slug.txt" ] && { echo "skip $slug"; exit 0; }
mkdir -p $S/blob
T=$S/blob/tmp_$slug
if [ -f "$src" ]; then vid="$src"; else
  vid=$T.mp4
  curl -s -o $vid "$src"
fi
afconvert -f m4af -d aac -b 48000 -c 1 "$vid" "$OUT/$slug.m4a" 2>/dev/null
afconvert -f WAVE -d LEI16@16000 -c 1 "$vid" $T.wav 2>/dev/null
[ "$vid" = "$T.mp4" ] && rm -f $vid
whisper-cli -m ~/.cache/whisper/ggml-small.en.bin -f $T.wav -l en -t 8 -osrt -otxt -of "$OUT/$slug" >/dev/null 2>&1
rm -f $T.wav
echo "$slug: $(wc -w < $OUT/$slug.txt) words"
