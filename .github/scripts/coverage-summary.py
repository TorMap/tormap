#!/usr/bin/env python3
"""Appends a test coverage table to the GitHub Actions job summary.

Usage: coverage-summary.py <title> <report>
The report is a JaCoCo CSV report (backend/, cli/) or a Vitest/Istanbul coverage-summary.json (frontend/).
Prints the table too, and writes it to $GITHUB_STEP_SUMMARY when that is set.
"""

import json
import os
import sys
import csv


def jacoco(path):
    # One row per class with missed and covered counts; the totals are their sums
    names = {"LINE": "Lines", "BRANCH": "Branches", "INSTRUCTION": "Instructions", "METHOD": "Methods"}
    covered = dict.fromkeys(names, 0)
    total = dict.fromkeys(names, 0)
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            for key in names:
                covered[key] += int(row[f"{key}_COVERED"])
                total[key] += int(row[f"{key}_COVERED"]) + int(row[f"{key}_MISSED"])
    return [(label, covered[key], total[key]) for key, label in names.items()]


def istanbul(path):
    with open(path, encoding="utf-8") as f:
        total = json.load(f)["total"]
    names = {"lines": "Lines", "branches": "Branches", "statements": "Statements", "functions": "Functions"}
    return [(label, total[key]["covered"], total[key]["total"]) for key, label in names.items() if key in total]


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    title, path = sys.argv[1], sys.argv[2]
    rows = istanbul(path) if path.endswith(".json") else jacoco(path)
    lines = [f"### {title} test coverage", "", "| | Covered | Total | % |", "|---|---:|---:|---:|"]
    for name, covered, total in rows:
        percent = f"{100 * covered / total:.1f}" if total else "-"
        lines.append(f"| {name} | {covered} | {total} | {percent} |")
    table = "\n".join(lines) + "\n\n"
    print(table, end="")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(table)


if __name__ == "__main__":
    main()
