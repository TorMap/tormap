#!/usr/bin/env bash
# Reports the crashes of a ClusterFuzzLite run (.github/workflows/fuzzing.yml) in GitHub issues labeled "fuzzing":
# one open issue per fuzz target, later crashes of the same target are added as comments.
# The stack trace and the input (base64) are in the issue, so a crash can be reproduced without the workflow artifact.
# Usage: report-fuzzing-crashes.sh <directory with the run's out/artifacts>
# Needs GH_TOKEN, GH_REPO, RUN_URL and COMMIT.
set -euo pipefail

crash_dir=${1:?crash directory}
max_input_bytes=8192
max_trace_lines=150
# GitHub rejects issue and comment bodies above 65536 characters; the trace may contain (parts of) the input
max_trace_bytes=30000

gh label create fuzzing --description "Found by scheduled fuzzing" --color B60205 2>/dev/null || true

# Prints a code fence longer than any backtick run in the file, so the (untrusted) text can't close it early and
# render as Markdown (mentions, links) in the public issue
fence_for() {
  local longest
  longest=$({ grep -a -o -E '`+' "$1" || true; } | awk '{ if (length($0) > max) max = length($0) } END { print max + 0 }')
  if [ "$longest" -lt 3 ]; then longest=2; fi
  printf '%*s' "$((longest + 1))" '' | tr ' ' '`'
}

report() {
  local title=$1 body_file=$2 number
  number=$(gh issue list --label fuzzing --state open --search "\"$title\" in:title" --json number,title \
    --jq "map(select(.title == \"$title\")) | first | .number // empty")
  if [ -n "$number" ]; then
    gh issue comment "$number" --body-file "$body_file"
  else
    gh issue create --title "$title" --label fuzzing --body-file "$body_file"
  fi
}

body=$(mktemp)
trace=$(mktemp)
found=0
while IFS= read -r -d '' summary; do
  found=1
  testcase=${summary%.summary}
  [ -f "$testcase-minimized" ] && testcase="$testcase-minimized"
  target=$(basename "$(dirname "$(dirname "$summary")")")
  # Without Jazzer's start-up messages, which otherwise fill all lines before the exception. The exception message may
  # quote the input: -a keeps grep from treating a trace with a NUL byte or invalid UTF-8 as binary (it would print
  # nothing after the NUL), and NULs are removed because they don't belong in an issue body. head closing the pipe
  # early isn't an error.
  { grep -a -v -E '^(INFO: |WARNING: |OpenJDK .* warning: |$)' "$summary" || true; } | tr -d '\000' \
    | head -n "$max_trace_lines" | head -c "$max_trace_bytes" > "$trace" || true
  fence=$(fence_for "$trace")
  {
    echo "The scheduled fuzzing run $RUN_URL found a crash in \`$target\` on commit $COMMIT."
    echo
    echo '<details><summary>Stack trace</summary>'
    echo
    echo "$fence"
    cat "$trace"
    # The byte limit may cut the last line, the closing fence needs its own
    if [ -s "$trace" ] && [ -n "$(tail -c 1 "$trace")" ]; then echo; fi
    echo "$fence"
    echo '</details>'
    echo
    if [ -f "$testcase" ] && [ "$(stat -c %s "$testcase")" -le "$max_input_bytes" ]; then
      echo "Input ($(stat -c %s "$testcase") bytes, base64):"
      echo
      echo '```'
      base64 -w 76 "$testcase"
      echo '```'
    else
      echo "The input is too large for this issue, download \`$(basename "$testcase")\` from the run's \`fuzzing-crashes\` artifact."
    fi
    echo
    echo 'Reproduce: see "Reproducing a crash" in .clusterfuzzlite/README.md.'
  } > "$body"
  report "Fuzzing: $target crashed" "$body"
done < <(find "$crash_dir" -name '*.summary' -print0 2>/dev/null)

if [ "$found" -eq 0 ]; then
  echo "The scheduled fuzzing run $RUN_URL failed on commit $COMMIT without a crash, e.g. because the fuzz targets don't build." > "$body"
  report "Fuzzing: run failed" "$body"
fi
