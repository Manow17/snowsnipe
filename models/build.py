"""Rebuilds every model, then checks the exported files.

    blender -b --python models/build.py
"""
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import battlefield
import check
import forest
import guy
import sniper

for module in (forest, battlefield, guy, sniper):
    module.build()
sys.exit(check.run())
