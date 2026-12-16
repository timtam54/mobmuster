#!/bin/sh
# Cut a stretch of an audio file to .m4a with macOS's built-in avconvert: cut.sh <source> <dest> <start s> <end s>
set -e
dur=$(echo "$4 - $3" | bc)
avconvert --source "$1" --output "$2" --preset PresetAppleM4A --start "$3" --duration "$dur" --replace >/dev/null
echo "ok"
