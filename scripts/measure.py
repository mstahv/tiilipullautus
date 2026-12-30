#!/usr/bin/env python3
"""Runs a command and writes its duration (s) and peak memory (kB), tab separated.

  measure.py <result file> <command> [argument...]
"""
import resource
import subprocess
import sys
import time

start = time.time()
code = subprocess.call(sys.argv[2:])
with open(sys.argv[1], "w") as f:
    f.write(f"{time.time() - start:.1f}\t{resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss}\n")
sys.exit(code)
