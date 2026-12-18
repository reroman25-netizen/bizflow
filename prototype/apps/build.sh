set -eu
cd "$(dirname "$0")"
out="${1:-dist}"
mkdir -p "$out"
cp index.html "$out"
mkdir -p "$out/media"
cp media/plan.mp4 "$out/media/"
"${ESBUILD:-esbuild}" demo.jsx --bundle --loader:.png=file --asset-names=photos --minify --jsx=automatic --outfile="$out/demo.js"
