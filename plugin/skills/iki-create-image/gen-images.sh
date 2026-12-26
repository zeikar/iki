#!/usr/bin/env bash
# gen-images.sh — draw Iki character images with Codex, optionally against a
# REFERENCE IMAGE.
#
# Without --ref it draws from the prompt alone: that is how the front reference
# itself is drawn. With --ref, `codex exec -i <ref>` puts the reference in front
# of every job, so every part is drawn while the model is looking at one
# character. That shared anchor is the point: parts generated independently
# drift in hue, line weight and rendering style (one run came back with a
# photoreal iris on a flat cel-shaded face), and no amount of prompt wording
# fixes drift that has no common target.
#
# Usage:
#   gen-images.sh --check
#   gen-images.sh [--ref <reference.png>] <work_dir> "<prompt>::<out.png>" [more...]
#
# --check runs only the preflight (codex installed, logged in, image tool on)
# and prints the model the jobs would run on.
#
# Outputs are names or sub-paths under <work_dir>/ (their folder must already
# exist); a path relative to the project, an absolute one, or one with a `..`
# segment is refused before any job: it would resolve under the work dir to a
# folder that is not there (or outside it), and the image would be paid for,
# then lost to a failed copy. So is one whose folder is a link leading outside
# the work dir, and one that names a folder or a link.
#
# Per-job transcripts go in <work_dir>/.gen-logs/ under the job's output path
# (`variants/face-b.png` ->
# `.gen-logs/variants/face-b.png.stdout`), so batches running in one work dir
# at once keep their jobs apart.
#
# NOTE: `-i` puts the reference in front of the model, which then writes the
# image_generation prompt. Whether that carries pixel-level style through to the
# generated part is UNVERIFIED (codex quota ran out before it could be tested).
# If parts come back ignoring the reference, fall back to the text style-bible
# in ../iki-character-loop/whole-set.md and treat `-i` as a bonus rather than the
# mechanism.

set -u -o pipefail

readonly MAX_PARALLEL=5

. "$(dirname "$0")/codex.sh"

usage="usage: gen-images.sh --check | [--ref <reference.png>] <work_dir> \"<prompt>::<out.png>\" [more...]"

if [ "${1:-}" = "--check" ]; then
  [ $# -eq 1 ] || die "$usage"
  codex_preflight
  echo "[ok] codex ready — model: $CODEX_IMAGE_MODEL"
  exit 0
fi

ref=""
if [ "${1:-}" = "--ref" ]; then
  [ $# -ge 2 ] || die "$usage"
  ref=$2; shift 2
  [ -f "$ref" ] || die "reference image not found: $ref"
  ref=$(cd "$(dirname "$ref")" && pwd)/$(basename "$ref")
fi

[ $# -ge 2 ] || die "$usage"

work_dir=$1; shift
[ -d "$work_dir" ] || die "work_dir not found: $work_dir"
work_dir=$(cd "$work_dir" && pwd)
# Where a link in an output's folder leads is judged against this one.
phys_work=$(cd -P "$work_dir" && pwd -P)

log_dir="$work_dir/.gen-logs"
mkdir -p "$log_dir"

codex_preflight

prompts=() outputs=() dests=()
for item in "$@"; do
  case "$item" in *"::"*) ;; *) die "item missing '::' separator: $item" ;; esac
  prompt=${item%%::*}
  output=${item#*::}
  [ -n "$prompt" ] && [ -n "$output" ] || die "empty prompt or output: $item"
  case "$output" in
    /*) die "output must be under the work dir, not absolute: $output (work dir: $work_dir)" ;;
    ..|../*|*/../*|*/..) die "output must stay inside the work dir, no '..' segment: $output resolves to $work_dir/$output (work dir: $work_dir)" ;;
    */) die "output must name a file, not a folder: $output" ;;
  esac
  [ -d "$(dirname "$work_dir/$output")" ] ||
    die "output folder does not exist: $output resolves to $work_dir/$output — outputs are relative to the work dir ($work_dir), not the project"
  [ ! -d "$work_dir/$output" ] || die "output is an existing folder, not a file: $output"
  [ ! -L "$work_dir/$output" ] || die "output is a link, which the collected image would replace or write through: $output"
  # The folder as it really is: a link in it may lead out of the work dir.
  parent=$(cd -P "$(dirname "$work_dir/$output")" && pwd -P) ||
    die "output folder cannot be entered: $output"
  case "$parent" in
    "$phys_work"|"$phys_work"/*) ;;
    *) die "output folder leads outside the work dir through a link: $output resolves to $parent (work dir: $phys_work)" ;;
  esac
  # Compared without case: on a case-insensitive filesystem two names that
  # differ only in case are one file and one log, and the jobs overwrite each other.
  dest=$(printf '%s' "$parent/$(basename "$output")" | tr '[:upper:]' '[:lower:]')
  for seen in ${dests[@]+"${dests[@]}"}; do
    [ "$seen" = "$dest" ] && die "duplicate output filename: $output"
  done
  dests+=("$dest")
  prompts+=("$prompt")
  outputs+=("$output")
done

total=${#prompts[@]}
echo "[info] reference:   ${ref:-none}"
echo "[info] work_dir:    $work_dir"
echo "[info] model:       $CODEX_IMAGE_MODEL"
echo "[info] total jobs:  $total"
echo

run_one() {
  local idx=$1 prompt=$2 output=$3
  # The job's transcripts go by its output's path under the log dir, not by
  # its number in the batch: two batches running in one work dir would then
  # write the same log, and each would read the other's session out of it and
  # collect the same image.
  local tag=$output
  local text

  if [ -n "$ref" ]; then
    text="The attached image is the REFERENCE CHARACTER. Study its hair colour and strand
shapes, eye shape and iris colour, line weight, shading style and palette.

Use the image generation tool to draw: '$prompt'

It must read as the SAME character and the SAME drawing style as the reference —
match the colours and line weight exactly."
  else
    text="Use the image generation tool to draw: '$prompt'"
  fi

  codex_image_exec "$work_dir" "$log_dir/$tag" "$ref" "$output" "$text"
  local rc=$?

  if [ $rc -eq 0 ] && [ -s "$work_dir/$output" ]; then
    echo "  [ok]   #$idx  $output  ($(wc -c <"$work_dir/$output" | tr -d ' ') bytes)"
    return 0
  fi
  local why="rc=$rc"
  [ $rc -eq 124 ] && why="stopped after ${CODEX_IMAGE_TIMEOUT}s"
  echo "  [fail] #$idx  $output  ($why) — see $log_dir/$tag.stdout"
  return 1
}

overall_start=$(date +%s)
batch_no=1
total_failed=0
i=0
while [ $i -lt $total ]; do
  end=$(( i + MAX_PARALLEL ))
  [ $end -gt $total ] && end=$total

  echo "=== batch $batch_no — jobs $(( i + 1 ))..$end ==="
  pids=()
  for (( j = i; j < end; j++ )); do
    run_one "$(( j + 1 ))" "${prompts[$j]}" "${outputs[$j]}" &
    pids+=($!)
  done

  failed=0
  for pid in "${pids[@]}"; do
    wait "$pid" || failed=$(( failed + 1 ))
  done
  echo "    failed $failed"
  echo
  total_failed=$(( total_failed + failed ))

  i=$end
  batch_no=$(( batch_no + 1 ))
done

echo "[done] total $(( $(date +%s) - overall_start ))s"
echo "[done] outputs: $work_dir"

# Non-zero on any failed job: a caller must not read a batch that is missing
# its reference, or a part, as a finished one.
[ $total_failed -eq 0 ] || die "$total_failed of $total jobs failed — see the [fail] lines above"
