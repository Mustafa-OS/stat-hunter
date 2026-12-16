#!/usr/bin/env bash
# Downloads the raw sports data into data/raw/<source>/, one folder per source.
set -euo pipefail
cd "$(dirname "$0")/.."
RAW=data/raw
mkdir -p "$RAW"/{cricsheet,football,nba_box,nba_shots}

echo "cricket"
for f in tests odis t20s ipl; do
  curl -sfL --retry 3 -o "$RAW/cricsheet/${f}_csv2.zip" "https://cricsheet.org/downloads/${f}_csv2.zip"
  mkdir -p "$RAW/cricsheet/$f" && unzip -oq "$RAW/cricsheet/${f}_csv2.zip" -d "$RAW/cricsheet/$f"
done

echo "football"
for y in $(seq 0 24); do
  s=$(printf "%02d%02d" "$y" "$((y + 1))")
  for lg in E0 SP1 D1 I1 F1; do
    curl -sfL --retry 3 -o "$RAW/football/${lg}_${s}.csv" "https://www.football-data.co.uk/mmz4281/${s}/${lg}.csv" || echo "missing $lg $s"
  done
done

echo "nba box scores"
B=https://raw.githubusercontent.com/NocturneBear/NBA-Data-2010-2024/main
for f in regular_season_box_scores_2010_2024_part_1 regular_season_box_scores_2010_2024_part_2 regular_season_box_scores_2010_2024_part_3 regular_season_totals_2010_2024 play_off_box_scores_2010_2024 play_off_totals_2010_2024; do
  curl -sfL --retry 3 -o "$RAW/nba_box/$f.csv" "$B/$f.csv"
done

echo "nba shots"
S=https://raw.githubusercontent.com/DomSamangy/NBA_Shots_04_25/main
for y in $(seq 2004 2025); do
  curl -sfL --retry 3 -o "$RAW/nba_shots/NBA_${y}_Shots.csv.zip" "$S/NBA_${y}_Shots.csv.zip" || echo "missing shots $y"
  unzip -oq "$RAW/nba_shots/NBA_${y}_Shots.csv.zip" -d "$RAW/nba_shots/" || true
done
echo "done"; du -sh "$RAW"/*
