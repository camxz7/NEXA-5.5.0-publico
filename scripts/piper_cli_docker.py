#!/opt/nexa/piper-runtime/bin/python
"""Lanza el CLI fijado de Piper limitando su afinidad de CPU en Linux Docker."""

import os
from contextlib import suppress

# ONNX Runtime puede iniciar demasiados hilos en un host con muchas CPU.
# Limitar la afinidad antes de importar NumPy/ONNX conserva el CLI oficial.
with suppress(AttributeError, OSError):
    cpus = os.sched_getaffinity(0)
    if len(cpus) > 1:
        os.sched_setaffinity(0, {min(cpus)})

from piper_tts.__main__ import main

if __name__ == "__main__":
    main()
