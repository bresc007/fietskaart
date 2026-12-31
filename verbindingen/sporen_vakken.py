"""Sorts the output of sporen.c for zoek.py and kies.py.   WERK=/tmp/werk python3 verbindingen/sporen_vakken.py squares.bin"""
import os, sys, numpy as np
D = os.path.join(os.environ.get('WERK', '/tmp/werk'), ''); a = np.fromfile(sys.argv[1], '<u8'); k = a & np.uint64((1 << 40) - 1); o = np.argsort(k); k = k[o]; z = (a[o] >> np.uint64(40)) > 0
np.save(D + 'sporen.npy', k); np.save(D + 'sporen-zeker.npy', z); print(len(k), 'squares,', round(z.mean() * 100), '% sure')
